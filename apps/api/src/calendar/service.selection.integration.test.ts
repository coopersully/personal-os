import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  auditEvents,
  calendarAccounts,
  calendars,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import type { Principal } from "../types.js";
import { createCalendarService } from "./service.js";

describe("Atomic Calendar selection", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  const gateway = vi.fn(async () => {
    throw new Error("No provider calls for display preferences");
  });
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 180000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  afterEach(() => {
    expect(gateway).not.toHaveBeenCalled();
  });

  async function fixture() {
    const { db } = database;
    const userId = randomUUID(),
      primary = randomUUID(),
      backing = randomUUID(),
      local = randomUUID();
    const a = randomUUID(),
      b = randomUUID(),
      c = randomUUID();
    const email = `${userId}@example.com`;
    await db
      .insert(users)
      .values({ id: userId, email, displayName: "Owner", passwordHash: "unused" });
    await db.insert(calendarAccounts).values([
      { id: a, userId, email, provider: "google", label: "Main" },
      { id: b, userId, email, provider: "google", label: "Mirror" },
      { id: c, userId, email, provider: "local", label: "Private" },
    ]);
    const remote = {
      userId,
      provider: "google" as const,
      timezone: "UTC",
      remoteCalendarId: "shared",
      isSelected: true,
    };
    await db.insert(calendars).values([
      { ...remote, id: primary, accountId: a, name: "Work", isPrimary: true },
      { ...remote, id: backing, accountId: b, name: "Alphabetically first", isWritable: false },
      {
        id: local,
        userId,
        accountId: c,
        provider: "local",
        timezone: "UTC",
        name: "Home",
        isSelected: false,
      },
    ]);
    const principal: Principal = {
      actorType: "user",
      actorId: userId,
      userId,
      scopes: new Set(["calendar:read", "calendar:write"]),
    };
    const context = { principal, requestId: "selection" };
    const service = createCalendarService({
      db,
      now: () => new Date("2026-12-18T12:00:00Z"),
      connectedEvents: { create: gateway, update: gateway, delete: gateway },
    });
    const current = async () =>
      (await service.list(userId)).map(({ id, isSelected }) => ({ id, isSelected }));
    const input = { expected: await current(), selectedIds: [local] };
    const rows = () =>
      db.select().from(calendars).where(eq(calendars.userId, userId)).orderBy(calendars.id);
    const audit = () => db.select().from(auditEvents).where(eq(auditEvents.userId, userId));
    const apply = (value = input) => service.applyCalendarSelection(value, context);
    return {
      service,
      context,
      primary,
      backing,
      local,
      backingAccount: b,
      input,
      apply,
      current,
      rows,
      audit,
    };
  }

  it("changes every backing record and returns the same representatives in list order", async () => {
    const f = await fixture();
    expect(f.input.expected).toEqual([
      { id: f.local, isSelected: false },
      { id: f.primary, isSelected: true },
    ]);
    const result = await f.apply();
    expect(result).toEqual(await f.service.list(f.context.principal.userId));
    expect(await f.current()).toEqual([
      { id: f.local, isSelected: true },
      { id: f.primary, isSelected: false },
    ]);
    expect((await f.rows()).filter((row) => row.isSelected).map((row) => row.id)).toEqual([
      f.local,
    ]);
    const audit = await f.audit();
    expect(audit.map((row) => row.entityId).sort()).toEqual([f.primary, f.backing, f.local].sort());
    expect(
      audit.every(
        (row) => row.requestId === "selection" && row.before?.isSelected !== row.after?.isSelected,
      ),
    ).toBe(true);
    // A fresh no-op doesn't write; an old click cannot overwrite the newer selection.
    expect(await f.apply({ ...f.input, expected: await f.current() })).toEqual(result);
    await expect(f.apply()).rejects.toMatchObject({ code: "conflict" });
    expect(await f.audit()).toHaveLength(3);
  });

  it("keeps the account's name on a calendar that is shown, hidden or renamed", async () => {
    const f = await fixture();
    const shown = await f.service.setSelected(f.local, true, f.context);
    expect(shown.source?.accountLabel).toBe("Private");
    const listed = await f.service.list(f.context.principal.userId);
    expect(listed.find(({ id }) => id === f.local)?.source).toEqual(shown.source);
  });

  it("answers that an event is missing for an address that names none", async () => {
    const f = await fixture();
    await expect(f.service.getEvent("nope", f.context.principal.userId)).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("repairs divergent backing rows even when the representative is already selected", async () => {
    const f = await fixture();
    await database.db
      .update(calendars)
      .set({ isSelected: false })
      .where(eq(calendars.id, f.backing));
    expect(await f.current()).toEqual(f.input.expected);
    await f.apply({ ...f.input, selectedIds: [f.primary] });
    expect(
      (await f.rows())
        .filter((row) => row.isSelected)
        .map((row) => row.id)
        .sort(),
    ).toEqual([f.primary, f.backing].sort());
    expect(await f.audit()).toMatchObject([{ entityId: f.backing, action: "calendar.selected" }]);
  });

  it("rejects a changed representative even if the remote calendar is still present", async () => {
    const f = await fixture();
    await database.db
      .update(calendars)
      .set({ deletedAt: new Date() })
      .where(eq(calendars.id, f.primary));
    const before = await f.rows();
    await expect(f.apply()).rejects.toMatchObject({ code: "conflict" });
    expect(await f.rows()).toEqual(before);
    expect(await f.audit()).toEqual([]);
  });

  it("releases earlier locks while discovery holds a later account and inserts a calendar", async () => {
    const f = await fixture();
    const before = await f.rows();
    // Mirror saveCalendars: the claim locks the account before existing calendar
    // rows and the insert needs a key-share lock on the owner. Choose a late row
    // in the selection's ID order so this also exercises a partially locked set.
    const lastRemote = before.filter((row) => row.provider === "google").at(-1);
    if (!lastRemote) throw new Error("Missing discovery source");
    const discovered = randomUUID();
    // Bound a regression where selection waits on discovery instead of returning.
    const client = createDatabaseClient({
      connectionString: container.getConnectionUri(),
      options: "-c statement_timeout=5000",
    });
    try {
      const competing = createCalendarService({
        db: client.db,
        now: () => new Date(),
        connectedEvents: { create: gateway, update: gateway, delete: gateway },
      });
      await database.db.transaction(async (tx) => {
        await tx
          .select({ id: calendarAccounts.id })
          .from(calendarAccounts)
          .where(eq(calendarAccounts.id, lastRemote.accountId))
          .for("update");
        await tx
          .select({ id: calendars.id })
          .from(calendars)
          .where(eq(calendars.accountId, lastRemote.accountId))
          .orderBy(calendars.id)
          .for("update");
        await expect(competing.applyCalendarSelection(f.input, f.context)).rejects.toMatchObject({
          code: "conflict",
          status: 409,
        });
        await tx.insert(calendars).values({
          id: discovered,
          accountId: lastRemote.accountId,
          userId: lastRemote.userId,
          provider: "google",
          remoteCalendarId: "discovered",
          name: "New",
          timezone: "UTC",
        });
      });
      await expect(f.apply()).rejects.toMatchObject({ code: "conflict" });
      const after = await f.rows();
      expect(after.some((row) => row.id === discovered)).toBe(true);
      expect(after.filter((row) => row.id !== discovered)).toEqual(before);
      expect(await f.audit()).toEqual([]);
    } finally {
      await client.close();
    }
  });

  it("serializes competing clicks with the same starting inventory", async () => {
    const f = await fixture();
    const attempts = await Promise.allSettled([f.apply(), f.apply()]);
    expect(attempts.map((row) => row.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await f.audit()).toHaveLength(3);
  });

  it("rejects incomplete, stale, foreign, duplicate and nonrepresentative choices without writes", async () => {
    const f = await fixture(),
      other = await fixture();
    const before = await f.rows();
    const { expected, selectedIds } = f.input;
    const extra = { id: other.local, isSelected: false };
    for (const value of [
      { expected: expected.slice(1), selectedIds: [] },
      { expected: [...expected, extra], selectedIds: [other.local] },
      { expected: [...expected, ...expected], selectedIds },
      { expected, selectedIds: [f.local, f.local] },
      { expected, selectedIds: [f.backing] },
      { expected, selectedIds: [other.local] },
      { expected: expected.map((row) => ({ ...row, isSelected: false })), selectedIds },
    ])
      await expect(f.apply(value)).rejects.toMatchObject({
        code: expect.stringMatching(/conflict|invalid_request/),
      });
    await expect(
      f.service.applyCalendarSelection(f.input, {
        ...f.context,
        principal: { ...f.context.principal, actorType: "agent" },
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(await f.rows()).toEqual(before);
    expect(await f.audit()).toEqual([]);
    expect(await other.audit()).toEqual([]);
  });

  it("rejects an unchanged display when a backing account was turned off", async () => {
    const f = await fixture();
    await database.db
      .update(calendarAccounts)
      .set({ calendarEnabled: false })
      .where(eq(calendarAccounts.id, f.backingAccount));
    expect(await f.current()).toEqual(f.input.expected);
    const before = await f.rows();
    await expect(f.apply()).rejects.toMatchObject({ code: "conflict" });
    expect(await f.rows()).toEqual(before);
    expect(await f.audit()).toEqual([]);
  });

  it("still shows and hides calendars while an account needs reconnecting", async () => {
    const f = await fixture();
    await database.db
      .update(calendarAccounts)
      .set({
        syncRecovery: "reconnect",
        syncStatus: "error",
        syncError: "Reconnect",
        syncErrorCode: "auth",
        syncErrorCategory: "authorization",
        syncFailureCount: 1,
      })
      .where(eq(calendarAccounts.id, f.backingAccount));
    await f.apply();
    expect((await f.rows()).filter((row) => row.isSelected).map((row) => row.id)).toEqual([
      f.local,
    ]);
    expect(await f.audit()).toHaveLength(3);
  });

  it("rolls back every selected row when PostgreSQL rejects the audit", async () => {
    const f = await fixture();
    const before = await f.rows();
    // A NUL is invalid in a PostgreSQL text value. Only the audit uses requestId.
    await expect(
      f.service.applyCalendarSelection(f.input, { ...f.context, requestId: "invalid\u0000audit" }),
    ).rejects.toThrow();
    expect(await f.rows()).toEqual(before);
    expect(await f.audit()).toEqual([]);
  });
});
