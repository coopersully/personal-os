import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  accessTokens,
  auditEvents,
  computerDays,
  computers,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  taskLists,
  reminders as taskRows,
  users,
} from "@personal-os/database";
import {
  accessScopeSchema,
  type ComputerAction,
  type ComputerOverview,
  type ComputerPairing,
  type ComputerReport,
  type ComputerReportReply,
  computerOverviewSchema,
  tasksHostScopes,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { createComputerService } from "../computers/service.js";
import { errorResponse } from "../errors.js";
import { createTaskService } from "../tasks/service.js";
import type { AppEnv, Principal } from "../types.js";
import { registerComputerReportRoutes, registerComputerRoutes } from "./computers.js";

const gb = 1_000_000_000;
const minute = 60_000;
const day = 24 * 60 * minute;
const digest = "a".repeat(64);

describe.sequential("computers", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let clock = new Date("2026-03-02T15:00:00Z");
  const later = (ms: number) => {
    clock = new Date(clock.getTime() + ms);
  };

  function open(principal: Principal | null) {
    const app = new Hono<AppEnv>();
    app.use("*", async (c, next) => {
      c.set("requestId", randomUUID());
      if (principal) c.set("principal", principal);
      await next();
    });
    app.onError(errorResponse);
    const tasks = createTaskService({
      db: database.db,
      now: () => clock,
      movePreviewSecret: "computers-integration-test-secret",
    });
    const service = createComputerService({
      apiBaseUrl: "https://api.example.test/",
      db: database.db,
      now: () => clock,
      tasks,
    });
    registerComputerReportRoutes({
      app,
      apiBaseUrl: "https://api.example.test",
      computers: service,
      scriptFolder: new URL("../../reporter/", import.meta.url),
    });
    if (principal)
      registerComputerRoutes({
        app,
        computers: service,
        mutationContext: () => ({ principal, requestId: randomUUID() }),
      });
    const call = (method: string, path: string, body?: unknown, headers = {}) =>
      app.request(`/v1/${path}`, {
        method,
        headers: { "content-type": "application/json", ...headers },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    return {
      call,
      list: async () => computerOverviewSchema.parse(await (await call("GET", "computers")).json()),
      run: async (id: string, body: unknown) => {
        const response = await call("POST", `computers/${id}/actions`, body);
        return {
          status: response.status,
          action: ((await response.json()) as { action: ComputerAction }).action,
        };
      },
    };
  }

  async function person(name: string) {
    const [user] = await database.db
      .insert(users)
      .values({ displayName: name, email: `${name}@example.test`, passwordHash: "unused" })
      .returning();
    if (!user) throw new Error("User was not created");
    await database.db
      .insert(taskLists)
      .values({ userId: user.id, name: "Inbox", normalizedName: "inbox", kind: "inbox" })
      .onConflictDoNothing();
    const principal: Principal = {
      userId: user.id,
      actorId: user.id,
      actorType: "user",
      scopes: new Set(accessScopeSchema.options),
    };
    return { userId: user.id, ...open(principal) };
  }

  async function agent(userId: string, name: string) {
    const [token] = await database.db
      .insert(accessTokens)
      .values({ userId, name, tokenHash: randomUUID(), scopes: ["tasks:read"] })
      .returning();
    if (!token) throw new Error("Token was not created");
    const connectionId = token.authorizationConnectionId;
    return {
      connectionId,
      ...open({
        userId,
        actorId: token.id,
        actorType: "agent",
        authorizationConnectionId: connectionId,
        scopes: new Set(["tasks:read"]),
      }),
    };
  }

  const device = open.bind(null, null);
  async function add(owner: Awaited<ReturnType<typeof person>>, name: string, kind: string) {
    const machine = randomUUID().replaceAll("-", "").repeat(2);
    const pairing = (await (
      await owner.call("POST", "computers/pairings")
    ).json()) as ComputerPairing;
    const code = pairing.commands.macos.split(" ").at(-1);
    const response = await device().call("POST", "computer-reports/pair", {
      code,
      name,
      platform: "macos",
      kind,
      machine,
    });
    const { token } = (await response.json()) as { token: string };
    const send = (input: ComputerReport) =>
      device().call("POST", "computer-reports", input, { authorization: `Computer ${token}` });
    return {
      code,
      machine,
      token,
      send,
      report: async (input: ComputerReport) =>
        (await (await send(input)).json()) as ComputerReportReply,
      id: async () => (await owner.list()).computers.find((one) => one.name === name)?.id ?? "",
    };
  }
  const report = (
    change: Partial<Omit<ComputerReport, "reading">> & {
      reading?: Partial<ComputerReport["reading"]>;
    } = {},
  ): ComputerReport => ({
    reporter: "1",
    can: [],
    wake: [{ mac: "02:00:00:00:00:01", broadcast: "192.0.2.255" }],
    results: [],
    icloudFiles: false,
    icloudResults: [],
    ...change,
    reading: {
      osVersion: "macOS 26.6",
      uptimeSeconds: 86_400,
      processorPercent: 12,
      memory: { usedBytes: 9 * gb, totalBytes: 16 * gb, tight: false },
      disk: { totalBytes: 250 * gb, freeBytes: 100 * gb },
      heat: "normal",
      battery: null,
      updates: [],
      copy: { set: true, lastAt: null },
      nohmi: null,
      ...change.reading,
    },
  });
  const cleanup = {
    digest,
    label: "old backups",
    keeps: "The newest three stay.",
    bytes: 23 * gb,
    files: [{ name: "one.tar", bytes: 23 * gb, changedAt: "2026-01-01T00:00:00.000Z" }],
  };

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("adds a computer with a code that works once and keeps it when set up again", async () => {
    const owner = await person("adds");
    expect(await owner.list()).toMatchObject({ computers: [], question: null });
    const mini = await add(owner, "Mac Mini", "mini");
    expect((await owner.list()).computers).toMatchObject([
      { name: "Mac Mini", alwaysOn: true, on: false, reading: null, room: null },
    ]);
    const again = { name: "Mac Mini", platform: "macos", kind: "mini", machine: mini.machine };
    const reused = await device().call("POST", "computer-reports/pair", {
      ...again,
      code: mini.code,
    });
    expect(reused.status).toBe(401);

    const code = async () =>
      (
        (await (await owner.call("POST", "computers/pairings")).json()) as ComputerPairing
      ).commands.windows.match(/'(.+)'/)?.[1];
    // Opening the page again and again never locks the person out; the oldest lines make way.
    const first = await code();
    for (let line = 0; line < 10; line += 1) await code();
    expect(
      (await device().call("POST", "computer-reports/pair", { ...again, code: first })).status,
    ).toBe(401);
    const expired = await code();
    expect(expired).toMatch(/^add_/);
    later(31 * minute);
    expect(
      (await device().call("POST", "computer-reports/pair", { ...again, code: expired })).status,
    ).toBe(401);

    expect((await mini.send(report())).status).toBe(200);
    expect(
      (await device().call("POST", "computer-reports/pair", { ...again, code: await code() }))
        .status,
    ).toBe(201);
    // The same machine stays one computer, and its old token stops working.
    expect((await owner.list()).computers).toHaveLength(1);
    // The page that waits for a computer learns about this one too.
    expect((await owner.list()).lately[0]).toMatchObject({ kind: "added", detail: "Set up again" });
    expect((await mini.send(report())).status).toBe(401);
    // Another of the same model gets a name of its own.
    await add(owner, "Mac Mini", "mini");
    expect((await owner.list()).computers.map(({ name }) => name).sort()).toEqual([
      "Mac Mini",
      "Mac Mini 2",
    ]);
  });

  it("shows vitals, hides wake addresses and never mixes two people", async () => {
    const owner = await person("vitals");
    const other = await person("stranger");
    const mac = await add(owner, "MacBook", "laptop");
    await mac.report(report());
    const text = await (await owner.call("GET", "computers")).text();
    expect(text).not.toContain("02:00:00:00:00:01");
    expect(text).not.toContain("192.0.2.255");
    const [shown] = (JSON.parse(text) as ComputerOverview).computers;
    expect(shown).toMatchObject({
      on: true,
      reading: { processorPercent: 12 },
      room: { usedBytes: 150 * gb, freeBytes: 100 * gb, low: false, fullOn: null },
    });
    expect((await other.list()).computers).toEqual([]);
    const id = shown?.id ?? "";
    for (const [method, path, body] of [
      ["PATCH", `computers/${id}`, { name: "Mine" }],
      ["DELETE", `computers/${id}`, undefined],
      ["POST", `computers/${id}/actions`, { kind: "wake" }],
      ["PUT", `computers/${id}/access`, { connectionId: randomUUID(), level: "off" }],
    ] as const)
      expect((await other.call(method, path, body)).status).toBe(404);

    expect((await owner.call("PATCH", `computers/${id}`, { name: "Studio" })).status).toBe(200);
    later(6 * minute);
    expect((await owner.list()).computers).toMatchObject([{ name: "Studio", on: false }]);
    expect((await owner.call("DELETE", `computers/${id}`)).status).toBe(200);
    expect((await mac.send(report())).status).toBe(401);
    expect((await device().call("POST", "computer-reports", report())).status).toBe(401);
  });

  it("records updates and restarts it notices", async () => {
    const owner = await person("history");
    const mac = await add(owner, "MacBook", "laptop");
    await mac.report(report());
    later(minute);
    await mac.report(report({ reading: { osVersion: "macOS 26.7" } }));
    later(10 * minute);
    await mac.report(report({ reading: { osVersion: "macOS 26.7", uptimeSeconds: 60 } }));
    expect((await owner.list()).lately.map(({ kind }) => kind)).toEqual([
      "restart",
      "update",
      "added",
    ]);
  });

  it("wakes a computer through one that stays on, and only believes it when it reports", async () => {
    const owner = await person("wakes");
    const mini = await add(owner, "Mac Mini", "mini");
    const mac = await add(owner, "MacBook", "laptop");
    await mac.report(report());
    const id = await mac.id();
    expect((await owner.run(id, { kind: "wake" })).status).toBe(409);
    later(10 * minute);
    // Nothing that is on can send it yet.
    expect((await owner.run(id, { kind: "wake" })).status).toBe(409);
    await mini.report(report({ can: ["wake"] }));
    expect((await owner.list()).computers.find((one) => one.id === id)).toMatchObject({
      can: ["wake"],
      wokenBy: "Mac Mini",
    });
    const first = await owner.run(id, { kind: "wake" });
    expect(first).toMatchObject({ status: 202, action: { status: "waiting" } });
    // Asking twice is one wake-up.
    expect((await owner.run(id, { kind: "wake" })).action.id).toBe(first.action.id);
    const { orders } = await mini.report(report({ can: ["wake"] }));
    expect(orders).toEqual([
      {
        id: first.action.id,
        kind: "wake",
        wake: [{ mac: "02:00:00:00:00:01", broadcast: "192.0.2.255" }],
      },
    ]);
    const status = async () =>
      (await owner.list()).computers.find((one) => one.id === id)?.actions[0];
    await mini.report(report({ can: ["wake"], results: [{ id: first.action.id, ok: true }] }));
    expect(await status()).toMatchObject({ status: "running" });
    later(minute);
    await mac.report(report());
    expect(await status()).toMatchObject({ status: "done" });
    expect((await owner.list()).lately[0]?.title).toBe("The MacBook woke up");

    later(10 * minute);
    await mini.report(report({ can: ["wake"] }));
    await owner.run(id, { kind: "wake" });
    await mini.report(report({ can: ["wake"] }));
    later(4 * minute);
    expect(await status()).toMatchObject({ status: "failed", reason: "Tried for 3 minutes." });
  });

  it("hands over what a report can answer for, with a restart last", async () => {
    const owner = await person("many");
    const mini = await add(owner, "Mac Mini", "mini");
    const names = Array.from({ length: 11 }, (_, n) => `PC ${n}`);
    const others = [];
    for (const name of names) {
      const one = await add(owner, name, "desktop");
      await one.report(report());
      others.push(await one.id());
    }
    later(6 * minute);
    const can: ComputerReport["can"] = ["wake", "restart"];
    await mini.report(report({ can }));
    await owner.run(await mini.id(), { kind: "restart" });
    for (const id of others) await owner.run(id, { kind: "wake" });
    const first = await mini.report(report({ can }));
    expect(first.orders).toHaveLength(10);
    expect(first.orders.at(-1)?.kind).toBe("restart");
    const results = first.orders.map(({ id }) => ({ id, ok: false, reason: "No." }));
    expect((await mini.report(report({ can, results }))).orders).toHaveLength(2);
  });

  it("keeps what an update was waiting since when a report can't tell", async () => {
    const owner = await person("updates");
    const mac = await add(owner, "MacBook", "laptop");
    const seen = (updates: string[] | null) => mac.report(report({ reading: { updates } }));
    const since = async () =>
      (await database.db.select().from(computers).where(eq(computers.userId, owner.userId)))[0]
        ?.updateSince;
    await seen(["macOS 26.7"]);
    const first = await since();
    expect(first).toBeInstanceOf(Date);
    later(day);
    await seen(null);
    await seen(["macOS 26.7"]);
    expect(await since()).toEqual(first);
    await seen([]);
    expect(await since()).toBeNull();
  });

  it("takes back a wake-up an app started once the app may no longer run things", async () => {
    const owner = await person("withdrawn");
    const mini = await add(owner, "Mac Mini", "mini");
    const mac = await add(owner, "MacBook", "laptop");
    await mac.report(report());
    later(6 * minute);
    await mini.report(report({ can: ["wake"] }));
    const macId = await mac.id();
    const app = await agent(owner.userId, "Claude");
    const allow = (level: string) =>
      owner.call("PUT", `computers/${macId}/access`, { connectionId: app.connectionId, level });
    for (const level of ["look", "off"]) {
      await allow("run");
      expect((await app.run(macId, { kind: "wake" })).action.status).toBe("waiting");
      await allow(level);
      expect((await mini.report(report({ can: ["wake"] }))).orders).toEqual([]);
    }
  });

  it("restarts, and clears exactly the list the person saw", async () => {
    const owner = await person("does");
    const mini = await add(owner, "Mac Mini", "mini");
    const can: ComputerReport["can"] = ["restart", "restart_nohmi", "clear"];
    const tight = { disk: { totalBytes: 250 * gb, freeBytes: 9 * gb } };
    await mini.report(report({ can, cleanup, reading: tight }));
    const id = await mini.id();
    expect((await owner.run(id, { kind: "clear" })).status).toBe(400);
    expect((await owner.run(id, { kind: "clear", digest: "b".repeat(64) })).status).toBe(409);

    const { question } = await owner.list();
    expect(question).toMatchObject({
      id: `clear:${id}:${digest}`,
      title: "Clear 23 GB of old backups?",
      yes: "Clear 23 GB",
      files: true,
    });
    const answer = (value: string) =>
      owner.call("POST", "computers/answers", { id: question?.id, answer: value });
    expect((await answer("yes")).status).toBe(200);
    expect((await answer("yes")).status).toBe(409);
    const { orders } = await mini.report(report({ can, reading: tight }));
    expect(orders).toMatchObject([{ kind: "clear", digest }]);
    await mini.report(
      report({
        can,
        cleanup: null,
        results: [{ id: orders[0]?.id ?? "", ok: true, freedBytes: 22 * gb }],
      }),
    );
    expect(await owner.list()).toMatchObject({
      question: null,
      lately: [{ title: "Cleared 22 GB on the Mac Mini", detail: "You said yes" }, {}],
    });

    await owner.run(id, { kind: "restart" });
    await mini.report(report({ can }));
    later(2 * minute);
    await mini.report(report({ can, reading: { uptimeSeconds: 90 } }));
    expect((await owner.list()).lately.map(({ title }) => title)).toEqual([
      "The Mac Mini restarted",
      "Cleared 22 GB on the Mac Mini",
      "The Mac Mini was added",
    ]);
    await owner.run(id, { kind: "restart_nohmi" });
    const next = await mini.report(report({ can }));
    await mini.report(
      report({ can, results: [{ id: next.orders[0]?.id ?? "", ok: false, reason: "No." }] }),
    );
    expect((await owner.list()).lately[0]).toMatchObject({
      title: "nohmi didn’t restart",
      detail: "No.",
    });
  });

  it("says why it can't do something, and what became of what nobody picked up", async () => {
    const owner = await person("refused");
    const mini = await add(owner, "Mac Mini", "mini");
    await mini.report(report());
    const id = await mini.id();
    const refusal = async (body: unknown) => {
      const response = await owner.call("POST", `computers/${id}/actions`, body);
      expect(response.status).toBe(409);
      return ((await response.json()) as { error: { message: string } }).error.message;
    };
    expect(await refusal({ kind: "wake" })).toBe("The Mac Mini is already on.");
    expect(await refusal({ kind: "restart" })).toBe("The Mac Mini isn’t set up to do that.");
    const can: ComputerReport["can"] = ["restart", "restart_nohmi", "clear"];
    const last = async () => (await owner.list()).computers[0]?.actions[0];
    await mini.report(report({ can }));
    await owner.run(id, { kind: "restart" });
    later(4 * minute);
    expect(await last()).toMatchObject({
      status: "failed",
      reason: "The Mac Mini didn’t pick it up.",
    });
    for (const [kind, reason] of [
      ["restart_nohmi", "It didn’t say it came back."],
      ["restart", "It hasn’t come back yet."],
    ] as const) {
      await mini.report(report({ can }));
      await owner.run(id, { kind });
      expect((await mini.report(report({ can }))).orders).toMatchObject([{ kind }]);
      later(20 * minute);
      expect(await last()).toMatchObject({ kind, status: "failed", reason });
    }
    expect(await refusal({ kind: "restart" })).toBe("The Mac Mini is off.");
    expect(await refusal({ kind: "wake" })).toBe("Nothing that is on can wake the Mac Mini now.");
    await mini.report(report({ can, cleanup }));
    await owner.run(id, { kind: "clear", digest });
    const { orders } = await mini.report(report({ can, cleanup }));
    await mini.report(
      report({ can, cleanup, results: [{ id: orders[0]?.id ?? "", ok: false, reason: "" }] }),
    );
    expect(await last()).toMatchObject({
      kind: "clear",
      status: "failed",
      reason: "The computer couldn’t do it.",
    });
  });

  it("believes a computer only about its own work, and lets a question run out", async () => {
    const owner = await person("answers");
    const mini = await add(owner, "Mac Mini", "mini");
    const can: ComputerReport["can"] = ["restart_nohmi"];
    await mini.report(report({ can }));
    const id = await mini.id();
    await owner.run(id, { kind: "restart_nohmi" });
    const { orders } = await mini.report(report({ can }));
    await mini.report(report({ can, results: [{ id: randomUUID(), ok: true }] }));
    const last = async () => (await owner.list()).computers[0]?.actions[0];
    expect(await last()).toMatchObject({ status: "running" });
    await mini.report(report({ can, results: [{ id: orders[0]?.id ?? "", ok: true }] }));
    expect(await last()).toMatchObject({ status: "done" });

    const app = await agent(owner.userId, "Claude");
    await owner.call("PUT", `computers/${id}/access`, {
      connectionId: app.connectionId,
      level: "run",
    });
    later(minute);
    expect((await app.run(id, { kind: "restart_nohmi" })).action.status).toBe("asked");
    later(day + minute);
    expect(await last()).toMatchObject({ status: "declined", reason: "Nobody answered in a day." });
  });

  it("changes only what the person changed about a computer", async () => {
    const owner = await person("renames");
    const mini = await add(owner, "Mac Mini", "mini");
    const id = await mini.id();
    const change = async (body: unknown) => {
      expect((await owner.call("PATCH", `computers/${id}`, body)).status).toBe(200);
      return (await owner.list()).computers[0];
    };
    expect(await change({ name: "Studio" })).toMatchObject({ name: "Studio", alwaysOn: true });
    expect(await change({ alwaysOn: false })).toMatchObject({ name: "Studio", alwaysOn: false });
  });

  it("turns a yes into one task and remembers a no", async () => {
    const owner = await person("asks");
    const mac = await add(owner, "MacBook", "laptop");
    await mac.report(report({ reading: { copy: { set: false, lastAt: null } } }));
    const id = await mac.id();
    const { question } = await owner.list();
    expect(question?.id).toBe(`copy:${id}`);
    const both = await Promise.all(
      [1, 2].map(() =>
        owner.call("POST", "computers/answers", { id: question?.id, answer: "yes" }),
      ),
    );
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(
      (await database.db.select().from(taskRows).where(eq(taskRows.userId, owner.userId))).map(
        ({ title }) => title,
      ),
    ).toEqual(["Set up a backup of the MacBook"]);
    expect((await owner.list()).question).toBeNull();

    const tight = { disk: { totalBytes: 250 * gb, freeBytes: 9 * gb } };
    await mac.report(report({ reading: tight }));
    const room = (await owner.list()).question;
    expect(room?.id).toBe(`room:${id}`);
    await owner.call("POST", "computers/answers", { id: room?.id, answer: "no" });
    expect((await owner.list()).question).toBeNull();
    later(15 * day);
    await mac.report(report({ reading: tight }));
    expect((await owner.list()).question?.id).toBe(`room:${id}`);

    later(31 * day);
    const quiet = (await owner.list()).question;
    expect(quiet?.title).toBe("Remove the MacBook?");
    await owner.call("POST", "computers/answers", { id: quiet?.id, answer: "yes" });
    expect((await owner.list()).computers).toEqual([]);
  });

  it("gives an app only what the person turned on, and asks before anything but a wake-up", async () => {
    const owner = await person("reach");
    const mini = await add(owner, "Mac Mini", "mini");
    const mac = await add(owner, "MacBook", "laptop");
    const can: ComputerReport["can"] = ["wake", "restart", "clear"];
    const tight = { disk: { totalBytes: 250 * gb, freeBytes: 9 * gb } };
    await mac.report(report());
    later(6 * minute);
    await mini.report(report({ can, cleanup, reading: tight }));
    const [miniId, macId] = [await mini.id(), await mac.id()];
    const app = await agent(owner.userId, "Claude");
    const allow = (id: string, level: string, connectionId = app.connectionId) =>
      owner.call("PUT", `computers/${id}/access`, { connectionId, level });

    expect(await app.list()).toMatchObject({ computers: [], question: null, lately: [] });
    expect((await app.run(miniId, { kind: "restart" })).status).toBe(404);
    expect((await allow(miniId, "look", randomUUID())).status).toBe(404);
    expect((await allow(miniId, "look")).status).toBe(200);
    const seen = await app.list();
    expect(seen.computers.map(({ name }) => name)).toEqual(["Mac Mini"]);
    expect(seen).toMatchObject({ question: null, computers: [{ access: [] }] });
    expect((await app.run(miniId, { kind: "restart" })).status).toBe(403);
    for (const [method, path, body] of [
      ["PUT", `computers/${miniId}/access`, { connectionId: app.connectionId, level: "run" }],
      ["PATCH", `computers/${miniId}`, { name: "Mine" }],
      ["DELETE", `computers/${miniId}`, undefined],
      ["POST", "computers/answers", { id: "x", answer: "yes" }],
    ] as const)
      expect((await app.call(method, path, body)).status).toBe(403);

    await allow(miniId, "run");
    await allow(macId, "run");
    expect((await app.run(macId, { kind: "wake" })).action.status).toBe("waiting");
    const asked = await app.run(miniId, { kind: "clear", digest });
    expect(asked.action).toMatchObject({ status: "asked", askedBy: "Claude" });
    // Nothing reaches the computer before the person's yes.
    const before = await mini.report(report({ can, cleanup, reading: tight }));
    expect(before.orders.map(({ kind }) => kind)).toEqual(["wake"]);
    const { question } = await owner.list();
    expect(question).toMatchObject({
      id: `action:${asked.action.id}`,
      title: "Clear 23 GB of old backups?",
    });
    // The list moved on, so the person would be shown other files than the ones Claude asked about.
    const moved = "c".repeat(64);
    await mini.report(report({ can, cleanup: { ...cleanup, digest: moved } }));
    expect((await owner.list()).question).toBeNull();
    const yes = (id: string) => owner.call("POST", "computers/answers", { id, answer: "yes" });
    expect((await yes(question?.id ?? "")).status).toBe(409);
    // Nobody said no, so Claude may ask about the new one at once.
    const again = await app.run(miniId, { kind: "clear", digest: moved });
    expect((await yes(`action:${again.action.id}`)).status).toBe(200);
    const after = await mini.report(report({ can }));
    expect(after.orders).toMatchObject([{ kind: "clear", digest: moved }]);

    const restart = await app.run(miniId, { kind: "restart" });
    expect(restart.action.status).toBe("asked");
    await owner.call("POST", "computers/answers", {
      id: `action:${restart.action.id}`,
      answer: "no",
    });
    expect((await mini.report(report({ can }))).orders).toEqual([]);
    // A no holds for a day.
    expect((await app.run(miniId, { kind: "restart" })).status).toBe(409);
    later(25 * 60 * minute);
    await mini.report(report({ can }));
    expect((await app.run(miniId, { kind: "restart" })).status).toBe(202);
    // Its own settings stopped allowing it before the person answered.
    await mini.report(report({ can: ["wake"] }));
    expect((await owner.list()).question).toBeNull();
    await mini.report(report({ can }));
    await app.run(miniId, { kind: "restart" });
    expect((await owner.list()).question?.kind).toBe("restart");
    await allow(miniId, "off");
    expect((await owner.list()).question).toBeNull();
    expect((await app.list()).computers.map(({ name }) => name)).toEqual(["MacBook"]);

    const routine = open({
      userId: owner.userId,
      actorId: randomUUID(),
      actorType: "agent",
      authorizationConnectionId: app.connectionId,
      scopes: new Set(tasksHostScopes),
    });
    expect((await routine.call("GET", "computers")).status).toBe(403);
    const actions = await database.db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.userId, owner.userId));
    expect(new Set(actions.map(({ action }) => action))).toEqual(
      new Set([
        "computer.pairing_started",
        "computer.added",
        "computer.access_changed",
        "computer.action_started",
        "computer.action_asked",
        "computer.action_declined",
      ]),
    );
  });

  it("keeps one storage reading a day, for 90 days", async () => {
    const owner = await person("days");
    const mac = await add(owner, "MacBook", "laptop");
    await mac.report(report());
    await mac.report(report({ reading: { disk: { totalBytes: 250 * gb, freeBytes: 90 * gb } } }));
    const id = await mac.id();
    const rows = () =>
      database.db.select().from(computerDays).where(eq(computerDays.computerId, id));
    expect(await rows()).toMatchObject([{ usedBytes: 160 * gb }]);
    later(100 * day);
    await mac.report(report());
    expect(await rows()).toHaveLength(1);
  });

  it("serves the setup scripts with this server's address in them", async () => {
    for (const path of ["setup/macos", "reporter/macos", "setup/windows", "reporter/windows"]) {
      const text = await (await device().call("GET", `computer-reports/${path}`)).text();
      expect(text).toContain("https://api.example.test");
      expect(text).not.toContain("__NOHMI_API__");
    }
    expect((await device().call("GET", "computer-reports/setup/linux")).status).toBe(404);
  });
});
