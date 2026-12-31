import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeProviderItems,
  migrateDatabase,
  nativePushCharges,
  nativePushDeliveries,
  nativePushEvents,
  sessions,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createNativePushRuntime } from "../notifications/native-push-runtime.js";
import {
  CONNECTION_ALERT_DAILY_LIMIT,
  createNativePushService,
  NATIVE_PUSH_DAILY_LIMIT,
} from "../notifications/native-push-service.js";
import type { NativePushTransport } from "../notifications/native-push-transport.js";
import type { Principal, RequestLog } from "../types.js";
import { findConnectionProblems } from "./connection-problems.js";

const noon = new Date("2026-12-07T12:00:00Z");
const minutes = (count: number, from = noon) => new Date(from.getTime() + count * 60_000);
type Capabilities = NonNullable<(typeof calendarAccounts.$inferSelect)["syncCapabilities"]>;
type Recovery = "automatic" | "reconnect";

describe.sequential("a broken connection", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let clock = noon;
  const logs: RequestLog[] = [];
  const transport = vi.fn(
    async (_input: Parameters<NativePushTransport>[0]) => "accepted" as const,
  );
  const service = () =>
    createNativePushService({
      appBaseUrl: "https://app.example.com",
      db: database.db,
      encryptionKey: Buffer.alloc(32, 9).toString("base64"),
      config: {
        enabled: true,
        teamId: "TESTTEAM00",
        keyId: "TESTKEY000",
        privateKey: "unused",
        topic: "app.personal-os.mobile",
        environment: "production",
      },
      transport,
      now: () => clock,
      // The morning summary is a different alert; it never has anything to say here.
      todayBriefingBody: async () => ({ status: "empty" }) as never,
    });
  async function tick(at = clock) {
    clock = at;
    const runtime = createNativePushRuntime({
      db: database.db,
      enabled: () => true,
      dispatch: service().dispatch,
      now: () => clock,
      log: (entry) => logs.push(entry),
    });
    await runtime.run();
    runtime.quiesce();
  }
  const connectionEvents = () =>
    database.db
      .select()
      .from(nativePushEvents)
      .where(eq(nativePushEvents.sourceType, "connection_problem"));
  const bodies = () =>
    transport.mock.calls.map(([call]) => call.payload.aps.alert.body).filter((body) => body);
  const problems = (principal: Principal, at = clock) =>
    findConnectionProblems(database.db, principal.userId, at);

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });
  beforeEach(async () => {
    await database.db.delete(users);
    transport.mockClear();
    logs.length = 0;
    clock = noon;
  });

  async function owner(
    values: Partial<typeof users.$inferInsert> = {},
    device: { financeEnabled: boolean; mailEnabled?: boolean } | null = { financeEnabled: true },
  ): Promise<Principal> {
    const id = randomUUID();
    const sessionId = randomUUID();
    await database.db.insert(users).values({
      id,
      email: `${id}@example.com`,
      displayName: "Alerts",
      passwordHash: "unused",
      planningTimezone: "UTC",
      ...values,
    });
    await database.db.insert(sessions).values({
      id: sessionId,
      userId: id,
      tokenHash: randomUUID(),
      expiresAt: new Date("2028-01-01T00:00:00Z"),
    });
    const principal: Principal = {
      userId: id,
      actorId: id,
      actorType: "user",
      sessionId,
      scopes: new Set(["today:read"]),
    };
    if (device) {
      const at = clock;
      clock = minutes(-48 * 60);
      await service().register(principal, {
        installationId: id,
        token: randomUUID().replaceAll("-", "").repeat(2),
        environment: "production",
        ...device,
      });
      clock = at;
    }
    return principal;
  }
  const part = (recovery: Recovery | null, failures: number, workedAt: Date | null) => ({
    health: {
      status: recovery === "reconnect" ? "action_required" : recovery ? "delayed" : "healthy",
      recovery,
    },
    failureCount: failures,
    lastSyncedAt: workedAt?.toISOString() ?? null,
  });
  const capabilities = (parts: Partial<Record<"mail" | "calendar", ReturnType<typeof part>>>) =>
    parts as unknown as Capabilities;
  const failed = (recovery: Recovery, failures: number, workedAt: Date | null) => ({
    syncStatus: "error" as const,
    syncError: "It failed.",
    syncErrorCode: "connector_failed",
    syncErrorCategory:
      recovery === "reconnect" ? ("authorization" as const) : ("temporary" as const),
    syncRecovery: recovery,
    syncFailureCount: failures,
    lastSyncedAt: workedAt,
  });
  const working = (at: Date) => ({
    syncStatus: "idle" as const,
    syncError: null,
    syncErrorCode: null,
    syncErrorCategory: null,
    syncRecovery: null,
    syncFailureCount: 0,
    lastSyncedAt: at,
    syncCapabilities: null,
  });
  async function account(
    principal: Principal,
    values: Partial<typeof calendarAccounts.$inferInsert> = {},
  ) {
    const [row] = await database.db
      .insert(calendarAccounts)
      .values({
        userId: principal.userId,
        provider: "google",
        label: "Personal",
        email: "sam@example.com",
        providerAccountId: randomUUID(),
        mailEnabled: true,
        createdAt: minutes(-90 * 24 * 60),
        ...values,
      })
      .returning();
    if (!row) throw new Error("missing account");
    return row;
  }
  const change = (id: string, values: Partial<typeof calendarAccounts.$inferInsert>) =>
    database.db.update(calendarAccounts).set(values).where(eq(calendarAccounts.id, id));
  const blocked = {
    syncState: "blocked",
    syncError: "It failed.",
    syncErrorCode: "plaid_failed",
    syncErrorCategory: "configuration",
    syncRecovery: "operator",
    syncFailureCount: 1,
  } as const;
  async function bank(
    principal: Principal,
    values: Partial<typeof financeProviderItems.$inferInsert> = {},
    codes: (string | null)[] = [null],
  ) {
    const [item] = await database.db
      .insert(financeProviderItems)
      .values({
        userId: principal.userId,
        provider: "plaid",
        providerItemId: randomUUID(),
        encryptedCredentials: { ciphertext: "x", iv: "x", tag: "x" } as never,
        ...blocked,
        lastSyncedAt: minutes(-60),
        ...values,
      })
      .returning();
    if (!item) throw new Error("missing item");
    const rows = [];
    for (const syncErrorCode of codes) {
      const [row] = await database.db
        .insert(financeAccounts)
        .values({
          userId: principal.userId,
          provider: "plaid",
          status: "connected",
          name: "Checking",
          institution: "Hometown Bank",
          providerAccountId: randomUUID(),
          providerItemId: item.providerItemId,
          providerItemRecordId: item.id,
          ...(syncErrorCode ? { ...blocked, syncErrorCode } : {}),
        })
        .returning();
      if (row) rows.push(row);
    }
    return { item, rows };
  }

  it("is one that needs the person at once, or that keeps failing for half an hour", async () => {
    const principal = await owner();
    const { id } = await account(principal, failed("automatic", 2, minutes(-60)));
    expect(await problems(principal)).toEqual([]);
    await change(id, failed("automatic", 3, minutes(-29)));
    expect(await problems(principal)).toEqual([]);
    expect(await problems(principal, minutes(1))).toMatchObject([
      {
        id,
        provider: "google",
        name: "sam@example.com",
        workspaces: ["mail", "calendar"],
        fix: "wait",
        lastWorkedAt: minutes(-29).toISOString(),
      },
    ]);
    await change(id, failed("reconnect", 1, minutes(-1)));
    expect(await problems(principal)).toMatchObject([{ fix: "reconnect" }]);
    await change(id, working(noon));
    expect(await problems(principal)).toEqual([]);
  });

  it("names only the workspaces that are missing something", async () => {
    const principal = await owner();
    const { id } = await account(principal, {
      ...failed("reconnect", 1, minutes(-5)),
      syncCapabilities: capabilities({
        mail: part("reconnect", 1, minutes(-20)),
        calendar: part(null, 0, minutes(-5)),
      }),
    });
    expect(await problems(principal)).toMatchObject([
      { id, workspaces: ["mail"], lastWorkedAt: minutes(-20).toISOString() },
    ]);
    await change(id, { mailEnabled: false });
    expect(await problems(principal)).toEqual([]);
  });

  it("counts a blocked bank, but not accounts the person or the bank dropped", async () => {
    const principal = await owner();
    const { item, rows } = await bank(principal, {}, ["plaid_account_missing_from_item", null]);
    await bank(principal, {}, ["finance_account_disconnected"]);
    await bank(principal, {
      syncState: "current",
      syncError: null,
      syncErrorCode: null,
      syncErrorCategory: null,
      syncRecovery: null,
      syncFailureCount: 0,
    });
    expect(await problems(principal)).toMatchObject([
      {
        id: item.id,
        provider: "plaid",
        name: "Hometown Bank",
        workspaces: ["finances"],
        fix: "wait",
        financeAccountId: rows[1]?.id,
      },
    ]);
    expect(await findConnectionProblems(database.db, randomUUID(), noon)).toEqual([]);
  });

  it("alerts at once, loudly, and only once until it works again", async () => {
    const principal = await owner();
    const { id } = await account(principal, failed("reconnect", 1, minutes(-5)));
    await tick();
    expect(bodies()).toEqual([
      "New email and events aren’t arriving. Google stopped letting nohmi in. Tap to reconnect.",
    ]);
    const sent = transport.mock.calls[0]?.[0];
    expect(sent).toMatchObject({
      lifetimeSeconds: 86_400,
      payload: { kind: "today", aps: { "interruption-level": "time-sensitive" } },
    });
    expect(JSON.stringify(sent)).not.toContain("sam@example.com");

    // Many more failures, and hours, are still the same news.
    await change(id, failed("reconnect", 9, minutes(-5)));
    await tick(minutes(5 * 60));
    await change(id, working(minutes(6 * 60)));
    await tick(minutes(6 * 60));
    expect(transport).toHaveBeenCalledTimes(1);

    // It broke again after working, so it is news again.
    await change(id, failed("reconnect", 1, minutes(6 * 60)));
    await tick(minutes(6 * 60 + 30));
    expect(transport).toHaveBeenCalledTimes(2);
    expect(await connectionEvents()).toHaveLength(2);
    expect(logs).toEqual([]);
  });

  it("alerts again only when waiting is no longer enough", async () => {
    const principal = await owner();
    const { id } = await account(principal, failed("automatic", 4, minutes(-40)));
    await tick();
    expect(bodies().at(-1)).toContain("nohmi can’t get through to Google right now.");
    await change(id, failed("reconnect", 5, minutes(-40)));
    await tick(minutes(20));
    expect(bodies().at(-1)).toContain("Tap to reconnect.");
    await change(id, failed("automatic", 6, minutes(-40)));
    await tick(minutes(60));
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it("covers several broken connections with one alert", async () => {
    const principal = await owner();
    await account(principal, failed("reconnect", 1, minutes(-5)));
    await bank(principal);
    await tick();
    await tick(minutes(20));
    expect(bodies()).toEqual([
      "New email, events and transactions aren’t arriving. 2 connections need a look.",
    ]);
  });

  it("holds through quiet hours, and says nothing if it was fixed by then", async () => {
    // Default quiet hours are ten at night to eight in the morning.
    const night = new Date("2026-12-07T23:00:00Z");
    const morning = new Date("2026-12-08T08:05:00Z");
    clock = night;
    const first = await owner();
    const second = await owner();
    const broken = await account(first, failed("reconnect", 1, minutes(-5, night)));
    await account(second, failed("reconnect", 1, minutes(-5, night)));
    await tick();
    expect(transport).not.toHaveBeenCalled();
    await change(broken.id, working(minutes(60, night)));
    await tick(morning);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("isn't held back by a busy day of other alerts, and has a ceiling of its own", async () => {
    const principal = await owner();
    const { id } = await account(principal, failed("reconnect", 1, minutes(-5)));
    const charge = (eventId: string) => ({ eventId, userId: principal.userId, chargedAt: clock });
    await database.db
      .insert(nativePushCharges)
      .values(Array.from({ length: NATIVE_PUSH_DAILY_LIMIT }, () => charge(randomUUID())));
    await tick();
    expect(transport).toHaveBeenCalledTimes(1);
    // A connection that keeps breaking stops at the ceiling.
    for (let round = 1; round <= CONNECTION_ALERT_DAILY_LIMIT; round += 1) {
      const at = minutes(round * 60);
      await change(id, failed("reconnect", 1, at));
      await tick(minutes(1, at));
    }
    expect(transport).toHaveBeenCalledTimes(CONNECTION_ALERT_DAILY_LIMIT);
    const outcomes = (await database.db.select().from(nativePushDeliveries)).map(
      (row) => row.outcomeCode,
    );
    expect(outcomes).toContain("push_budget_exhausted");
  });

  it("opens the repair of a single broken connection, and Today for the rest", async () => {
    const principal = await owner();
    const { id } = await account(principal, failed("reconnect", 1, minutes(-5)));
    await tick();
    const eventId = transport.mock.calls[0]?.[0].payload.eventId ?? "";
    expect(await service().resolve(principal, eventId, principal.userId)).toMatchObject({
      destination: "today",
      connection: { provider: "google", accountId: id, reconnect: true },
    });
    const { rows } = await bank(principal);
    expect(await service().resolve(principal, eventId, principal.userId)).not.toHaveProperty(
      "connection",
    );
    await change(id, working(noon));
    expect(await service().resolve(principal, eventId, principal.userId)).toMatchObject({
      connection: { provider: "plaid", accountId: rows[0]?.id, reconnect: false },
    });
    await database.db.delete(financeProviderItems);
    await database.db.delete(financeAccounts);
    const resolved = await service().resolve(principal, eventId, principal.userId);
    expect(resolved).toMatchObject({ destination: "today" });
    expect(resolved).not.toHaveProperty("connection");
  });

  it("tells an account about the workspaces it can open, on a phone that allows alerts", async () => {
    const financeOnly = await owner({ workspaceGrants: ["finances"] });
    await account(financeOnly, failed("reconnect", 1, minutes(-5)));
    expect(await problems(financeOnly)).toEqual([]);
    await bank(financeOnly);
    const silent = await owner({}, { financeEnabled: false, mailEnabled: false });
    await account(silent, failed("reconnect", 1, minutes(-5)));
    await tick();
    expect(bodies()).toEqual([
      "New transactions aren’t arriving. nohmi can’t get through to your bank right now.",
    ]);
  });
});
