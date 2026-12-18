import {
  checkTaskDependencyLink,
  type DependencySnapshot,
  type DependencyTask,
  evaluateTaskDependencies,
  fixtureTaskReadiness,
} from "./task-dependencies.js";

function task(overrides: Partial<DependencyTask> = {}): DependencyTask {
  return {
    ownerId: "owner",
    projectId: "trip",
    access: "edit",
    state: "open",
    prerequisites: [],
    changeRevision: 1,
    ...overrides,
  };
}

function project(rows: Record<string, DependencyTask>): DependencySnapshot {
  return {
    viewerId: "member",
    ownerId: "owner",
    projectId: "trip",
    tasks: new Map(Object.entries(rows)),
  };
}

it("rejects self-links, transitive cycles and unauthorized endpoints without mutating the graph", () => {
  const graph = project({
    pack: task({ prerequisites: ["buy"] }),
    buy: task({ prerequisites: ["choose"] }),
    choose: task(),
    other: task({ projectId: "other" }),
    private: task({ projectId: null }),
    foreign: task({ ownerId: "other" }),
    restricted: task({ access: "read" }),
    hidden: task({ access: "none" }),
  });
  expect(checkTaskDependencyLink(graph, "choose", "choose")).toBe("cycle");
  expect(checkTaskDependencyLink(graph, "choose", "pack")).toBe("cycle");
  for (const id of ["missing", "other", "private", "foreign", "restricted", "hidden"]) {
    expect(checkTaskDependencyLink(graph, "pack", id)).toBe("unavailable");
    expect(checkTaskDependencyLink(graph, id, "pack")).toBe("unavailable");
  }
  expect(checkTaskDependencyLink(graph, "pack", "choose")).toBe("allowed");
  expect(graph.tasks.get("pack")?.prerequisites).toEqual(["buy"]);
});

it("returns the same actionable step across shuffled rows, duplicate edges and shared paths", () => {
  const rows = {
    zip: task({ prerequisites: ["y", "x", "x"] }),
    y: task({ prerequisites: ["b"] }),
    x: task({ prerequisites: ["a", "b"] }),
    a: task(),
    b: task(),
    unrelated: task({ changeRevision: 99 }),
  };
  const expected = { state: "blocked", revision: 1, firstActionableTaskId: "a" };
  expect(evaluateTaskDependencies(project(rows), "zip")).toEqual(expected);
  expect(
    evaluateTaskDependencies(
      project({
        ...Object.fromEntries(Object.entries(rows).reverse()),
        zip: task({ prerequisites: ["x", "y"] }),
      }),
      "zip",
    ),
  ).toEqual(expected);
});

it("fails closed for corrupt cycles and missing or private prerequisites without returning identifiers or titles", async () => {
  const root = task({ prerequisites: ["secret-id"] });
  const unavailable = { state: "unknown", reason: "unavailable" };
  expect(evaluateTaskDependencies(project({ root }), "root")).toEqual(unavailable);
  for (const invalid of [
    { ...task({ access: "none" }), title: "Secret appointment" },
    task({ access: "read" }),
    task({ projectId: "different" }),
    task({ state: "deleted" }),
    task({ state: "cancelled" }),
    task({ prerequisites: null }),
    task({ changeRevision: 0 }),
  ]) {
    const graph = project({ root, "secret-id": invalid });
    expect(evaluateTaskDependencies(graph, "root")).toEqual(unavailable);
    expect((await fixtureTaskReadiness(graph)(null, "member", ["root"], "read")).size).toBe(0);
  }
  const cycle = project({ root, "secret-id": task({ prerequisites: ["root"] }) });
  expect(evaluateTaskDependencies(cycle, "root")).toEqual({ state: "unknown", reason: "cycle" });
});

it("unlocks once in either completion order and invalidates a ready preview on reopening", async () => {
  for (const order of [
    ["a", "b"],
    ["b", "a"],
  ]) {
    const rows: Record<string, DependencyTask> = {
      pack: task({ prerequisites: ["a", "b"] }),
      a: task(),
      b: task(),
    };
    const read = async () =>
      fixtureTaskReadiness(project(rows))(null, "member", ["pack", "pack"], "read");
    let revision = 1;
    for (const id of order) {
      expect((await read()).get("pack")).toEqual({ state: "blocked", revision });
      rows[id] = task({ state: "completed", changeRevision: ++revision });
    }
    const ready = await read();
    expect([...ready]).toEqual([["pack", { state: "ready", revision: 3 }]]);
    expect(await read()).toEqual(ready);
    expect(rows.pack?.state).toBe("open");
    rows.a = task({ changeRevision: 4 });
    expect((await read()).get("pack")).toEqual({ state: "blocked", revision: 4 });
    rows.a = task({ state: "completed", changeRevision: 5 });
    expect((await read()).get("pack")).toEqual({ state: "ready", revision: 5 });
    rows.a = task({ access: "none", changeRevision: 6 });
    expect((await read()).size).toBe(0);
  }
});

it("tracks a reopened transitive prerequisite, removal and the empty set without authorizing reservations", async () => {
  const rows = {
    pack: task({ prerequisites: ["buy"] }),
    buy: task({ state: "completed", prerequisites: ["choose"], changeRevision: 2 }),
    choose: task({ changeRevision: 3 }),
  };
  expect(evaluateTaskDependencies(project(rows), "pack")).toEqual({
    state: "blocked",
    revision: 3,
    firstActionableTaskId: "choose",
  });
  rows.pack = task({ prerequisites: [], changeRevision: 4 });
  const check = fixtureTaskReadiness(project(rows));
  expect([...(await check(null, "member", ["pack"], "read"))]).toEqual([
    ["pack", { state: "ready", revision: 4 }],
  ]);
  expect((await check(null, "other", ["pack"], "read")).size).toBe(0);
  expect((await check(null, "member", ["pack"], "reserve")).size).toBe(0);
});
