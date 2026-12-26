import { describe, expect, it } from "vitest";
import type { TaskList, TaskProject } from "./task-organization.js";
import {
  canonicalWorkspaceParams,
  containerSort,
  selectTaskContainers,
  taskDirectoryRecordPath,
  workspacePath,
  workspaceQuery,
} from "./task-workspace-url.js";

const at = (day: number) => `2026-11-${String(day).padStart(2, "0")}T12:00:00.000Z`;
const list = (id: string, more: Partial<TaskList> = {}) =>
  ({
    availability: "active",
    createdAt: at(1),
    deletedAt: null,
    description: null,
    id,
    kind: "standard",
    name: id,
    updatedAt: at(1),
    ...more,
  }) as TaskList;
const project = (id: string, more: Partial<TaskProject> = {}) =>
  ({
    availability: "active",
    createdAt: at(1),
    deletedAt: null,
    id,
    lifecycle: "open",
    listId: "Home",
    name: id,
    notes: null,
    targetDate: null,
    updatedAt: at(1),
    why: null,
    ...more,
  }) as TaskProject;
const params = (query = "") => new URLSearchParams(query);

describe("task workspace addresses", () => {
  it.each([
    ["view=scheduled", "view=all&reserved=scheduled&sort=reserved"],
    ["view=scheduled&sort=title", "view=all&sort=title&reserved=scheduled"],
    ["view=completed", "view=history&status=completed"],
    ["view=cancelled", "view=history&status=cancelled"],
    ["lifecycle=open", "status=open"],
    ["view=today", "view=today"],
  ])("rewrites %s as %s", (from, to) => {
    expect(canonicalWorkspaceParams(params(from)).toString()).toBe(to);
  });

  it("opens reminders in every view unless the address names one", () => {
    expect(canonicalWorkspaceParams(params(), true).toString()).toBe("view=all&kind=reminder");
    expect(canonicalWorkspaceParams(params("view=today"), true).toString()).toBe(
      "view=today&kind=reminder",
    );
  });

  it("opens the inbox when nothing is named, and only tasks inside a list or project", () => {
    expect(workspaceQuery(params(), "inbox")).toEqual({
      view: "all",
      listId: "inbox",
      kind: "task",
    });
    expect(workspaceQuery(params("view=today&q=%20rent%20&priority=high"), "inbox")).toEqual({
      view: "today",
      priority: "high",
      query: "rent",
    });
    expect(workspaceQuery(params("project=p1&kind=reminder"), "inbox")).toEqual({
      view: "all",
      projectId: "p1",
      kind: "task",
    });
    expect(workspacePath(params())).toBe("/tasks");
  });

  it("links a record to where it is kept", () => {
    const home = list("Home");
    expect(taskDirectoryRecordPath(list("Inbox", { kind: "inbox" }))).toBe("/tasks");
    expect(taskDirectoryRecordPath(home)).toBe("/tasks?list=Home");
    expect(taskDirectoryRecordPath(project("Porch"), home)).toBe("/tasks?list=Home&project=Porch");
    expect(taskDirectoryRecordPath(project("Porch", { lifecycle: "completed" }), home)).toBe(
      "/tasks?view=history&project=Porch&status=completed",
    );
    expect(taskDirectoryRecordPath(list("Old", { availability: "archived" }))).toBe(
      "/tasks?archive=list&list=Old",
    );
    expect(
      taskDirectoryRecordPath(project("Porch"), list("Home", { availability: "archived" })),
    ).toBe("/tasks?archive=project&project=Porch");
  });
});

describe("lists and projects on their own page", () => {
  const home = list("Home", { description: "Rooms and repairs", updatedAt: at(2) });
  const old = list("Old", { availability: "archived", updatedAt: at(9) });
  const gone = list("Gone", { deletedAt: at(3) });
  const lists = [home, old, gone];
  const porch = project("Porch", { targetDate: "2026-12-20", why: "Guests", updatedAt: at(3) });
  const attic = project("Attic", { createdAt: at(5), targetDate: "2026-12-01", updatedAt: at(4) });
  const roof = project("Roof 10", { lifecycle: "completed", updatedAt: at(5) });
  const shed = project("Roof 9", { lifecycle: "cancelled", updatedAt: at(6) });
  const inOld = project("Cellar", { listId: "Old", updatedAt: at(7) });
  const inGone = project("Lost", { listId: "Gone" });
  const projects = [porch, attic, roof, shed, inOld, inGone, project("Bin", { deletedAt: at(1) })];
  const names = (kind: "lists" | "projects" | "archive", query = "") =>
    selectTaskContainers(kind, lists, projects, params(query)).map(({ name }) => name);

  it("shows what is active first, newest change first", () => {
    expect(names("lists")).toEqual(["Home"]);
    expect(names("projects")).toEqual(["Attic", "Porch"]);
  });

  it("keeps finished and archived records in the archive, including those in an archived list", () => {
    expect(names("archive")).toEqual(["Old", "Cellar", "Roof 9", "Roof 10"]);
    expect(names("archive", "containerStatus=archived")).toEqual(["Old", "Cellar"]);
    expect(names("projects", "containerStatus=completed")).toEqual(["Roof 10"]);
    expect(names("archive", "containerStatus=cancelled")).toEqual(["Roof 9"]);
  });

  it("searches names, reasons, notes and the list a project is in", () => {
    expect(names("projects", "q=guests")).toEqual(["Porch"]);
    expect(names("projects", "q=home")).toEqual(["Attic", "Porch"]);
    expect(names("lists", "q=REPAIRS")).toEqual(["Home"]);
    expect(names("lists", "q=nothing")).toEqual([]);
  });

  it("sorts by name, creation and target date, with undated projects last", () => {
    const all = "containerStatus=all&containerSort";
    expect(names("projects", `${all}=name`)).toEqual([
      "Attic",
      "Cellar",
      "Porch",
      "Roof 9",
      "Roof 10",
    ]);
    expect(names("projects", `${all}=newest`)[0]).toBe("Attic");
    expect(names("projects", `${all}=target`).slice(0, 2)).toEqual(["Attic", "Porch"]);
    // Lists have no target date, so that order falls back to the latest change.
    expect(containerSort("lists", params("containerSort=target"))).toBe("updated");
    expect(names("archive", "containerSort=target").at(-1)).toBe("Roof 9");
  });
});
