import { describe, expect, it } from "vitest";
import {
  invalidTaskDestinationRecovery,
  parseTaskDestination,
  staleTaskDestinationRecovery,
  type TaskDestination,
  taskDestinationHref,
  taskDestinationReturnHref,
  taskDestinationReturnTarget,
  taskEditorRoute,
} from "./index.js";

const id = "10000000-0000-4000-8000-000000000001";
const list = "20000000-0000-4000-8000-000000000002";
const project = "30000000-0000-4000-8000-000000000003";
const origin = "https://nohmi.example";

const editorPath = (route: ReturnType<typeof taskEditorRoute>) =>
  `${route.pathname}?${new URLSearchParams(route.params)}`;

describe("canonical destinations", () => {
  it.each<TaskDestination>([
    { kind: "task", id, origin: { view: "tasks" } },
    { kind: "task", id, origin: { view: "today" } },
    { kind: "task", id, origin: { view: "list", listId: list } },
    { kind: "task", id, origin: { view: "project", projectId: project, listId: list } },
    { kind: "task", id, origin: { view: "project", projectId: project } },
    { kind: "reminder", id, origin: { view: "today" } },
    { kind: "reminder", id, origin: { view: "tasks" } },
  ])("round-trips %o through the browser path and the native editor", (destination) => {
    const href = taskDestinationHref(destination);
    expect(href.startsWith("/tasks?")).toBe(true);
    expect(parseTaskDestination(href)).toEqual({
      status: "valid",
      destination,
      shape: "canonical",
    });
    expect(parseTaskDestination(editorPath(taskEditorRoute(destination)))).toEqual({
      status: "valid",
      destination,
      shape: "native-editor",
    });
  });

  it("keeps task and reminder identity distinct", () => {
    expect(taskDestinationHref({ kind: "task", id, origin: { view: "today" } })).toBe(
      `/tasks?from=today&task=${id}`,
    );
    expect(taskDestinationHref({ kind: "reminder", id, origin: { view: "today" } })).toBe(
      `/tasks?from=today&reminder=${id}`,
    );
    expect(
      taskEditorRoute({ kind: "reminder", id, origin: { view: "today" } }, { readOnly: true }),
    ).toEqual({
      pathname: "/task-editor",
      params: { id, kind: "reminder", from: "today", readOnly: "1" },
    });
  });

  it("ignores presentation keys and accepts an absolute same-origin URL", () => {
    expect(
      parseTaskDestination(`${origin}/tasks/?view=completed&sort=due&list=${list}&task=${id}#x`, {
        origin,
      }),
    ).toEqual({
      status: "valid",
      destination: { kind: "task", id, origin: { view: "list", listId: list } },
      shape: "canonical",
    });
    expect(parseTaskDestination(new URL(`${origin}/tasks?task=${id}`), { origin }).status).toBe(
      "valid",
    );
  });

  it("never gives a reminder a list or project origin", () => {
    const parsed = parseTaskDestination(`/tasks?list=${list}&reminder=${id}`);
    expect(parsed).toMatchObject({ destination: { origin: { view: "tasks" } } });
    const reminder: TaskDestination = {
      kind: "reminder",
      id,
      origin: { view: "list", listId: list },
    };
    expect(taskDestinationHref(reminder)).toBe(`/tasks?reminder=${id}`);
    expect(taskEditorRoute(reminder).params).toEqual({ id, kind: "reminder" });
    expect(taskDestinationReturnHref(reminder)).toBe("/tasks");
  });
});

describe("legacy destinations", () => {
  it("normalizes the reminders workspace link to the canonical path", () => {
    const parsed = parseTaskDestination(`/reminders?view=completed&reminder=${id}`);
    expect(parsed).toEqual({
      status: "valid",
      destination: { kind: "reminder", id, origin: { view: "tasks" } },
      shape: "legacy-reminders",
    });
    if (parsed.status !== "valid") throw new Error("expected a destination");
    expect(taskDestinationHref(parsed.destination)).toBe(`/tasks?reminder=${id}`);
  });

  it("defaults a native editor link without a kind to a task", () => {
    expect(parseTaskDestination(`/task-editor?id=${id}`)).toMatchObject({
      destination: { kind: "task", id, origin: { view: "tasks" } },
    });
  });
});

describe("invalid input", () => {
  it.each([
    ["another origin", `https://evil.example/tasks?task=${id}`, "foreign-origin"],
    ["a protocol-relative URL", `//evil.example/tasks?task=${id}`, "foreign-origin"],
    ["a backslash host", `/\\evil.example/tasks?task=${id}`, "foreign-origin"],
    ["a control character", `/tasks?task=${id}\n`, "foreign-origin"],
    ["credentials", `https://user:pw@nohmi.example/tasks?task=${id}`, "foreign-origin"],
    ["an unrelated path", `/mail?thread=${id}`, "unsupported-path"],
    ["a sub path", `/tasks/archive?task=${id}`, "unsupported-path"],
    ["no record", "/tasks?view=all", "missing-record"],
    ["an empty record", "/tasks?task=", "missing-record"],
    ["a repeated record", `/tasks?task=${id}&task=${id}`, "ambiguous-record"],
    ["a task and a reminder", `/tasks?task=${id}&reminder=${id}`, "ambiguous-record"],
    ["a task on the reminders path", `/reminders?task=${id}`, "ambiguous-record"],
    ["an unknown editor kind", `/task-editor?id=${id}&kind=event`, "ambiguous-record"],
    ["a repeated editor kind", `/task-editor?id=${id}&kind=task&kind=reminder`, "ambiguous-record"],
    ["a traversal id", "/tasks?task=..%2Fsettings", "malformed-id"],
    ["a non-uuid id", "/tasks?task=abc", "malformed-id"],
    ["a malformed list", `/tasks?list=bad&task=${id}`, "malformed-id"],
    ["an unknown origin", `/tasks?from=calendar&task=${id}`, "malformed-origin"],
    ["a repeated origin", `/tasks?from=today&from=today&task=${id}`, "malformed-origin"],
    ["today with a container", `/tasks?from=today&list=${list}&task=${id}`, "malformed-origin"],
  ])("rejects %s", (_name, input, reason) => {
    expect(parseTaskDestination(input, { origin })).toEqual({ status: "invalid", reason });
  });

  it("rejects an absolute URL when no app origin is given", () => {
    expect(parseTaskDestination(`${origin}/tasks?task=${id}`).status).toBe("invalid");
  });

  it("has a defined recovery", () => {
    expect(invalidTaskDestinationRecovery).toEqual({
      href: "/tasks",
      notice: "This link can’t be opened in nohmi.",
    });
  });
});

describe("stale records", () => {
  const today: TaskDestination = { kind: "task", id, origin: { view: "today" } };
  it.each([403, 404, 410])("recovers a %s to the originating view", (status) => {
    expect(staleTaskDestinationRecovery(today, status)).toEqual({
      href: "/today",
      notice: "This task is no longer available.",
    });
  });
  it("returns to the originating container", () => {
    expect(
      staleTaskDestinationRecovery(
        { kind: "task", id, origin: { view: "project", projectId: project, listId: list } },
        404,
      ),
    ).toEqual({
      href: `/tasks?list=${list}&project=${project}`,
      notice: "This task is no longer available.",
    });
    expect(
      staleTaskDestinationRecovery({ kind: "reminder", id, origin: { view: "tasks" } }, 404),
    ).toEqual({ href: "/tasks", notice: "This reminder is no longer available." });
    expect(
      taskDestinationReturnHref({ kind: "task", id, origin: { view: "list", listId: list } }),
    ).toBe(`/tasks?list=${list}`);
  });
  it.each([undefined, 0, 409, 500, 503])("keeps the retry state for %s", (status) => {
    expect(staleTaskDestinationRecovery(today, status)).toBeNull();
  });
});

describe("sign-in return", () => {
  it("keeps a task destination on the same origin in canonical form", () => {
    expect(taskDestinationReturnTarget(`/reminders?reminder=${id}`)).toBe(`/tasks?reminder=${id}`);
    expect(taskDestinationReturnTarget(`/task-editor?id=${id}&kind=task&from=today`)).toBe(
      `/tasks?from=today&task=${id}`,
    );
    const back = taskDestinationReturnTarget(`/tasks?from=today&task=${id}`) as string;
    expect(new URL(back, origin).origin).toBe(origin);
  });
  it.each([
    null,
    undefined,
    "",
    `https://evil.example/tasks?task=${id}`,
    `//evil.example/tasks?task=${id}`,
    `/\\evil.example/tasks?task=${id}`,
    "tasks?task=x",
    "/tasks?task=abc",
    "/settings",
  ])("drops %s", (next) => {
    expect(taskDestinationReturnTarget(next)).toBeNull();
  });
});
