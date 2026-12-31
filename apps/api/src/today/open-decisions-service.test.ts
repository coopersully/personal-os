import type { Database } from "@personal-os/database";
import type { AccessScope, OpenDecisions } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import {
  createOpenDecisionsService,
  type OpenDecisionsDependencies,
} from "./open-decisions-service.js";

const listTodayChoices = vi.hoisted(() => vi.fn());
vi.mock("./choices.js", () => ({ listTodayChoices }));

const at = new Date("2026-12-07T15:00:00.000Z");
const userId = "00000000-0000-4000-8000-000000000901";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const person = (...workspaces: string[]): Principal => ({
  actorId: userId,
  actorType: "user",
  scopes: new Set(workspaces.map((workspace) => `${workspace}:read` as AccessScope)),
  userId,
});
const everyone = person("mail", "finances", "calendar", "tasks");

/** Answers the owner, deferral and category reads in the order the service makes them. */
function database(deferred: unknown[] = [], categories: unknown[] = []) {
  const answers = [[{ timeZone: "America/New_York" }], deferred, categories];
  return {
    select: () => ({ from: () => ({ where: async () => answers.shift() ?? [] }) }),
  } as unknown as Database;
}

const charge = (n: number, merchant: string, over: object = {}) => ({
  id: id(n),
  status: "open",
  revision: "1",
  context: {
    revision: "1",
    merchant,
    accountId: id(1),
    accountName: "Checking",
    amount: 12.5,
    currencyCode: "USD",
    direction: "expense",
    date: "2026-12-06",
    pending: false,
  },
  proposedResolution: { type: "confirm_classification", categoryId: id(70) },
  evidence: {},
  ...over,
});

function service(over: Record<string, unknown> = {}, db = database()) {
  const log = vi.fn();
  const quiet = {
    db,
    now: () => at,
    log,
    financeActions: {
      listQuestionsPage: async () => ({ questions: [], nextAfter: null, total: 0, unreadable: [] }),
      listReviewsPage: async () => ({ reviews: [], total: 0 }),
    },
    finances: {
      getFinanceInbox: async () => ({ data: [] }),
      listFinanceAccounts: async () => ({ accounts: [] }),
    },
    payday: { read: async () => ({ paycheck: null, decisions: [] }) },
    mail: {
      listRules: async () => [],
      senderScreening: async () => ({ next: null, pending: 0 }),
      managed: { state: async () => ({ decisions: [] }) },
    },
    mailHosts: { setup: async () => ({ schedules: [] }) },
    mailQuestions: { listQuestions: async () => ({ items: [], total: 0 }) },
    habits: { list: async () => ({ habits: [], suggestions: [] }) },
    sharing: { listPendingInvites: async () => [] },
    tasksAgent: { list: async () => [] },
  };
  return {
    log,
    read: (principal = everyone) =>
      createOpenDecisionsService({
        ...quiet,
        ...over,
      } as unknown as OpenDecisionsDependencies).read(principal, "request"),
  };
}
const row = (decisions: OpenDecisions, workspace: string) =>
  decisions.workspaces.find((entry) => entry.workspace === workspace);
const fronts = (decisions: OpenDecisions) =>
  decisions.workspaces.flatMap((entry) => entry.front?.question ?? []);

beforeEach(() => {
  listTodayChoices.mockReset().mockResolvedValue([]);
});

describe("open decisions", () => {
  it("reads only the workspaces the account can open", async () => {
    const list = vi.fn(async () => []);
    const { read } = service({ sharing: { listPendingInvites: list } });
    const decisions = await read(person("finances"));
    expect(decisions.workspaces.map(({ workspace, coverage }) => [workspace, coverage])).toEqual([
      ["mail", "no_access"],
      ["finances", "covered"],
      ["calendar", "no_access"],
      ["tasks", "no_access"],
    ]);
    expect(list).not.toHaveBeenCalled();
  });

  const mail = (active: boolean) => ({
    mailHosts: { setup: async () => ({ schedules: active ? [{ state: "active" }] : [] }) },
    mail: {
      listRules: async () => [
        { id: id(20), name: "Receipts", version: 1, enabled: false },
        { id: id(21), name: "On", version: 1, enabled: true },
        { id: id(22), name: "Declined", version: 2, enabled: false, declinedVersion: 2 },
        { id: id(23), name: "Later", version: 3, enabled: false },
      ],
      senderScreening: async () => ({ next: { address: "a@b.test", name: null }, pending: 3 }),
      managed: {
        state: async () => ({
          decisions: [
            {
              threadId: id(30),
              sourceSender: "Dana <d@b.test>",
              title: "Dinner",
              state: "open",
              category: "reply",
              candidates: [],
            },
            { threadId: id(31), sourceSender: "e@b.test", title: "Done", state: "resolved" },
          ],
        }),
      },
    },
    mailQuestions: {
      listQuestions: async () => ({
        items: [
          {
            id: id(40),
            kind: "needs_disposition",
            options: [{ label: "Receipts", value: "r" }],
            suggestion: { answer: "r" },
            conversation: { subject: "" },
          },
        ],
        total: 4,
      }),
    },
  });
  const later = [{ workspace: "mail", id: id(23), revision: "3" }];

  it("asks a Mail decision that needs no reply in its card's words", async () => {
    const ask = async (more: object) => {
      const state = async () => ({
        decisions: [
          {
            threadId: id(30),
            sourceSender: "Dana <d@b.test>",
            title: "Fill out the form",
            state: "open",
            category: "decision",
            candidates: [],
            ...more,
          },
        ],
      });
      const open = mail(true);
      const read = service({ ...open, mail: { ...open.mail, managed: { state } } }).read;
      return row(await read(), "mail")?.front;
    };
    expect(
      await ask({ offer: { kind: "task", title: "Fill out the form", dueAt: null } }),
    ).toMatchObject({
      question: "Add “Fill out the form” to your tasks?",
      detail: "No due date",
    });
    expect(await ask({})).toMatchObject({
      question: "Fill out the form",
      detail: "From Dana. Read the email",
    });
  });

  it("counts Mail's replies, rules, questions and new senders once its agent is on", async () => {
    const on = row(await service(mail(true), database(later)).read(), "mail");
    // One reply, one rule, four questions and three senders.
    expect(on).toMatchObject({ count: 9, front: { question: "Reply to Dana?", detail: "Dinner" } });
    const off = row(await service(mail(false), database(later)).read(), "mail");
    expect(off).toMatchObject({ count: 3, front: { question: "Let a@b.test in?" } });
  });

  it("asks Finances' paycheck first and counts like charges as the one card they are", async () => {
    const over = {
      finances: {
        getFinanceInbox: async () => ({
          data: [
            charge(50, "Cafe"),
            charge(51, "Cafe"),
            charge(52, "Bakery"),
            charge(53, "Put off"),
            charge(54, "Unknown category", {
              proposedResolution: { type: "confirm_classification", categoryId: id(71) },
            }),
          ],
        }),
        listFinanceAccounts: async () => ({
          accounts: [
            {
              id: id(60),
              name: "Old card",
              institution: "Bank",
              synchronization: { failureCode: "plaid_account_missing_from_item" },
            },
          ],
        }),
      },
      financeActions: {
        listQuestionsPage: async (_: string, __: number, after?: string) => ({
          questions: [
            {
              id: after ? id(81) : id(80),
              prompt: "Was this shared?",
              actionKind: "question",
              expectedAnswer: [
                // Only the plain answer is one a person can give.
                { name: after ? "ledgerId" : "answer", type: "string", required: true },
              ],
            },
          ],
          nextAfter: after ? null : id(80),
        }),
        listReviewsPage: async () => ({ reviews: [{ id: id(82) }], total: 2 }),
      },
    };
    const db = () =>
      database(
        [{ workspace: "finances", id: id(53), revision: "1" }],
        [{ id: id(70), name: "Eating out" }],
      );
    // One question, two reviews, a dropped account and two charge cards.
    const charges = row(await service(over, db()).read(), "finances");
    expect(charges).toMatchObject({ count: 6, front: { question: "Was this shared?" } });

    const onlyCharges = {
      finances: { ...over.finances, listFinanceAccounts: async () => ({ accounts: [] }) },
    };
    expect(row(await service(onlyCharges, db()).read(), "finances")).toMatchObject({
      count: 2,
      front: { question: "File 2 charges under Eating out?", detail: "Cafe · $25.00" },
    });

    const payday = {
      read: async () => ({
        paycheck: {},
        suggestedPaycheck: { incomeStreamId: id(90), name: "Acme", amountCents: 200_000 },
        changedPaycheck: {
          transactionId: id(91),
          name: "Acme",
          amountCents: 210_050,
          expectedCents: 200_000,
        },
        decisions: [{ id: id(92), amountCents: 20_000, goalName: "Trip", reason: "On track" }],
      }),
    };
    const pay = await service({ payday }).read();
    expect(row(pay, "finances")).toMatchObject({
      count: 3,
      front: { question: "Is this your paycheck?", detail: "Acme, about $2,000" },
    });
  });

  it("puts what closes within a day first, across workspaces", async () => {
    const proposal = (n: number, workspace: string, scheduledAt: string) => ({
      id: id(n),
      workspace,
      title: "Gym",
      reason: "Free then",
      scheduledAt,
      previousAt: null,
      timezone: "America/New_York",
    });
    listTodayChoices.mockImplementation(async (_db, _user, workspace) =>
      workspace === "tasks"
        ? [
            proposal(1, workspace, "2026-12-12T15:00:00.000Z"),
            proposal(2, workspace, "2026-12-07T20:00:00.000Z"),
          ]
        : [proposal(3, workspace, "2026-12-07T18:00:00.000Z")],
    );
    const decisions = await service(mail(false)).read();
    expect(decisions.workspaces.map(({ workspace }) => workspace)).toEqual([
      "calendar",
      "tasks",
      "mail",
      "finances",
    ]);
    expect(fronts(decisions)).toEqual([
      "Move “Gym” to 1:00?",
      "Do “Gym” at 3:00?",
      "Let a@b.test in?",
    ]);
    expect(row(decisions, "tasks")?.count).toBe(2);
  });

  it("asks Tasks' invites, agent finds and habits, and never names a private habit", async () => {
    const suggestion = {
      habitId: id(5),
      weekStart: "2026-12-07",
      name: "Therapy",
      startsAt: "2026-12-09T23:00:00.000Z",
      timeZone: "America/New_York",
    };
    const habits = (sensitive: boolean) => ({
      list: async () => ({ habits: [{ id: id(5), sensitive }], suggestions: [suggestion] }),
    });
    const tasksAgent = (item: object) => ({
      list: async () => [
        { id: id(6), title: "Call the bank", status: "pending", reason: "Old", ...item },
        { id: id(7), title: "Done", status: "accepted" },
      ],
    });
    const ask = async (over: Record<string, unknown>) =>
      row(await service(over).read(), "tasks")?.front;
    expect(await ask({ habits: habits(true) })).toMatchObject({
      question: "Make time for a private habit?",
      detail: "Wednesday 6:00 PM is free",
    });
    expect((await ask({ habits: habits(false) }))?.question).toBe("Make time for Therapy?");
    expect(await ask({ tasksAgent: tasksAgent({ action: "drop" }) })).toMatchObject({
      question: "Remove “Call the bank” from your tasks?",
      detail: "Old",
    });
    expect(
      await ask({ tasksAgent: tasksAgent({ action: "add", evidence: { summary: "From Mail" } }) }),
    ).toMatchObject({ question: "Add “Call the bank” to your tasks?", detail: "From Mail" });
    const moved = { action: "reschedule", dueAt: "2026-12-10T15:00:00.000Z", timezone: null };
    expect((await ask({ tasksAgent: tasksAgent(moved) }))?.question).toBe(
      "Move “Call the bank” to Thu, Dec 10?",
    );
    const invite = { id: id(8), projectName: "Trip", invitedBy: { displayName: "Grant" } };
    expect(await ask({ sharing: { listPendingInvites: async () => [invite] } })).toMatchObject({
      question: "Join Trip?",
      detail: "Grant invited you",
    });
  });

  it("keeps what it could read, and says a workspace with an unread owner may ask more", async () => {
    const { read, log } = service({
      ...mail(false),
      mailHosts: {
        setup: async () => {
          throw new AppError("internal_error", "No");
        },
      },
      sharing: { listPendingInvites: () => Promise.reject("no") },
    });
    const decisions = await read();
    expect(row(decisions, "mail")).toMatchObject({ coverage: "failed", count: 3 });
    expect(row(decisions, "tasks")).toMatchObject({ coverage: "failed", count: 0, front: null });
    expect(row(decisions, "calendar")?.coverage).toBe("covered");
    expect(
      log.mock.calls.map(([entry]) => [entry.source, entry.errorName, entry.errorCode]),
    ).toEqual([
      ["mail", "AppError", "internal_error"],
      ["tasks", "UnknownError", undefined],
    ]);
  });

  it("shortens long words and refuses an account that is gone", async () => {
    const invite = { id: id(8), projectName: "a ".repeat(200), invitedBy: { displayName: "G" } };
    const front = row(
      await service({ sharing: { listPendingInvites: async () => [invite] } }).read(),
      "tasks",
    )?.front;
    expect(front?.question).toMatch(/^Join a .*…\?$/);
    expect(front?.question.length).toBeLessThan(90);
    const none = {
      select: () => ({ from: () => ({ where: async () => [] }) }),
    } as unknown as Database;
    await expect(service({}, none).read()).rejects.toThrow("Account unavailable.");
  });
});
