// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { FinanceCashflowProjectionView } from "@personal-os/domain";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PaydayView } from "./payday-view.js";

const actions = () => ({
  onIncomeStreamChange: vi.fn(),
  onConfirmSchedule: vi.fn(),
  onReviewActuals: vi.fn(),
  onConfirmBalance: vi.fn(),
  onRefresh: vi.fn(),
});
const incomeStreams = [
  { id: "job-a", displayName: "Main job" },
  { id: "job-b", displayName: "Other job" },
];
function estimate(): FinanceCashflowProjectionView {
  return {
    schedule: {
      from: "2026-10-01",
      to: "2026-10-31",
      occurrences: [],
      matchEvents: [],
      unavailableSources: [],
    },
    projection: {
      status: "estimated",
      currencyCode: "USD",
      periodStartLocalDate: "2026-10-01",
      asOfLocalDate: "2026-10-01",
      asOfInstant: "2026-10-01T12:00:00Z",
      endLocalDate: "2026-10-31",
      selectedIncomeStreamId: "job-a",
      nextPaydayOccurrenceId: "payday",
      expectedEndPaydayIncomeMinorUnits: 100000,
      openingBalanceMinorUnits: 20000,
      endingBalanceMinorUnits: 90000,
      lowestEndOfDayBalance: {
        amountMinorUnits: 10000,
        localDate: "2026-10-03",
        basis: "end_of_day",
      },
      days: Array.from({ length: 30 }, (_, index) => ({
        localDate: `2026-10-${String(index + 1).padStart(2, "0")}`,
        estimatedEndOfDayBalanceMinorUnits: 20000,
        expectedIncomingMinorUnits: 0,
        expectedOutgoingMinorUnits: 0,
        unreflectedActualNetMinorUnits: 0,
        events: [],
      })),
      protectedFloor: { status: "unknown" },
      assumptions: [],
      evidence: {
        balances: [
          {
            accountId: "cash",
            basis: "available",
            sourceRevision: "9",
            asOfInstant: "2026-10-01T12:00:00Z",
            validUntilInstant: "2026-10-01T13:00:00Z",
          },
        ],
        occurrences: [],
        actualMovements: [],
      },
    },
  };
}
it("requires explicit income selection and exposes real recovery actions for incomplete evidence", async () => {
  const callbacks = actions();
  render(
    <PaydayView
      view={null}
      incomeStreams={incomeStreams}
      selectedIncomeStreamId={null}
      {...callbacks}
    />,
  );
  expect(
    screen.getByRole("button", { name: "Income stream defining this cycle" }),
  ).toHaveTextContent("Choose an income stream");
  fireEvent.keyDown(screen.getByRole("button", { name: "Income stream defining this cycle" }), {
    key: "ArrowDown",
  });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "Other job" }));
  expect(callbacks.onIncomeStreamChange).toHaveBeenCalledWith("job-b");
  fireEvent.click(screen.getByRole("button", { name: "Confirm recurring schedule" }));
  fireEvent.click(screen.getByRole("button", { name: "Review actual matches" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm balance and reflections" }));
  fireEvent.click(screen.getByRole("button", { name: "Refresh cycle evidence" }));
  for (const callback of [
    callbacks.onConfirmSchedule,
    callbacks.onReviewActuals,
    callbacks.onConfirmBalance,
    callbacks.onRefresh,
  ])
    expect(callback).toHaveBeenCalledOnce();
});
it("renders qualified end-payday estimates, floor unknown and intraday limits with bounded movement pages", () => {
  render(
    <PaydayView
      view={estimate()}
      incomeStreams={incomeStreams}
      selectedIncomeStreamId="job-a"
      {...actions()}
    />,
  );
  expect(
    screen.getByText(/expected end-payday income, not a confirmed receipt/),
  ).toBeInTheDocument();
  expect(screen.getByText(/Protected floor unknown. No zero floor/)).toBeInTheDocument();
  expect(screen.getByText(/intraday order and any intraday low are unknown/)).toBeInTheDocument();
  expect(screen.getByText("Daily movements").parentElement).not.toHaveAttribute("open");
  fireEvent.click(screen.getByText("Daily movements"));
  const table = screen.getByRole("table", { name: "Estimated cycle movements" });
  expect(within(table).getAllByRole("row")).toHaveLength(25);
  fireEvent.click(screen.getByRole("button", { name: "Next cycle movements" }));
  expect(within(table).getByRole("cell", { name: "2026-10-30" })).toBeInTheDocument();
  expect(within(table).getAllByRole("row")).toHaveLength(7);
  expect(screen.getByText("Cycle movement page 2 of 2")).toBeInTheDocument();
});
it("withholds stale-source results and explains unavailable canonical review rather than inventing balances", () => {
  const { rerender } = render(
    <PaydayView
      view={estimate()}
      incomeStreams={incomeStreams}
      selectedIncomeStreamId="job-b"
      {...actions()}
    />,
  );
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.getByText(/loaded estimate belongs to another income source/)).toBeInTheDocument();
  rerender(
    <PaydayView
      view={{
        schedule: estimate().schedule,
        projection: {
          status: "unavailable",
          reasons: [
            { code: "actual_review_required", evidenceId: "tx-1" },
            { code: "balance_basis_unavailable", evidenceId: "cash" },
          ],
        },
      }}
      incomeStreams={incomeStreams}
      selectedIncomeStreamId="job-b"
      {...actions()}
    />,
  );
  expect(screen.getByText(/explicit balance-reflection review/)).toBeInTheDocument();
  expect(screen.getByText(/balance statement is missing/)).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it("shows an explicit zero protected floor and returns to the first movement page when selection clears", async () => {
  const view = estimate();
  if (view.projection.status !== "estimated") throw new Error("Expected estimate fixture");
  view.projection.protectedFloor = {
    status: "confirmed",
    amountMinorUnits: 0,
    lowestEndOfDayMarginMinorUnits: 10000,
    belowFloorAtEndOfDay: false,
    sourceRevision: "floor:1",
  };
  view.projection.lowestEndOfDayBalance.basis = "opening";
  const callbacks = actions();
  render(
    <PaydayView
      view={view}
      incomeStreams={incomeStreams}
      selectedIncomeStreamId="job-a"
      {...callbacks}
    />,
  );
  expect(screen.getByText(/User-confirmed floor \$0.00/)).toHaveTextContent(
    "not an intraday affordability guarantee",
  );
  expect(screen.getByText(/Opening statement/)).not.toBeVisible();
  fireEvent.click(screen.getByText("How this estimate works"));
  expect(screen.getByText(/Opening statement/)).toBeVisible();
  fireEvent.click(screen.getByText("Daily movements"));
  fireEvent.click(screen.getByRole("button", { name: "Next cycle movements" }));
  fireEvent.click(screen.getByRole("button", { name: "Previous cycle movements" }));
  expect(screen.getByText("Cycle movement page 1 of 2")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Next cycle movements" }));
  fireEvent.keyDown(screen.getByRole("button", { name: "Income stream defining this cycle" }), {
    key: "ArrowDown",
  });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "Choose an income stream" }));
  expect(callbacks.onIncomeStreamChange).toHaveBeenCalledWith(null);
  expect(screen.getByText("Cycle movement page 1 of 2")).toBeVisible();
});

it("distinguishes a selected but unloaded cycle and supplies honest fallback for unfamiliar evidence reasons", () => {
  const { rerender } = render(
    <PaydayView
      view={null}
      incomeStreams={incomeStreams}
      selectedIncomeStreamId="job-a"
      {...actions()}
    />,
  );
  expect(screen.getByText(/Cycle evidence has not been loaded/)).toBeVisible();
  const view = estimate();
  view.projection = {
    status: "unavailable",
    reasons: [{ code: "invalid_scope", evidenceId: null }],
  };
  view.schedule.unavailableSources = [
    { source: { kind: "income", id: "job-a" }, reason: "unconfirmed_schedule" },
  ];
  rerender(
    <PaydayView
      view={view}
      incomeStreams={incomeStreams}
      selectedIncomeStreamId="job-a"
      {...actions()}
    />,
  );
  expect(screen.getByRole("list", { name: "Unavailable cycle evidence" })).toHaveTextContent(
    "incomplete or inconsistent",
  );
  expect(
    screen.getByText(/Some recurring sources have unavailable dates or amounts/),
  ).toBeVisible();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it("separates a same-day floor breach from the closing balance and overdraft", () => {
  const view = estimate();
  if (view.projection.status !== "estimated") throw new Error("Expected estimate fixture");
  view.schedule.to = "2026-10-01";
  Object.assign(view.projection, {
    endLocalDate: "2026-10-01",
    expectedEndPaydayIncomeMinorUnits: 20000,
    openingBalanceMinorUnits: 50000,
    endingBalanceMinorUnits: 25000,
    lowestIntradayBalance: { amountMinorUnits: 5000, localDate: "2026-10-01" },
    firstOverdraftLocalDate: null,
    lowestEndOfDayBalance: {
      amountMinorUnits: 25000,
      localDate: "2026-10-01",
      basis: "end_of_day",
    },
    protectedFloor: {
      status: "confirmed",
      amountMinorUnits: 10000,
      sourceRevision: "floor:1",
      lowestIntradayMarginMinorUnits: -5000,
      firstBelowFloorLocalDate: "2026-10-01",
      lowestEndOfDayMarginMinorUnits: 15000,
      belowFloorAtEndOfDay: false,
    },
    days: [
      {
        localDate: "2026-10-01",
        expectedIncomingMinorUnits: 20000,
        expectedOutgoingMinorUnits: 45000,
        unreflectedActualNetMinorUnits: 0,
        estimatedIntradayLowMinorUnits: 5000,
        estimatedEndOfDayBalanceMinorUnits: 25000,
        events: [],
      },
    ],
  });
  render(
    <PaydayView
      view={view}
      incomeStreams={incomeStreams}
      selectedIncomeStreamId="job-a"
      {...actions()}
    />,
  );
  expect(screen.getByText(/Estimated intraday low \$50.00 on 2026-10-01/)).toBeVisible();
  expect(screen.getByText(/Protection gap \$50.00/)).toHaveTextContent("First breach: 2026-10-01");
  expect(screen.getByText("No estimated overdraft.")).toBeVisible();
  expect(screen.getByText(/\$250.00 estimated balance on/)).toBeVisible();
  fireEvent.click(screen.getByText("Daily movements"));
  const table = screen.getByRole("table", { name: "Estimated cycle movements" });
  expect(
    within(table).getByRole("columnheader", {
      name: "Balance adjustments, including pending reserves",
    }),
  ).toBeVisible();
  expect(within(table).getByRole("columnheader", { name: "Estimated intraday low" })).toBeVisible();
  for (const amount of ["$200.00", "$450.00", "$50.00", "$250.00"])
    expect(within(table).getByRole("cell", { name: amount })).toBeVisible();
  fireEvent.click(screen.getByText("How this estimate works"));
  expect(screen.getByText(/ambiguous order are estimated debit-first/)).toBeVisible();
  expect(
    screen.queryByText(/intraday order and any intraday low are unknown/),
  ).not.toBeInTheDocument();
});
