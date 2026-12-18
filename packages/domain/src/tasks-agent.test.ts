import { describe, expect, it } from "vitest";
import {
  answerTasksAgentItemSchema,
  askAboutStaleTaskSchema,
  closeOutTaskSchema,
  planWeekTasksSchema,
  suggestTaskFromMailSchema,
} from "./index.js";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const host = { scheduleId: id(1), expectedVersion: 1 };

describe("Tasks agent contracts", () => {
  it("offers a to-do from one Mail message with only the deadline the message gives", () => {
    const input = {
      host,
      mailMessageId: id(2),
      task: { title: "Renew passport" },
      evidence: { summary: "The State Dept asked you to renew by January." },
    };
    expect(suggestTaskFromMailSchema.parse(input).task).toEqual({
      title: "Renew passport",
      notes: null,
      dueAt: null,
      timezone: null,
    });
    // A Mail card never carries a schedule, list or anything beyond the to-do itself.
    expect(
      suggestTaskFromMailSchema.safeParse({
        ...input,
        task: { ...input.task, scheduledAt: "2026-12-20T15:00:00Z" },
      }).success,
    ).toBe(false);
    expect(suggestTaskFromMailSchema.safeParse({ ...input, task: { title: " " } }).success).toBe(
      false,
    );
  });

  it("closes out only on evidence from Mail, an ended event or a completed reminder", () => {
    const input = {
      host,
      taskId: id(3),
      expectedRevision: 2,
      evidence: { kind: "mail_message", id: id(4), summary: "Renewal received." },
    };
    expect(closeOutTaskSchema.parse(input).evidence.kind).toBe("mail_message");
    for (const kind of ["calendar_event", "reminder"])
      expect(
        closeOutTaskSchema.safeParse({ ...input, evidence: { ...input.evidence, kind } }).success,
      ).toBe(true);
    expect(
      closeOutTaskSchema.safeParse({ ...input, evidence: { ...input.evidence, kind: "guess" } })
        .success,
    ).toBe(false);
    const { expectedRevision: _omit, ...withoutRevision } = input;
    expect(closeOutTaskSchema.safeParse(withoutRevision).success).toBe(false);
  });

  it("asks about a stale task as drop or reschedule to a given date", () => {
    const base = { host, taskId: id(3), expectedRevision: 1, reason: "No change since October." };
    expect(
      askAboutStaleTaskSchema.parse({ ...base, proposal: { action: "drop" } }).proposal,
    ).toEqual({ action: "drop" });
    expect(
      askAboutStaleTaskSchema.safeParse({
        ...base,
        proposal: { action: "reschedule", dueAt: "2026-12-20T17:00:00Z" },
      }).success,
    ).toBe(true);
    expect(
      askAboutStaleTaskSchema.safeParse({ ...base, proposal: { action: "reschedule" } }).success,
    ).toBe(false);
    expect(
      askAboutStaleTaskSchema.safeParse({ ...base, proposal: { action: "delete" } }).success,
    ).toBe(false);
  });

  it("picks each task once for the week, at most fifteen", () => {
    const pick = (n: number) => ({ taskId: id(n), reason: "Due Friday" });
    expect(
      planWeekTasksSchema.safeParse({ host, weekOf: "2026-12-21", picks: [pick(1), pick(2)] })
        .success,
    ).toBe(true);
    expect(
      planWeekTasksSchema.safeParse({ host, weekOf: "2026-12-21", picks: [pick(1), pick(1)] })
        .success,
    ).toBe(false);
    expect(
      planWeekTasksSchema.safeParse({
        host,
        weekOf: "2026-12-21",
        picks: Array.from({ length: 16 }, (_, n) => ({
          taskId: `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`,
          reason: "x",
        })),
      }).success,
    ).toBe(false);
  });

  it("answers yes or no against the revision the person saw", () => {
    expect(answerTasksAgentItemSchema.parse({ answer: "yes", expectedRevision: 1 })).toEqual({
      answer: "yes",
      expectedRevision: 1,
    });
    expect(
      answerTasksAgentItemSchema.safeParse({ answer: "maybe", expectedRevision: 1 }).success,
    ).toBe(false);
  });
});
