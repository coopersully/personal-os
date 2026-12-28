import { describe, expect, it } from "vitest";
import type { FinanceGlance } from "./finance/glance.js";
import {
  type RitualOccurrence,
  type RitualStep,
  ritualIsAnswered,
  ritualIsFullyAnswered,
  ritualStepAnswered,
  ritualStepSchema,
  unfinishedOptionalRitualSteps,
} from "./ritual.js";
import { ritualSourceLabels, ritualSourceReads, ritualSourceView } from "./ritual-sources.js";
import type { TodayGlance } from "./today-glance.js";

const today = {
  version: 1,
  verdict: { kind: "needs_you", count: 2, lastCheckedAt: null, uncheckedWorkspace: null },
  needsYou: [
    {
      id: "n1",
      workspace: "mail",
      kind: "mail_thread",
      recordId: "00000000-0000-4000-8000-000000000001",
      title: "Reply to Dana",
      context: "Waiting 2 days",
      urgency: "due_today",
      at: null,
      path: "/mail/1",
      action: "open",
      reason: null,
    },
  ],
  checklist: [
    {
      id: "c1",
      recordId: "00000000-0000-4000-8000-000000000002",
      kind: "task",
      title: "Pay rent",
      done: false,
      path: "/tasks/2",
    },
    {
      id: "c2",
      recordId: "00000000-0000-4000-8000-000000000003",
      kind: "task",
      title: "Done already",
      done: true,
      path: "/tasks/3",
    },
  ],
  nextEvent: {
    recordId: "00000000-0000-4000-8000-000000000004",
    title: "Standup",
    startsAt: "2026-12-11T15:30:00Z",
    endsAt: "2026-12-11T16:00:00Z",
    location: null,
    leaveBy: null,
    path: "/calendar/4",
  },
  money: { text: "$420 left to spend this month", path: "/finances" },
  handledCount: 0,
  sources: [],
  agentConnected: false,
  timeZone: "America/New_York",
  generatedAt: "2026-12-11T12:00:00Z",
} as unknown as TodayGlance;

const finance = {
  state: "okay",
  headline: "You’re okay",
  reason: null,
  reasonCode: null,
  currencyCode: "USD",
  leftToSpend: { amountCents: 42000, untilDate: "2026-12-15" },
  categories: [],
  nextBill: {
    currencyCode: "USD",
    name: "Rent",
    amountCents: 150000,
    dueDate: "2026-12-14",
    coveredBeforePayday: true,
  },
  openQuestions: 3,
  goal: null,
  computedAt: "2026-12-11T12:00:00Z",
} as unknown as FinanceGlance;

describe("ritual step types", () => {
  const base = { id: "s", label: "Step", kind: "checkbox" as const };
  it("keeps Ask the default and gives Show and Decide only their own sources", () => {
    expect(ritualStepSchema.safeParse(base).success).toBe(true);
    expect(
      ritualStepSchema.safeParse({ ...base, type: "ask", source: "today.glance" }).success,
    ).toBe(false);
    expect(
      ritualStepSchema.safeParse({ ...base, type: "show", source: "today.glance" }).success,
    ).toBe(true);
    expect(ritualStepSchema.safeParse({ ...base, type: "show" }).success).toBe(false);
    expect(
      ritualStepSchema.safeParse({ ...base, type: "show", source: "today.needs_you" }).success,
    ).toBe(false);
    expect(
      ritualStepSchema.safeParse({ ...base, type: "decide", source: "finances.open_questions" })
        .success,
    ).toBe(true);
    expect(
      ritualStepSchema.safeParse({
        ...base,
        kind: "short_text",
        type: "decide",
        source: "today.needs_you",
      }).success,
    ).toBe(false);
  });

  it("counts a Show step as answered and a Decide step once Done is recorded", () => {
    const show: RitualStep = { ...base, id: "show", type: "show", source: "today.glance" };
    const decide: RitualStep = { ...base, id: "decide", type: "decide", source: "today.needs_you" };
    const ask: RitualStep = { ...base, id: "ask", optional: true };
    expect(ritualStepAnswered(show, undefined)).toBe(true);
    expect(ritualStepAnswered(decide, undefined)).toBe(false);
    expect(ritualStepAnswered(decide, { submitted: true, value: true })).toBe(true);
    const occurrence = {
      definition: { steps: [show, decide, ask] },
      responses: [],
    } as unknown as RitualOccurrence;
    expect(ritualIsAnswered(occurrence)).toBe(false);
    occurrence.responses = [
      { stepId: "decide", submitted: true, value: true } as RitualOccurrence["responses"][number],
    ];
    expect(ritualIsAnswered(occurrence)).toBe(true);
    expect(ritualIsFullyAnswered(occurrence)).toBe(false);
    expect(unfinishedOptionalRitualSteps(occurrence).map((s) => s.id)).toEqual(["ask"]);
  });
});

describe("ritual sources", () => {
  it("waits for the answer each source reads", () => {
    expect(ritualSourceReads("finances.left_to_spend")).toBe("finance");
    expect(ritualSourceReads("today.needs_you")).toBe("today");
    expect(ritualSourceView("today.glance", { finance })).toBeNull();
    expect(ritualSourceView("finances.open_questions", { today })).toBeNull();
    expect(Object.keys(ritualSourceLabels)).toHaveLength(4);
  });

  it("shows today at a glance from the Today glance", () => {
    const view = ritualSourceView("today.glance", { today });
    expect(view?.items.map((i) => [i.title, i.detail, i.path])).toEqual([
      ["2 things need you", null, "/today"],
      ["Standup", "At 10:30 AM", "/calendar/4"],
      ["Pay rent", null, "/tasks/2"],
      ["$420 left to spend this month", null, "/finances"],
    ]);
    const quiet = ritualSourceView("today.glance", {
      today: {
        ...today,
        verdict: { ...today.verdict, kind: "clear", count: 0 },
        nextEvent: {
          ...(today.nextEvent as object),
          leaveBy: "2026-12-11T15:10:00Z",
        } as TodayGlance["nextEvent"],
        checklist: [],
        money: null,
      },
    });
    expect(quiet?.items.map((i) => [i.title, i.detail])).toEqual([
      ["Nothing needs you", null],
      ["Standup", "Leave by 10:10 AM"],
    ]);
    for (const [kind, title] of [
      ["stale", "Nothing needs you so far"],
      ["not_set_up", "Today isn’t set up yet"],
      ["no_access", "Some workspaces can’t be read"],
    ] as const)
      expect(
        ritualSourceView("today.glance", {
          today: { ...today, verdict: { ...today.verdict, kind, count: 0 } },
        })?.items[0]?.title,
      ).toBe(title);
    expect(
      ritualSourceView("today.glance", {
        today: { ...today, verdict: { ...today.verdict, count: 1 } },
      })?.items[0]?.title,
    ).toBe("1 thing needs you");
    // A workspace that is behind never hides what is already known.
    expect(
      ritualSourceView("today.glance", {
        today: { ...today, verdict: { ...today.verdict, kind: "stale", count: 11 } },
      })?.items[0],
    ).toMatchObject({ title: "11 things need you", detail: "Some workspaces haven’t updated" });
  });

  it("shows the live reason for a ranked row while preserving its destination", () => {
    const ranked = {
      ...today,
      needsYou: today.needsYou.map((item) => ({ ...item, reason: "Reply before noon" })),
    };
    expect(ritualSourceView("today.needs_you", { today: ranked })?.items).toEqual([
      { id: "n1", title: "Reply to Dana", detail: "Reply before noon", path: "/mail/1" },
    ]);
  });

  it("lists what needs you and Finance questions to decide", () => {
    expect(ritualSourceView("today.needs_you", { today })?.items).toEqual([
      { id: "n1", title: "Reply to Dana", detail: "Waiting 2 days", path: "/mail/1" },
    ]);
    expect(
      ritualSourceView("today.needs_you", { today: { ...today, needsYou: [] } })?.items,
    ).toEqual([]);
    expect(ritualSourceView("finances.open_questions", { finance })?.items[0]?.title).toBe(
      "3 Finance questions",
    );
    expect(
      ritualSourceView("finances.open_questions", { finance: { ...finance, openQuestions: 1 } })
        ?.items[0]?.title,
    ).toBe("1 Finance question");
    const none = ritualSourceView("finances.open_questions", {
      finance: { ...finance, openQuestions: 0 },
    });
    expect(none?.items).toEqual([]);
    expect(none?.empty).toBe("Nothing to decide in Finances");
  });

  it("never borrows the spending currency for a bill", () => {
    const bill = finance.nextBill;
    if (!bill) throw new Error("Expected the test bill");
    const titles = (currencyCode?: string) =>
      ritualSourceView("finances.left_to_spend", {
        finance: {
          ...finance,
          currencyCode: null,
          nextBill: { ...bill, currencyCode },
        },
      })?.items.map((i) => i.title);
    expect(titles("EUR")).toEqual(["You’re okay", "Rent · €1,500.00"]);
    expect(titles()).toEqual(["You’re okay"]);
  });

  it("shows what is left to spend and the next bill", () => {
    expect(
      ritualSourceView("finances.left_to_spend", { finance })?.items.map((i) => [
        i.title,
        i.detail,
      ]),
    ).toEqual([
      ["You’re okay", null],
      ["$420.00 left to spend", "Until Tue, Dec 15"],
      ["Rent · $1,500.00", "Due Mon, Dec 14"],
    ]);
    expect(
      ritualSourceView("finances.left_to_spend", {
        finance: {
          ...finance,
          leftToSpend: { amountCents: 42000, untilDate: "2026-12-11", waitingForPay: true },
        },
      })?.items[1]?.detail,
    ).toBe("Until your paycheck arrives");
    expect(
      ritualSourceView("finances.left_to_spend", {
        finance: { ...finance, leftToSpend: null, nextBill: null, currencyCode: null },
      })?.items,
    ).toHaveLength(1);
  });
});
