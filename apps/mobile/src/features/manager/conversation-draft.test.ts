import type { WeeklyReview } from "@personal-os/domain";
import { expect, it } from "vitest";
import { createManagerDraft, weeklyProposals, weeklyReply } from "./conversation-draft";

const review: WeeklyReview = {
  periodStart: "2026-11-15",
  periodEnd: "2026-11-22",
  saved: true,
  timezone: "UTC",
  observedAt: "2026-11-22T12:00:00Z",
  tasks: { due: 4, completedByEnd: 2, completedDuringWeek: 3 },
  reminders: null,
  goals: null,
  financeGoals: null,
};
it("anchors a carry-forward to the displayed saved week and the named kind", () => {
  const shown = weeklyProposals(review);
  expect(shown).toEqual([{ kind: "tasks", periodStart: review.periodStart, unfinished: 2 }]);
  expect(weeklyReply("Yeah, move it", shown, shown)).toBeNull();
  expect(weeklyReply("Yes, carry forward tasks.", shown, shown)).toEqual(shown[0]);
  for (const text of [
    "yes",
    "carry forward",
    "carry forward both",
    "carry forward tasks and reminders",
  ])
    expect(weeklyReply(text, shown, shown)).toBe("ambiguous");
  expect(weeklyReply("Carry forward reminders", shown, shown)).toBe("stale");
  expect(weeklyReply("Carry forward tasks", [], shown)).toBe("stale");
  expect(
    weeklyReply(
      "Carry forward tasks",
      shown,
      weeklyProposals({ ...review, periodStart: "2026-11-22" }),
    ),
  ).toBe("stale");
  expect(weeklyProposals({ ...review, saved: false })).toEqual([]);
});
it("shares draft, original anchor and confirmed retry across remounts only for the active session owner", () => {
  const drafts = createManagerDraft();
  const a = drafts.forOwner("a");
  const shown = weeklyProposals(review);
  a.change("carry forward tasks", null, shown);
  const remount = drafts.forOwner("a");
  remount.change("Carry forward tasks", null, []);
  expect(remount.read().weekly).toEqual(shown);
  const attempt = remount.begin(() => "once");
  if (!attempt) throw Error("Expected a pending chat submission");
  expect(a.begin(() => "duplicate")).toBeNull();
  attempt.applied = true;
  remount.finish(attempt, false);
  expect(a.begin(() => "retry")).toEqual({
    id: "once",
    text: "Carry forward tasks",
    applied: true,
  });
  const b = drafts.forOwner("b");
  expect(b.read().text).toBe("");
  b.change("private", null, []);
  a.finish(attempt, true);
  expect(b.read().text).toBe("private");
  expect(a.read().text).toBe("");
  drafts.clear();
  const fresh = drafts.forOwner("b");
  b.change("previous session", null, []);
  expect(fresh.read().text).toBe("");
});

it("notifies both windows about edits and delivery and unsubscribes the closed window", () => {
  const store = createManagerDraft();
  const pane = store.forOwner("demo");
  const messages = store.forOwner("demo");
  const events: string[] = [];
  const unsubscribe = messages.subscribe(() => events.push(messages.read().text));
  pane.change("Send the brief", null, []);
  const attempt = messages.begin(() => "delivery");
  if (!attempt) throw Error("Missing draft");
  expect(pane.busy()).toBe(true);
  pane.change("overwrite", null, []);
  messages.finish(attempt, true);
  expect(events).toEqual(["Send the brief", "Send the brief", ""]);
  unsubscribe();
  pane.change("  ", null, []);
  expect(events).toHaveLength(3);
  expect(messages.begin(() => "empty")).toBeNull();
});

it("detaches and retargets an existing reply without losing its text", () => {
  const draft = createManagerDraft().forOwner("demo");
  const original = { id: "one", key: "mail:one:1", label: "Turn on the rule?" };
  const next = { id: "two", key: "calendar:two:1", label: "Move the event?" };
  draft.change("yes", original, []);
  draft.change("yes please", next, []);
  expect(draft.read().decision).toEqual(original);
  draft.link(null);
  expect(draft.read()).toMatchObject({ text: "yes please", decision: null, detached: true });
  draft.link(next);
  expect(draft.read()).toMatchObject({ text: "yes please", decision: next, detached: false });
});

it("keeps the original decision attached until a failed delivery is retried or edited", () => {
  const drafts = createManagerDraft();
  const draft = drafts.forOwner("owner");
  const anchor = { id: "schedule", key: "tasks:schedule:1", label: "Move it?" };
  draft.change("move", anchor, []);
  const attempt = draft.begin(() => "delivery");
  if (!attempt) throw Error("Expected delivery");
  draft.link(null);
  expect(draft.read().decision).toEqual(anchor);
  draft.finish(attempt, false);
  draft.link(null);
  expect(draft.read().decision).toEqual(anchor);
  draft.change("let me think", anchor, []);
  draft.link(null);
  expect(draft.read().detached).toBe(true);
  const other = drafts.forOwner("other");
  draft.link(anchor);
  expect(other.read().decision).toBeNull();
});
