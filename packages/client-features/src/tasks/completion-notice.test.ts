import type { Task } from "@personal-os/domain";
import { describe, expect, it } from "vitest";
import { taskCompletionLoadingTitle, taskCompletionNotice } from "./index.js";

const id = "00000000-0000-4000-8000-000000000001";
const listId = "00000000-0000-4000-8000-0000000000aa";
const task = (lifecycle: Task["lifecycle"]) => ({ id, revision: 4, lifecycle }) as Task;
const rejection = (error: unknown) => ({ title: "Not allowed", description: String(error) });
const base = { taskId: id, origin: { view: "tasks" as const }, rejection };

describe("taskCompletionNotice", () => {
  it("offers Undo only on an acknowledged completion and only when asked", () => {
    const done = {
      kind: "completed",
      confirmation: "acknowledged",
      task: task("completed"),
    } as const;
    expect(taskCompletionNotice(done, { ...base, offerUndo: true })).toEqual({
      tone: "success",
      title: "Task completed",
      action: { kind: "undo", label: "Undo" },
      persistent: false,
    });
    expect(taskCompletionNotice(done, { ...base, sentence: true })).toEqual({
      tone: "success",
      title: "Task completed.",
      persistent: false,
    });
    expect(
      taskCompletionNotice({ ...done, confirmation: "reconciled" }, { ...base, offerUndo: true }),
    ).toEqual({
      tone: "success",
      title: "Task completed",
      description: "Confirmed after reconnecting.",
      persistent: false,
    });
  });

  it("names a conflict by the record's current lifecycle", () => {
    expect(taskCompletionNotice({ kind: "conflict", task: task("open") }, base)).toMatchObject({
      tone: "error",
      title: "This task changed elsewhere",
      description: "It was edited somewhere else. Review the current version before completing it.",
      persistent: true,
    });
    expect(taskCompletionNotice({ kind: "conflict", task: task("cancelled") }, base)).toMatchObject(
      { description: "It is already cancelled." },
    );
  });

  it("maps retry, check-again, missing, rejection and abandonment", () => {
    expect(
      taskCompletionNotice({ kind: "not_applied", error: null, task: task("open") }, base),
    ).toMatchObject({
      title: "Couldn’t complete this task",
      action: { kind: "retry", label: "Retry" },
    });
    expect(taskCompletionNotice({ kind: "unknown", error: null }, base)).toMatchObject({
      title: "Couldn’t confirm this completion",
      action: { kind: "check-again", label: "Check again" },
    });
    expect(
      taskCompletionNotice(
        { kind: "missing", error: null },
        { ...base, sentence: true, origin: { view: "list", listId } },
      ),
    ).toEqual({ tone: "error", title: "This task is no longer available.", persistent: true });
    expect(taskCompletionNotice({ kind: "rejected", error: "403" }, base)).toEqual({
      tone: "error",
      title: "Not allowed",
      description: "403",
      persistent: true,
    });
    expect(taskCompletionNotice({ kind: "abandoned" }, base)).toEqual({ tone: "dismiss" });
  });

  it("says whether it is completing or rereading", () => {
    expect(taskCompletionLoadingTitle(false)).toBe("Completing task…");
    expect(taskCompletionLoadingTitle(true)).toBe("Checking this task…");
  });
});
