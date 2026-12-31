// @vitest-environment jsdom
import type { FinancePayday } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DecisionStack, decideOwn } from "../decisions/decision-stack";
import {
  correctionWords,
  FinancePaydayScreen,
  PaydayCorrection,
  PaydayRow,
  PaydayUnread,
  usePaycheckDecisions,
} from "./payday";

vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});

const card = {
  id: "00000000-0000-4000-8000-000000000001",
  revision: 0,
  goalId: "00000000-0000-4000-8000-000000000011",
  goalName: "Emergency fund",
  amountCents: 20_000,
  plannedCents: 20_000,
  basis: "budget" as const,
  reason: "This paycheck’s share of your budget for Emergency fund.",
};
const hold = { ...card, revision: 1, untilDate: "2026-12-25" };
const base: FinancePayday = {
  asOf: "2026-12-11",
  state: "ready",
  unavailableReason: null,
  paycheck: {
    transactionId: "00000000-0000-4000-8000-000000000021",
    incomeStreamId: "00000000-0000-4000-8000-000000000031",
    name: "Harbor payroll",
    accountName: "Checking",
    amountCents: 200_000,
    receivedDate: "2026-12-11",
  },
  nextPayday: "2026-12-25",
  billsBeforePaydayCents: 120_000,
  billsBeforePaydayCount: 1,
  safeToSpendCents: 130_000,
  heldCents: 0,
  decisions: [],
  holds: [],
  settled: [],
};
const h = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    dismiss: vi.fn(),
  }),
  navigate: vi.fn(),
  api: {
    getFinancePayday: vi.fn(),
    answerFinancePayday: vi.fn(),
    markFinancePaydayMoved: vi.fn(),
    undoFinancePaydayAnswer: vi.fn(),
    undoFinancePaydayCorrection: vi.fn(),
    updateFinanceIncomeStream: vi.fn(),
  },
}));
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("expo-router", () => ({
  router: { navigate: h.navigate },
  useFocusEffect: vi.fn(),
}));
vi.mock("react-native-svg", () => ({ default: "svg" }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "America/New_York" } },
    session: { api: () => h.api, epoch: () => 1 },
  }),
}));

function open(values: Partial<FinancePayday>, view = <FinancePaydayScreen />) {
  h.api.getFinancePayday.mockResolvedValue({ ...base, ...values });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {view}
    </QueryClientProvider>,
  );
}
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole("button", { name }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  h.toast.loading.mockReturnValue("toast");
});

it("asks one hold question per goal and holds exactly what the card says", async () => {
  open({ decisions: [card] });
  await screen.findByText("Put $200 toward Emergency fund?");
  expect(screen.getByText("Bills before Dec 25")).toBeTruthy();
  expect(screen.getByText("$1,300.00")).toBeTruthy();
  h.api.answerFinancePayday.mockResolvedValue(base);
  h.api.getFinancePayday.mockResolvedValue({ ...base, holds: [hold], heldCents: 20_000 });
  await press(/^Set aside:/);
  await waitFor(() =>
    expect(h.api.answerFinancePayday).toHaveBeenCalledWith({
      id: card.id,
      expectedRevision: 0,
      amountCents: 20_000,
      answer: "hold",
    }),
  );
  await screen.findByText("After bills and $200.00 you’re holding");
  await waitFor(() =>
    expect(JSON.stringify([h.toast.mock.calls, h.toast.success.mock.calls])).toContain(
      "Holding $200.00 for Emergency fund",
    ),
  );
  // The result is a toast, never a line on the page.
  expect(screen.queryByText("Holding $200.00 for Emergency fund")).toBeNull();
});

it("lets the person skip a goal and ask again later", async () => {
  open({ decisions: [card] });
  h.api.answerFinancePayday.mockResolvedValue(base);
  h.api.getFinancePayday.mockResolvedValue({
    ...base,
    settled: [{ ...card, revision: 1, status: "declined" }],
  });
  await press(/^Not now:/);
  await screen.findByText("That’s everything for this paycheck.");
  h.api.undoFinancePaydayAnswer.mockResolvedValue(base);
  fireEvent.click(await screen.findByText("Emergency fund"));
  await waitFor(() =>
    expect(h.api.undoFinancePaydayAnswer).toHaveBeenCalledWith({
      id: card.id,
      expectedRevision: 1,
    }),
  );
});

it("marks a hold as moved or lets it go, and reports a failure once in a toast", async () => {
  open({ holds: [hold], heldCents: 20_000 });
  h.api.markFinancePaydayMoved.mockRejectedValueOnce(new Error("offline"));
  await press("I moved the money for Emergency fund");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  expect(screen.queryByText("Couldn’t update payday")).toBeNull();
  h.api.markFinancePaydayMoved.mockResolvedValue(base);
  await press("I moved the money for Emergency fund");
  await waitFor(() => expect(h.api.markFinancePaydayMoved).toHaveBeenCalledTimes(2));
  h.api.undoFinancePaydayAnswer.mockResolvedValue(base);
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Stop holding for Emergency fund" })).toHaveProperty(
      "disabled",
      false,
    ),
  );
  await press("Stop holding for Emergency fund");
  await waitFor(() =>
    expect(h.api.undoFinancePaydayAnswer).toHaveBeenCalledWith({
      id: card.id,
      expectedRevision: 1,
    }),
  );
});

it("says a due paycheck has not arrived instead of naming a day", async () => {
  open({ state: "waiting", paycheck: null, nextPayday: "2026-12-11", asOf: "2026-12-11" });
  expect(await screen.findByText(/It’s due but hasn’t shown up yet/)).toBeTruthy();
  expect(screen.queryByText(/is due Dec 11/)).toBeNull();
});

it("says plainly when it is waiting, can't tell or has nothing to ask", async () => {
  open({ state: "waiting", paycheck: null });
  await screen.findByText(/Your next paycheck is due Dec 25/);
  cleanup();
  open({
    state: "unavailable",
    unavailableReason: "no_payday",
    paycheck: null,
    nextPayday: null,
    billsBeforePaydayCents: null,
    billsBeforePaydayCount: null,
    safeToSpendCents: null,
  });
  await screen.findByText(/can’t tell what’s left until payday yet/);
  cleanup();
  open({ safeToSpendCents: -5_000 });
  await screen.findByText("Short before Dec 25");
  expect(screen.getByText(/No goal needs part of this paycheck/)).toBeTruthy();
});

it("stays on Overview for a hold or a skipped goal, and leaves questions to the stack", async () => {
  open({ decisions: [card] }, <PaydayRow />);
  await waitFor(() => expect(h.api.getFinancePayday).toHaveBeenCalledOnce());
  expect(screen.queryByText("Payday")).toBeNull();
  cleanup();
  // The hold outlives its paycheck's questions, and stays reachable.
  open({ holds: [hold], paycheck: null, state: "waiting" }, <PaydayRow />);
  fireEvent.click(await screen.findByText("Holding for 1 goal"));
  expect(screen.getByText("$200.00")).toBeTruthy();
  expect(h.navigate).toHaveBeenCalledExactlyOnceWith("/finances/payday");
  cleanup();
  open({ settled: [{ ...card, revision: 1, status: "declined" }] }, <PaydayRow />);
  await screen.findByText("1 goal skipped");
  cleanup();
  open({ settled: [{ ...card, revision: 2, status: "moved" }] }, <PaydayRow />);
  await waitFor(() => expect(h.api.getFinancePayday).toHaveBeenCalledTimes(4));
  expect(screen.queryByText("Payday")).toBeNull();
});

const suggestedPaycheck = {
  incomeStreamId: "00000000-0000-4000-8000-000000000041",
  revision: 4,
  name: "Harbor payroll",
  accountName: "Savings",
  amountCents: 300_000,
  cadence: "biweekly" as const,
  lastDate: "2026-12-11",
  nextDate: "2026-12-25",
};

function PaycheckQuestion() {
  return (
    <>
      <PaydayUnread />
      <DecisionStack decisions={usePaycheckDecisions()} decide={decideOwn} />
    </>
  );
}

it("asks once whether a deposit is the paycheck and confirms it with one toast", async () => {
  open({ paycheck: null, state: "unavailable", suggestedPaycheck }, <PaycheckQuestion />);
  await screen.findByText("Is this your paycheck?");
  expect(screen.getByRole("button", { name: /^It’s my pay:/ })).toBeTruthy();
  h.api.updateFinanceIncomeStream.mockResolvedValue({ status: "active" });
  h.api.getFinancePayday.mockResolvedValue({ ...base, suggestedPaycheck: null });
  await press(/^It’s my pay:/);
  await waitFor(() =>
    expect(h.api.updateFinanceIncomeStream).toHaveBeenCalledWith(suggestedPaycheck.incomeStreamId, {
      expectedRevision: 4,
      status: "active",
    }),
  );
  await waitFor(() =>
    expect(JSON.stringify([h.toast.mock.calls, h.toast.success.mock.calls])).toContain(
      "Harbor payroll is your pay",
    ),
  );
  expect(screen.queryByText("Harbor payroll is your pay")).toBeNull();
  await waitFor(() => expect(screen.queryByText("Is this your paycheck?")).toBeNull());
});

it("asks whether a changed paycheck is the new pay, or was just this once", async () => {
  const changedPaycheck = {
    incomeStreamId: "00000000-0000-4000-8000-000000000041",
    revision: 4,
    name: "Harbor payroll",
    transactionId: "00000000-0000-4000-8000-000000000051",
    expectedCents: 300_000,
    amountCents: 360_000,
    receivedDate: "2026-12-11",
  };
  for (const [answer, newUsual, said] of [
    [/^From now on:/, true, "Your pay is now $3,600"],
    [/^Just this once:/, false, "Your usual pay stays $3,000"],
  ] as const) {
    open({ paycheck: null, state: "waiting", changedPaycheck }, <PaycheckQuestion />);
    await screen.findByText("Is $3,600 your new pay?");
    expect(screen.getByText(/paid \$3,600 on Dec 11\. It’s usually \$3,000\./)).toBeTruthy();
    h.api.updateFinanceIncomeStream.mockResolvedValue({ status: "active" });
    h.api.getFinancePayday.mockResolvedValue({ ...base, changedPaycheck: null });
    await press(answer);
    await waitFor(() =>
      expect(h.api.updateFinanceIncomeStream).toHaveBeenLastCalledWith(
        changedPaycheck.incomeStreamId,
        {
          expectedRevision: 4,
          status: "active",
          paycheck: { transactionId: changedPaycheck.transactionId, newUsual },
        },
      ),
    );
    await waitFor(() => expect(JSON.stringify(h.toast.success.mock.calls)).toContain(said));
    expect(screen.queryByText(said)).toBeNull();
    await waitFor(() => expect(screen.queryByText("Is $3,600 your new pay?")).toBeNull());
    cleanup();
  }
});

it("explains that pay landing in savings isn’t money to spend", async () => {
  open({ paycheck: null, state: "waiting", payLandsInSavings: true });
  await screen.findByText(/It lands in savings, so nohmi doesn’t count it as money to spend/);
});

it("offers a retry when the paycheck question can’t load", async () => {
  h.api.getFinancePayday.mockRejectedValue(new Error("offline"));
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PaycheckQuestion />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: "Retry loading" });
  h.api.getFinancePayday.mockResolvedValue({ ...base, suggestedPaycheck });
  await press("Retry loading");
  await screen.findByText("Is this your paycheck?");
});

const correction = {
  incomeStreamId: "00000000-0000-4000-8000-000000000031",
  revision: 4,
  name: "Harbor payroll",
  cadence: "semimonthly" as const,
  calendarDays: [11, 27],
  previousCadence: "biweekly" as const,
  nextDate: "2026-12-27",
};

it("says when it corrected the payday by itself, and puts it back in one press", async () => {
  open({ correctedPayday: correction }, <PaydayCorrection />);
  await screen.findByText("Your payday changed to twice a month");
  expect(
    screen.getByText(/Your pay arrives around the 11th and 27th\. Next is Dec 27/),
  ).toBeTruthy();
  h.api.undoFinancePaydayCorrection.mockResolvedValue(base);
  h.api.getFinancePayday.mockResolvedValue(base);
  await press("Undo the payday change");
  await waitFor(() => expect(screen.queryByText(/Your payday changed/)).toBeNull());
  expect(h.api.undoFinancePaydayCorrection).toHaveBeenCalledWith({
    id: correction.incomeStreamId,
    expectedRevision: 4,
  });
  // The note leaving is the confirmation, so there is nothing to press afterwards.
  expect(h.toast.success).toHaveBeenCalledExactlyOnceWith("Your payday is back as it was", {
    id: "toast",
  });
});

it("keeps the payday note and says so when undoing it fails", async () => {
  open({ correctedPayday: correction }, <PaydayCorrection />);
  h.api.undoFinancePaydayCorrection.mockRejectedValue(new Error("offline"));
  await press("Undo the payday change");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(1));
  expect(screen.getByText("Your payday changed to twice a month")).toBeTruthy();
});

it("names the new day when only the day changed", () => {
  expect(
    correctionWords({
      ...correction,
      cadence: "biweekly",
      calendarDays: null,
      nextDate: "2026-12-25",
    }),
  ).toEqual({
    title: "Your payday moved to Friday",
    detail: "Your pay arrives around Friday. Next is Dec 25.",
  });
});
