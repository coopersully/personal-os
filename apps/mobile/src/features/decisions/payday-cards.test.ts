import { expect, it, vi } from "vitest";
import {
  changedPaycheckCards,
  decideChangedPaycheckCard,
  decidePaycheckCard,
  decidePaydayCard,
  paycheckCards,
} from "./payday-cards";

vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("expo-router", () => ({ router: { navigate: vi.fn() } }));

const payday = {
  id: "card",
  revision: 0,
  goalName: "Trip",
  amountCents: 5_000,
} as Parameters<typeof decidePaydayCard>[0]["payday"];
const refusal = (status: number) => Object.assign(new Error("no"), { status });
function setup() {
  const api = {
    answerFinancePayday: vi.fn(async () => ({}) as never),
    getFinancePayday: vi.fn(),
    undoFinancePaydayAnswer: vi.fn(async () => ({}) as never),
  };
  const current = vi.fn(() => true);
  const refresh = vi.fn(async () => undefined);
  const decide = (side: "yes" | "no") =>
    decidePaydayCard({ payday }, side, { api: api as never, current, refresh });
  return { api, current, refresh, decide };
}

it("names what was held or skipped, and undoes exactly that answer", async () => {
  const { api, refresh, decide } = setup();
  const yes = await decide("yes");
  expect(yes).toMatchObject({ outcome: "applied", title: "Holding $50.00 for Trip" });
  await expect("undo" in yes && yes.undo?.()).resolves.toBe("undone");
  expect(api.undoFinancePaydayAnswer).toHaveBeenCalledWith({ id: "card", expectedRevision: 1 });
  expect(refresh).toHaveBeenCalledTimes(2);
  await expect(decide("no")).resolves.toMatchObject({ title: "Nothing held for Trip" });
});

it("reports a changed question without offering Undo", async () => {
  const { api, refresh, decide } = setup();
  api.answerFinancePayday.mockRejectedValue(refusal(409));
  await expect(decide("yes")).resolves.toEqual({ outcome: "stale" });
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("says and changes nothing once the person has signed out", async () => {
  const { api, current, refresh, decide } = setup();
  const answered = await decide("yes");
  current.mockReturnValue(false);
  await expect("undo" in answered && answered.undo?.()).resolves.toBe("refused");
  expect(api.undoFinancePaydayAnswer).not.toHaveBeenCalled();
  refresh.mockClear();
  await expect(decide("yes")).resolves.toEqual({ outcome: "abandoned" });
  expect(refresh).not.toHaveBeenCalled();
  current.mockReturnValueOnce(true);
  api.answerFinancePayday.mockRejectedValueOnce(refusal(409));
  await expect(decide("yes")).resolves.toEqual({ outcome: "abandoned" });
  expect(refresh).toHaveBeenCalledTimes(1);
});

const suggested = {
  incomeStreamId: "00000000-0000-4000-8000-000000000041",
  revision: 4,
  name: "Harbor payroll",
  accountName: null,
  amountCents: 300_000,
  cadence: "monthly" as const,
  lastDate: null,
  nextDate: "2026-12-31",
};

it("asks about a suggested paycheck, and asks nothing without one", () => {
  expect(paycheckCards("owner", undefined)).toEqual([]);
  const [card] = paycheckCards("owner", { suggestedPaycheck: suggested } as never);
  expect(card).toMatchObject({
    question: "Is this your paycheck?",
    detail: "Harbor payroll, every month",
    reason: "About $3,000.00, next around Dec 31.",
  });
});

it("reports each paycheck answer, and stops once the person has signed out", async () => {
  const update = vi.fn(async (_id: string, input: { status: string }) => ({
    status: input.status,
  }));
  const current = vi.fn(() => true);
  const refresh = vi.fn(async () => undefined);
  const decide = (side: "yes" | "no") =>
    decidePaycheckCard({ suggested }, side, {
      api: { updateFinanceIncomeStream: update } as never,
      current,
      refresh,
    });
  await expect(decide("yes")).resolves.toEqual({
    outcome: "applied",
    title: "Harbor payroll is your pay",
  });
  await expect(decide("no")).resolves.toEqual({
    outcome: "applied",
    title: "Harbor payroll won’t count as pay",
  });
  update.mockRejectedValueOnce(refusal(409));
  await expect(decide("yes")).resolves.toEqual({ outcome: "stale" });
  refresh.mockClear();
  update.mockRejectedValueOnce(refusal(409));
  current.mockReturnValueOnce(true).mockReturnValue(false);
  await expect(decide("yes")).resolves.toEqual({ outcome: "abandoned" });
  expect(refresh).toHaveBeenCalledTimes(1);
  await expect(decide("yes")).resolves.toEqual({ outcome: "abandoned" });
  expect(refresh).toHaveBeenCalledTimes(1);
});

const changed = {
  transactionId: "00000000-0000-4000-8000-000000000051",
  revision: 2,
  name: "Harbor payroll",
  amountCents: 320_000,
  expectedCents: 300_000,
  receivedDate: "2026-12-31",
};

it("asks whether another amount is the new pay, and nothing while pay is as usual", () => {
  expect(changedPaycheckCards("owner", undefined)).toEqual([]);
  expect(changedPaycheckCards("owner", {} as never)).toEqual([]);
  const [card] = changedPaycheckCards("owner", { changedPaycheck: changed } as never);
  expect(card).toMatchObject({
    question: "Is $3,200 your new pay?",
    detail: "Usually $3,000, now $3,200",
    yesLabel: "From now on",
    noLabel: "Just this once",
  });
});

it("moves on from a changed paycheck, and asks again when the answer no longer fits", async () => {
  const answer = vi.fn(async () => ({}));
  const current = vi.fn(() => true);
  const refresh = vi.fn(async () => undefined);
  const decide = (side: "yes" | "no") =>
    decideChangedPaycheckCard({ changed } as never, side, {
      api: { updateFinanceIncomeStream: answer } as never,
      current,
      refresh,
    });
  await expect(decide("yes")).resolves.toEqual({
    outcome: "applied",
    title: "Your pay is now $3,200",
  });
  await expect(decide("no")).resolves.toEqual({
    outcome: "applied",
    title: "Your usual pay stays $3,000",
  });
  refresh.mockClear();
  answer.mockRejectedValueOnce(refusal(409));
  await expect(decide("yes")).resolves.toEqual({ outcome: "stale" });
  expect(refresh).toHaveBeenCalledTimes(1);
  answer.mockRejectedValueOnce(refusal(409));
  current.mockReturnValueOnce(true).mockReturnValue(false);
  await expect(decide("yes")).resolves.toEqual({ outcome: "abandoned" });
  await expect(decide("yes")).resolves.toEqual({ outcome: "abandoned" });
});
