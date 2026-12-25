import { resolve } from "node:path";
import {
  accessTokens,
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  sessions,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { createApp } from "./app.js";
import { createAuditService } from "./audit.js";
import { loadConfig } from "./config.js";
import { createFinanceDiagnosticsService } from "./finance/diagnostics-service.js";
import type { ActivityAccess } from "./scoped-read.js";
import { hashToken } from "./security.js";
import type { Principal } from "./types.js";

describe.sequential("activity paging", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  async function credential(userId: string, actorType: Principal["actorType"]): Promise<Principal> {
    const common = {
      userId,
      tokenHash: crypto.randomUUID(),
      expiresAt: new Date("2100-01-01T00:00:00Z"),
    };
    const scopes = new Set(["audit:read"] as const);
    if (actorType === "user") {
      const sessionId = crypto.randomUUID();
      await database.db.insert(sessions).values({ ...common, id: sessionId });
      return { actorType, actorId: userId, userId, sessionId, scopes };
    }
    const actorId = crypto.randomUUID();
    const authorizationConnectionId = crypto.randomUUID();
    await database.db.insert(accessTokens).values({
      ...common,
      id: actorId,
      name: "Activity",
      scopes: [...scopes],
      authorizationConnectionId,
    });
    return { actorType, userId, actorId, authorizationConnectionId, scopes };
  }

  it("pages every event to the oldest, including same-millisecond events", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({ displayName: "Activity", email: "activity@example.com", passwordHash: "unused" })
      .returning();
    if (!owner) throw new Error("Owner missing.");
    const stamps = [".300000", ".200002", ".200001", ".100000", ".050000"];
    const actions = [
      "task.created",
      "knowledge.saved",
      "reminder.created",
      "mail.updated",
      "note.edited",
    ];
    for (const [index, action] of actions.entries())
      await database.db.insert(auditEvents).values({
        userId: owner.id,
        action,
        actorId: owner.id,
        actorType: "user",
        entityId: owner.id,
        entityType: "fixture",
        requestId: `r-${index}`,
        createdAt: sql`${`2026-12-16T10:00:00${stamps[index]}Z`}::timestamptz`,
      });
    const audit = createAuditService(database.db, { activityCutoff: "2026-12-17T00:00:00Z" });
    const pageAll = async (actorType: "user" | "agent") => {
      const seen: string[] = [];
      const reader = await credential(owner.id, actorType);
      let cursor: string | undefined;
      for (;;) {
        const page = await audit.listPage(reader, { cursor, limit: 1 });
        seen.push(...page.events.map((event) => event.action));
        if (!page.nextCursor) return seen;
        cursor = page.nextCursor;
      }
    };
    expect(await pageAll("user")).toEqual(actions);
    // Agents never see memory or Notes activity, on any page.
    expect(await pageAll("agent")).toEqual(
      actions.filter((action) => !/^(?:knowledge|note)\./.test(action)),
    );
    expect(await audit.list(await credential(owner.id, "user"), 2)).toHaveLength(2);
  });
  it("counts all eligible groups, follows a fixed cutoff, and stops on revocation", async () => {
    const db = database.db;
    const [owner] = await db
      .insert(users)
      .values({
        displayName: "Scopes",
        email: "scopes@example.com",
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Missing owner");
    const principal = await credential(owner.id, "agent");
    const excluded = crypto.randomUUID();
    const source = crypto.randomUUID();
    let revision = 1;
    let hasAccess = true;
    const now = () => new Date("2026-12-17T00:00:00Z");
    const activityAccess: ActivityAccess = {
      lockAuthority: async (tx, actor) => {
        await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, actor.userId))
          .for("share");
      },
      getAccountEntitlements: async () => ({
        userId: owner.id,
        revision,
        workspaces: hasAccess ? ["finances"] : [],
      }),
      getSourceGrants: async () => ({
        revision: 3,
        sources: [
          {
            workspace: "finances",
            entityType: "finance_account",
            entityIds: [source],
            observations: {
              kind: "range",
              start: now(),
              endExclusive: new Date(now().getTime() + 1),
            },
          },
        ],
      }),
    };
    const audit = createAuditService(db, {
      now,
      activityCutoff: now().toISOString(),
      activityAccess,
    });
    const diagnostics = createFinanceDiagnosticsService({
      db,
      now,
      activityCutoff: now().toISOString(),
      activityAccess,
    });
    const event = {
      userId: owner.id,
      actorId: owner.id,
      actorType: "user" as const,
      requestId: `untrusted-${excluded}`,
      entityType: "finance_account",
      entityId: source,
      before: { nested: { parentAccountId: excluded } },
      after: { keptAccountId: excluded },
      createdAt: now(),
    };
    await db
      .insert(auditEvents)
      .values([
        ...Array.from({ length: 51 }, (_, i) => ({ ...event, action: `finance.group${i}` })),
        { ...event, entityId: excluded, action: "a.secret" },
        { ...event, createdAt: new Date(now().getTime() - 1), action: "a.expired" },
        { ...event, createdAt: new Date(now().getTime() + 1000), action: "a.future" },
      ]);
    const volume = await diagnostics.activityVolume(principal, 7);
    expect(volume.total).toBe(51);
    expect(volume.groups).toHaveLength(50);
    expect(volume.groups[0]?.share).toBe(0.02);
    expect(JSON.stringify(volume)).not.toContain("a.secret");
    const first = await audit.listPage(principal, { limit: 50 });
    expect(first.events).toHaveLength(50);
    if (!first.nextCursor) throw new Error("Missing cursor");
    const last = await audit.listPage(principal, { limit: 50, cursor: first.nextCursor });
    expect(last.nextCursor).toBeNull();
    const seen = [...first.events, ...last.events];
    expect(new Set(seen.map((e) => e.id)).size).toBe(51);
    expect(seen.every((e) => e.before === null && e.after === null)).toBe(true);
    expect(JSON.stringify(seen)).not.toContain(excluded);
    expect(seen.every((row) => row.requestId === row.id)).toBe(true);
    expect(seen.every((e) => e.entityId === source && e.action.startsWith("finance.group"))).toBe(
      true,
    );
    const stranger = await credential(owner.id, "agent");
    await expect(
      audit.listPage(stranger, { limit: 50, cursor: first.nextCursor }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const [foreignReceipt] = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.actorId, stranger.actorId));
    expect(foreignReceipt?.after?.outcome).toBe("denied");
    revision++;
    await expect(
      audit.listPage(principal, { limit: 50, cursor: first.nextCursor }),
    ).rejects.toMatchObject({ code: "forbidden" });
    hasAccess = false;
    await expect(diagnostics.activityVolume(principal, 7)).rejects.toMatchObject({
      code: "forbidden",
    });
    const receipts = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.actorId, principal.actorId));
    expect(receipts.map((r) => r.after?.outcome).sort()).toEqual([
      "allowed",
      "allowed",
      "allowed",
      "denied",
      "denied",
    ]);
    const intent = receipts.find((row) => row.id === first.nextCursor)?.requestId;
    expect(intent).toBeDefined();
    expect(receipts.filter((row) => row.requestId === intent)).toHaveLength(3);
    expect(foreignReceipt?.requestId).not.toBe(intent);
    expect(JSON.stringify(receipts)).not.toContain(excluded);
    expect(
      receipts
        .filter((r) => r.after?.outcome === "denied")
        .every((r) => !JSON.stringify(r).includes(source)),
    ).toBe(true);
  });
  it("rechecks grants after reading under the revocation lock and commits only a denial", async () => {
    const db = database.db;
    const [owner] = await db
      .insert(users)
      .values({
        displayName: "Revoked",
        email: "revoked@example.com",
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Missing owner");
    const principal = await credential(owner.id, "user");
    const source = crypto.randomUUID();
    await db.insert(auditEvents).values({
      userId: owner.id,
      actorId: owner.id,
      actorType: "user",
      action: "mail.updated",
      entityType: "mail_account",
      entityId: source,
      requestId: "sync",
      createdAt: new Date(0),
    });
    let locked = false;
    const activityAccess: ActivityAccess = {
      getAccountEntitlements: async () => ({ userId: owner.id, revision: 1, workspaces: ["mail"] }),
      getSourceGrants: async () =>
        locked
          ? null
          : {
              revision: 1,
              sources: [
                {
                  workspace: "mail",
                  entityType: "mail_account",
                  entityIds: [source],
                  observations: { kind: "all" },
                },
              ],
            },
      lockAuthority: async (tx, actor) => {
        expect(tx).not.toBe(db);
        await tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.id, actor.userId))
          .for("share");
        locked = true;
      },
    };
    await expect(
      createAuditService(db, { activityAccess }).list(principal, 1),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(locked).toBe(true);
    const receipts = await db.select().from(auditEvents).where(eq(auditEvents.userId, owner.id));
    expect(
      receipts.filter((row) => row.entityType === "disclosure").map((row) => row.after),
    ).toEqual([expect.objectContaining({ outcome: "denied" })]);
  });

  it("fences real session and token grants at every read without an entitlement fixture", async () => {
    const db = database.db;
    const [owner] = await db
      .insert(users)
      .values({
        displayName: "Credentials",
        email: "live-activity@example.com",
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Missing owner");
    const principal = await credential(owner.id, "agent");
    const human = await credential(owner.id, "user");
    const now = () => new Date("2026-12-17T00:00:00Z");
    const audit = createAuditService(db, { now });
    const diagnostics = createFinanceDiagnosticsService({ db, now });
    await db.insert(auditEvents).values(
      ["first", "second"].map((action) => ({
        action,
        userId: owner.id,
        actorType: "user" as const,
        actorId: owner.id,
        requestId: action,
        entityType: "task",
        entityId: crypto.randomUUID(),
        createdAt: new Date(0),
      })),
    );
    const { nextCursor } = await audit.listPage(principal, { limit: 1 });
    if (!nextCursor || !human.sessionId) throw new Error("Missing credential fixture");
    await db
      .update(accessTokens)
      .set({ revokedAt: now() })
      .where(eq(accessTokens.id, principal.actorId));
    await expect(audit.listPage(principal, { cursor: nextCursor, limit: 1 })).rejects.toMatchObject(
      { code: "forbidden" },
    );
    await db
      .update(accessTokens)
      .set({ revokedAt: null, scopes: ["tasks:read"] })
      .where(eq(accessTokens.id, principal.actorId));
    await expect(diagnostics.activityVolume(principal, 7)).rejects.toMatchObject({
      code: "forbidden",
    });
    await db
      .update(accessTokens)
      .set({ scopes: ["audit:read"], expiresAt: now() })
      .where(eq(accessTokens.id, principal.actorId));
    await expect(audit.list(principal, 1)).rejects.toMatchObject({ code: "forbidden" });
    await db
      .update(accessTokens)
      .set({ expiresAt: null })
      .where(eq(accessTokens.id, principal.actorId));
    await expect(
      audit.list({ ...principal, authorizationConnectionId: crypto.randomUUID() }, 1),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(audit.list({ ...human, actorId: crypto.randomUUID() }, 1)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(await audit.list(human, 1)).toHaveLength(1);
    await db.delete(sessions).where(eq(sessions.id, human.sessionId));
    await expect(audit.list(human, 1)).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      audit.list(
        { userId: owner.id, actorType: "user", actorId: owner.id, scopes: human.scopes },
        1,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("rejects a resume after an older uncommitted row becomes visible", async () => {
    const db = database.db;
    const [owner] = await db
      .insert(users)
      .values({ email: "late@example.com", passwordHash: "unused", displayName: "Late" })
      .returning();
    if (!owner) throw new Error("Missing owner");
    const reader = await credential(owner.id, "agent");
    const audit = createAuditService(db);
    const event = {
      userId: owner.id,
      actorType: "user" as const,
      actorId: owner.id,
      requestId: "seed",
      entityType: "task",
      entityId: crypto.randomUUID(),
    };
    await db.insert(auditEvents).values([
      { ...event, action: "first", createdAt: new Date(3000) },
      { ...event, action: "last", createdAt: new Date(1000) },
    ]);
    const cursor = await db.transaction(async (tx) => {
      await tx.insert(auditEvents).values({ ...event, action: "late", createdAt: new Date(2000) });
      const first = await audit.listPage(reader, { limit: 1 });
      expect(first.events.map((r) => r.action)).toEqual(["first"]);
      if (!first.nextCursor) throw new Error("Missing cursor");
      return first.nextCursor;
    });
    await expect(audit.listPage(reader, { cursor, limit: 2 })).rejects.toMatchObject({
      code: "forbidden",
    });
    expect((await audit.list(reader, 3)).map((r) => r.action)).toEqual(["first", "late", "last"]);
  });

  it("audits each authenticated HTTP denial once before returning 403", async () => {
    const db = database.db;
    const [owner] = await db
      .insert(users)
      .values({ email: "denied@example.com", displayName: "Denied", passwordHash: "unused" })
      .returning();
    if (!owner) throw new Error("Missing owner");
    const token = crypto.randomUUID();
    await db.insert(accessTokens).values({
      userId: owner.id,
      name: "Limited",
      scopes: ["tasks:read"],
      tokenHash: hashToken(token),
    });
    const api = createApp({
      db,
      config: loadConfig({
        APP_BASE_URL: "https://app.example.com",
        API_BASE_URL: "https://api.example.com",
        APP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
        MCP_INTERNAL_SECRET: "activity-test-internal-secret-32-chars",
        DATABASE_URL: container.getConnectionUri(),
        GOOGLE_REDIRECT_URI: "https://api.example.com/v1/connectors/google/callback",
        X_REDIRECT_URI: "https://api.example.com/v1/x-bookmarks/callback",
      }),
    });
    for (const path of ["/v1/audit", "/v1/audit/volume"]) {
      const response = await api.request(`https://api.example.com${path}`, {
        headers: { authorization: `Bearer ${token}`, "x-request-id": "untrusted-secret" },
      });
      expect(response.status).toBe(403);
    }
    const rows = await db.select().from(auditEvents).where(eq(auditEvents.userId, owner.id));
    const receipts = rows.filter((row) => row.entityType === "disclosure");
    expect(receipts.map((row) => row.action).sort()).toEqual(["activity.read", "activity.volume"]);
    expect(
      receipts.every((row) => row.after?.outcome === "denied" && !("recordIds" in row.after)),
    ).toBe(true);
    expect(JSON.stringify(receipts)).not.toContain(token);
    expect(JSON.stringify(receipts)).not.toContain("untrusted-secret");
    expect(new Set(receipts.map((row) => row.requestId)).size).toBe(2);
  });

  it("persists empty and denied reads and withholds results during a recorder outage", async () => {
    const db = database.db;
    const [owner] = await db
      .insert(users)
      .values({
        displayName: "Recorder",
        email: "recorder@example.com",
        passwordHash: "unused",
      })
      .returning();
    if (!owner) throw new Error("Missing owner");
    const principal = await credential(owner.id, "user");
    const audit = createAuditService(db);
    expect(await audit.list(principal, 10)).toEqual([]);
    await expect(audit.list({ ...principal, scopes: new Set() }, 10)).rejects.toMatchObject({
      code: "forbidden",
    });
    const receipts = await db.select().from(auditEvents).where(eq(auditEvents.actorId, owner.id));
    expect(receipts.map((row) => row.after)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ outcome: "allowed", recordIds: [] }),
        expect.objectContaining({ outcome: "denied" }),
      ]),
    );
    // A recorder that silently drops an insert must be treated as an outage too.
    await db.execute(
      sql`create function drop_receipt() returns trigger language plpgsql as $$ begin return null; end $$`,
    );
    await db.execute(sql`create trigger skip_receipt before insert on audit_events
      for each row when (new.entity_type='disclosure') execute function drop_receipt()`);
    try {
      await expect(audit.list(principal, 10)).rejects.toMatchObject({
        code: "service_unavailable",
      });
    } finally {
      await db.execute(sql`drop trigger skip_receipt on audit_events`);
      await db.execute(sql`drop function drop_receipt()`);
    }
  });
});
