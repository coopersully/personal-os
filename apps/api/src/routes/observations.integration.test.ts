import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { errorResponse } from "../errors.js";
import type { AppEnv, Principal } from "../types.js";
import { registerObservationRoutes } from "./observations.js";

let container: StartedPostgreSqlContainer, database: DatabaseClient, owner: string, other: string;
beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  database = createDatabaseClient(container.getConnectionUri());
  await migrateDatabase(database.db, resolve("packages/database/migrations"));
  const rows = await database.db
    .insert(users)
    .values(
      ["first", "second"].map((name) => ({
        displayName: name,
        email: `${name}@example.test`,
        passwordHash: "unused",
        planningTimezone: "America/New_York",
      })),
    )
    .returning();
  const [first, second] = rows;
  if (!first || !second) throw new Error("Users were not created");
  owner = first.id;
  other = second.id;
}, 120000);
afterAll(async () => {
  await database?.close();
  await container?.stop();
});

function session(
  userId: string,
  actorType: Principal["actorType"] = "user",
  scopes: Principal["scopes"] = new Set(["tracking:read", "tracking:write"]),
) {
  const app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("principal", { userId, actorId: userId, actorType, scopes });
    await next();
  });
  app.onError(errorResponse);
  registerObservationRoutes(app, database.db);
  const send = (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
  return {
    get: (path: string) => send("GET", path),
    post: (path: string, body?: unknown) => send("POST", path, body),
  };
}

const entry = (
  trackerId: string,
  entryRevision: number,
  value: unknown,
  entryId = "walk-2026-12-18",
) => ({
  trackerId,
  entryId,
  entryRevision,
  requestId: `${entryId}-r${entryRevision}`,
  value,
  observedAt: "2026-12-18T10:00:00-05:00",
  timeZone: "America/New_York",
});

async function createTracker(api: ReturnType<typeof session>, body: unknown) {
  const response = await api.post("/v1/trackers", body);
  expect(response.status).toBe(201);
  return ((await response.json()) as { tracker: { id: string } }).tracker.id;
}

describe("tracker and observation routes", () => {
  it("logs, corrects, retries and erases a direct entry without recreating it", async () => {
    const api = session(owner);
    const walk = await createTracker(api, { name: "Walk", kind: "duration", unit: "minutes" });
    const total = async () =>
      ((await (await api.get(`/v1/observations?trackerId=${walk}`)).json()) as { total: number })
        .total;

    expect((await api.post("/v1/observations", entry(walk, 1, 18))).status).toBe(200);
    expect(await total()).toBe(18);
    const corrected = await api.post("/v1/observations", entry(walk, 2, 15));
    const { observation } = (await corrected.json()) as {
      observation: { id: string; revision: number; value: number };
    };
    expect(observation).toMatchObject({ revision: 2, value: 15 });
    // An exact retry is accepted once; a retry with a different value conflicts.
    expect((await api.post("/v1/observations", entry(walk, 2, 15))).status).toBe(200);
    expect((await api.post("/v1/observations", entry(walk, 2, 16))).status).toBe(409);
    // Replaying the older request after the correction is a no-op, not a rollback.
    expect((await api.post("/v1/observations", entry(walk, 1, 18))).status).toBe(200);
    expect(await total()).toBe(15);

    const erased = await api.post("/v1/observations/erase", {
      id: observation.id,
      requestId: "erase-walk",
      expectedRevision: 2,
    });
    expect(await erased.json()).toMatchObject({
      observation: { erased: true, value: null, observedAt: null },
    });
    expect((await api.post("/v1/observations", entry(walk, 3, 20))).status).toBe(200);
    expect(await total()).toBe(0);
    const history = await (await api.get(`/v1/observations?trackerId=${walk}`)).json();
    expect(history).toEqual({ coverage: "complete", total: 0, entries: [] });
  });

  it("validates values against the tracker and rejects unitless quantities", async () => {
    const api = session(owner);
    expect((await api.post("/v1/trackers", { name: "Water", kind: "quantity" })).status).toBe(400);
    const pushups = await createTracker(api, { name: "Push-ups", kind: "count" });
    expect((await api.post("/v1/observations", entry(pushups, 1, "ten", "p1"))).status).toBe(400);
    expect((await api.post("/v1/observations", entry(pushups, 1, -1, "p2"))).status).toBe(400);
  });

  it("keeps sensitive trackers away from agents, and everything away from strangers", async () => {
    const api = session(owner);
    const mood = await createTracker(api, { name: "Mood", kind: "rating", sensitive: true });
    const steps = await createTracker(api, { name: "Steps", kind: "count" });
    await api.post("/v1/observations", entry(mood, 1, 3, "mood-1"));
    await api.post("/v1/observations", entry(steps, 1, 4000, "steps-1"));

    const agent = session(owner, "agent", new Set(["tracking:read", "tracking:write"]));
    const listed = (await (await agent.get("/v1/trackers")).json()) as {
      trackers: { id: string }[];
    };
    expect(listed.trackers.map((tracker) => tracker.id)).not.toContain(mood);
    expect(listed.trackers.map((tracker) => tracker.id)).toContain(steps);
    expect(await (await agent.get(`/v1/observations?trackerId=${mood}`)).json()).toEqual({
      coverage: "restricted",
      total: null,
      entries: [],
    });
    expect(
      (
        (await (await agent.get(`/v1/observations?trackerId=${steps}`)).json()) as {
          total: number;
        }
      ).total,
    ).toBe(4000);
    expect((await agent.post("/v1/observations", entry(steps, 1, 1, "agent"))).status).toBe(200);
    expect((await agent.post("/v1/observations", entry(mood, 1, 5, "agent-mood"))).status).toBe(
      403,
    );
    expect((await agent.post(`/v1/trackers/${mood}/archive`)).status).toBe(404);
    const secret = { name: "x", kind: "count", sensitive: true };
    expect((await agent.post("/v1/trackers", secret)).status).toBe(403);
    // A timer on a private tracker does not exist for an agent, by tracker or by its own id.
    const privateTimer = await createTracker(api, {
      name: "Private",
      kind: "duration",
      unit: "minutes",
      sensitive: true,
    });
    const timer = { id: crypto.randomUUID(), trackerId: privateTimer, timeZone: "UTC" };
    expect((await agent.post("/v1/tracker-sessions", timer)).status).toBe(404);
    expect((await api.post("/v1/tracker-sessions", timer)).status).toBe(200);
    for (const [step, body] of [
      ["stop", { expectedRevision: 1 }],
      ["discard", undefined],
      ["confirm", { confirmationRevision: 1 }],
    ] as const)
      expect((await agent.post(`/v1/tracker-sessions/${timer.id}/${step}`, body)).status).toBe(404);

    const reader = session(owner, "user", new Set(["tracking:read"]));
    expect((await reader.post("/v1/observations", entry(steps, 1, 1, "read"))).status).toBe(403);

    const stranger = session(other);
    expect(
      ((await (await stranger.get("/v1/trackers")).json()) as { trackers: [] }).trackers,
    ).toEqual([]);
    expect((await stranger.post("/v1/observations", entry(steps, 1, 1, "s"))).status).toBe(403);
    expect(await (await stranger.get(`/v1/observations?trackerId=${steps}`)).json()).toEqual({
      coverage: "restricted",
      total: null,
      entries: [],
    });
    expect((await stranger.post(`/v1/trackers/${steps}/archive`)).status).toBe(404);
  });

  it("undoes into Trash, restores, exports full history and keeps sensitive data from agents", async () => {
    const api = session(other);
    const walk = await createTracker(api, { name: "Walk", kind: "duration", unit: "minutes" });
    const mood = await createTracker(api, { name: "Mood", kind: "rating", sensitive: true });
    await api.post("/v1/observations", entry(mood, 1, 4, "mood-trash"));
    const logged = (await (await api.post("/v1/observations", entry(walk, 1, 18, "w"))).json()) as {
      observation: { id: string };
    };
    await api.post("/v1/observations", entry(walk, 2, 15, "w"));
    const read = async (view = "active") =>
      (await (await api.get(`/v1/observations?trackerId=${walk}&view=${view}`)).json()) as {
        total: number | null;
        entries: { id: string; value: number; revision: number }[];
      };
    const move = (kind: string, expectedRevision: number) =>
      api.post(`/v1/observations/${kind}`, {
        id: logged.observation.id,
        requestId: `${kind}-${expectedRevision}`,
        expectedRevision,
      });

    const trashed = await move("trash", 2);
    expect(await trashed.json()).toMatchObject({ observation: { trashed: true, value: 15 } });
    expect((await move("trash", 2)).status).toBe(200);
    expect(await read()).toMatchObject({ total: 0, entries: [] });
    expect(await read("trash")).toMatchObject({ total: null, entries: [{ value: 15 }] });
    expect((await move("restore", 2)).status).toBe(409);
    // A fresh Trash read supplies the revision a restore needs.
    const [inTrash] = (await read("trash")).entries;
    expect(inTrash?.revision).toBe(3);
    expect((await move("restore", inTrash?.revision ?? 0)).status).toBe(200);
    expect(await read()).toMatchObject({ total: 15, entries: [{ value: 15 }] });

    const exported = (await (await api.get("/v1/observations/export")).json()) as {
      trackers: { id: string }[];
      observations: { trackerId: string; trashed: boolean; history: { value: number }[] }[];
    };
    expect(exported.trackers.map((tracker) => tracker.id)).toEqual([walk, mood]);
    expect(exported.observations.find((entry) => entry.trackerId === walk)).toMatchObject({
      trashed: false,
      history: [{ value: 18 }, { value: 15 }],
    });
    expect(exported.observations.some((entry) => entry.trackerId === mood)).toBe(true);

    const agent = session(other, "agent", new Set(["tracking:read", "tracking:write"]));
    expect(
      (
        await agent.post("/v1/observations/trash", {
          id: logged.observation.id,
          requestId: "a",
          expectedRevision: 1,
        })
      ).status,
    ).toBe(409);
    const agentExport = JSON.stringify(await (await agent.get("/v1/observations/export")).json());
    expect(agentExport).not.toContain(mood);
    expect(agentExport).toContain(walk);
  });

  it("starts, stops and confirms a timed session over HTTP, shared between the person and an agent", async () => {
    const api = session(other);
    const walk = await createTracker(api, {
      name: "Timed walk",
      kind: "duration",
      unit: "minutes",
    });
    const id = crypto.randomUUID();
    const started = await api.post("/v1/tracker-sessions", {
      id,
      trackerId: walk,
      timeZone: "UTC",
    });
    expect(await started.json()).toMatchObject({ session: { id, status: "running", revision: 1 } });
    const agent = session(other, "agent", new Set(["tracking:read", "tracking:write"]));
    const listed = (await (await agent.get("/v1/tracker-sessions")).json()) as {
      sessions: { id: string }[];
    };
    expect(listed.sessions.map((entry) => entry.id)).toEqual([id]);
    expect(
      (await api.post(`/v1/tracker-sessions/${id}/confirm`, { confirmationRevision: 1 })).status,
    ).toBe(409);
    const stopped = await agent.post(`/v1/tracker-sessions/${id}/stop`, { expectedRevision: 1 });
    expect(await stopped.json()).toMatchObject({ session: { status: "stopped", revision: 2 } });
    const confirmed = await agent.post(`/v1/tracker-sessions/${id}/confirm`, {
      confirmationRevision: 1,
      correctedMinutes: 12,
    });
    expect(await confirmed.json()).toMatchObject({
      session: { outcome: "confirmed", confirmationRevision: 1 },
      observation: { trackerId: walk, value: 12, revision: 1 },
    });
    expect(
      (await api.post(`/v1/tracker-sessions/${crypto.randomUUID()}/stop`, { expectedRevision: 1 }))
        .status,
    ).toBe(404);
  });
});
