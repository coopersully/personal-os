import { resolve } from "node:path";
import {
  auditEvents,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq, sql } from "drizzle-orm";
import { createAuditService } from "./audit.js";
import { createFinanceDiagnosticsService } from "./finance/diagnostics-service.js";
import type { ActivityAccess } from "./scoped-read.js";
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

  it("pages every event to the oldest, including same-millisecond events", async () => {
    const [owner] = await database.db
      .insert(users)
      .values({ displayName: "Activity", email: "activity@example.com", passwordHash: "unused" })
      .returning();
    if (!owner) throw new Error("Owner missing.");
    const stamps = [".300000", ".200002", ".200001", ".100000"];
    const actions = ["task.created", "knowledge.saved", "reminder.created", "mail.updated"];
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
    const audit = createAuditService(database.db, { now: () => new Date("2026-12-17T00:00:00Z") });
    const pageAll = async (actorType: "user" | "agent") => {
      const seen: string[] = [];
      let cursor: string | undefined;
      for (;;) {
        const page = await audit.listPage(
          { actorType, actorId: owner.id, userId: owner.id, scopes: new Set(["audit:read"]) },
          { cursor, limit: 1 },
        );
        seen.push(...page.events.map((event) => event.action));
        if (!page.nextCursor) return seen;
        cursor = page.nextCursor;
      }
    };
    expect(await pageAll("user")).toEqual(actions);
    // Agents never see memory activity, on any page.
    expect(await pageAll("agent")).toEqual(
      actions.filter((action) => !action.startsWith("knowledge.")),
    );
    expect(
      await audit.list(
        { actorType: "user", actorId: owner.id, userId: owner.id, scopes: new Set(["audit:read"]) },
        2,
      ),
    ).toHaveLength(2);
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
    const principal: Principal = {
      scopes: new Set(["audit:read"]),
      userId: owner.id,
      actorId: crypto.randomUUID(),
      actorType: "agent",
    };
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
        sources: [{ workspace: "finances", entityType: "finance_account", entityIds: [source] }],
      }),
    };
    const audit = createAuditService(db, { now, activityAccess });
    const diagnostics = createFinanceDiagnosticsService({ db, now, activityAccess });
    const event = {
      userId: owner.id,
      actorId: owner.id,
      actorType: "user" as const,
      requestId: "r",
      entityType: "finance_account",
      entityId: source,
      createdAt: now(),
    };
    await db
      .insert(auditEvents)
      .values([
        ...Array.from({ length: 51 }, (_, i) => ({ ...event, action: `finance.group${i}` })),
        { ...event, entityId: excluded, action: "a.secret" },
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
    expect(seen.every((e) => e.entityId === source && e.action.startsWith("finance.group"))).toBe(
      true,
    );
    const stranger = { ...principal, actorId: crypto.randomUUID() };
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
    const principal: Principal = {
      actorId: owner.id,
      userId: owner.id,
      actorType: "user",
      scopes: new Set(["audit:read"]),
    };
    const source = crypto.randomUUID();
    await db
      .insert(auditEvents)
      .values({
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
              sources: [{ workspace: "mail", entityType: "mail_account", entityIds: [source] }],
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
    const principal: Principal = {
      scopes: new Set(["audit:read"]),
      actorId: owner.id,
      actorType: "user",
      userId: owner.id,
    };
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
