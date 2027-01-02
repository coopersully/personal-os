// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { OverviewDecisions } from "./overview-decisions";

const h = vi.hoisted(() => ({
  pay: [] as { key: string }[],
  paydayLoading: false,
  settled: true,
  waiting: [] as object[],
  others: 0,
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../decisions/decision-card", () => ({ cardRadius: 28, lastCardHeight: () => 300 }));
vi.mock("../tasks/page-parts", () => ({ SectionTitle: () => null }));
vi.mock("./ui", () => ({ ReadState: () => null }));
vi.mock("./data", () => ({ useFinanceRead: () => ({ data: undefined }) }));
vi.mock("./dropped-account", () => ({ droppedAccounts: () => [], useDroppedDecisions: () => [] }));
vi.mock("./payday", () => ({
  PaydayUnread: () => null,
  usePaycheckDecisions: () => h.pay,
  usePayday: () => ({ isLoading: h.paydayLoading, data: undefined }),
}));
vi.mock("./review-approvals", () => ({
  unanswerable: ({ revision }: { revision: string | null }) => !revision,
  useFinanceApprovals: () => ({
    approvals: {},
    questions: {},
    settled: h.settled,
    waiting: h.waiting,
  }),
  FinanceApprovalStack: ({ onSkipped }: { onSkipped?: () => void }) => (
    <button type="button" onClick={onSkipped} disabled={!onSkipped}>
      Approval
    </button>
  ),
}));
vi.mock("../decisions/inbox-stack", () => ({
  InboxStack: ({
    hidden,
    onWaiting,
    behind,
  }: {
    hidden: boolean;
    onWaiting: (count: number) => void;
    behind: unknown[];
  }) => {
    useEffect(() => onWaiting(h.others));
    return hidden ? null : <p>Other, {behind.length} behind</p>;
  },
}));

const approval = { key: "approval", workspace: "finances", review: {} };
const stuck = { key: "stuck", workspace: "finances", question: { revision: null } };
beforeEach(() => {
  Object.assign(h, { pay: [], paydayLoading: false, settled: true, waiting: [], others: 0 });
});
afterEach(cleanup);

it("asks about the agent's changes first, and moves on to the rest when they are passed over", () => {
  h.waiting = [approval];
  h.others = 2;
  render(<OverviewDecisions />);
  expect(screen.queryByText(/^Other/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Approval" }));
  expect(screen.getByText("Other, 1 behind")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Approval" })).toBeNull();
});

it("never lets a question nobody can answer yet hold up the others", () => {
  h.waiting = [stuck];
  h.others = 1;
  const view = render(<OverviewDecisions />);
  // Approvals were known first, so it is on screen until the person moves on.
  fireEvent.click(screen.getByRole("button", { name: "Approval" }));
  expect(screen.getByText("Other, 1 behind")).toBeVisible();
  h.others = 0;
  view.rerender(<OverviewDecisions />);
  expect(screen.getByRole("button", { name: "Approval" })).toBeDisabled();
});

it("keeps the question being read in front when a change arrives", () => {
  h.others = 1;
  const view = render(<OverviewDecisions />);
  expect(screen.getByText("Other, 0 behind")).toBeVisible();
  h.waiting = [approval];
  view.rerender(<OverviewDecisions />);
  expect(screen.getByText("Other, 1 behind")).toBeVisible();
});

it("shows nothing until it knows what comes first, and the paycheck before everything", async () => {
  Object.assign(h, { waiting: [approval], others: 1, paydayLoading: true });
  const view = render(<OverviewDecisions />);
  expect(view.container).toBeEmptyDOMElement();
  Object.assign(h, { paydayLoading: false, pay: [{ key: "pay" }] });
  view.rerender(<OverviewDecisions />);
  await act(async () => undefined);
  expect(screen.getByText(/^Other/)).toBeVisible();
  expect(screen.queryByRole("button", { name: "Approval" })).toBeNull();
});
