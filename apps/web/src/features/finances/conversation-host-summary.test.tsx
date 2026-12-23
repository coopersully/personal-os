// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { FinanceConversationReadiness } from "@personal-os/domain";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { FinanceConversationHostSummary, FinanceHostRunSummary } from "./conversation-host-summary";

afterEach(cleanup);

type Host = NonNullable<FinanceConversationReadiness["host"]>;

const baseHost: Host = {
  scheduleId: "schedule-a",
  connectionId: "connection-a",
  label: "Evening Codex",
  trigger: {
    type: "recurring",
    recurrence: { type: "interval", everyMinutes: 30, timeZone: "UTC" },
  },
  nextExpectedAt: null,
  latestRun: null,
};

function show(node: React.ReactNode) {
  return render(<MemoryRouter>{node}</MemoryRouter>);
}

it("renders nothing without a selected host", () => {
  const { container } = show(<FinanceConversationHostSummary host={undefined} />);
  expect(container).toBeEmptyDOMElement();
});

it("describes a recurring host with its next start in the host time zone", () => {
  show(
    <FinanceConversationHostSummary
      host={{ ...baseHost, nextExpectedAt: "2026-10-27T12:00:00Z" }}
    />,
  );
  expect(screen.getByText("Chat host: Evening Codex")).toBeVisible();
  expect(screen.getByText("Every 30 minutes · UTC")).toBeVisible();
  expect(screen.getByText(/Next expected start:/)).toHaveTextContent("UTC");
  expect(
    screen.getByText("No bookkeeping run recorded for this host.", { exact: false }),
  ).toBeVisible();
  expect(screen.queryByText(/Latest chat reply/)).not.toBeInTheDocument();
});

it("describes an event host with an unknown schedule and the latest chat reply", () => {
  show(
    <FinanceConversationHostSummary
      host={{
        ...baseHost,
        trigger: { type: "event", expectedMaximumLatencyMinutes: 5 },
        nextExpectedAt: "2026-10-27T12:00:00Z",
        latestChatReplyAt: "2026-10-26T09:00:00Z",
      }}
    />,
  );
  expect(screen.getByText("Event-based · next run unknown")).toBeVisible();
  expect(screen.getByText(/Next expected start:/)).toBeVisible();
  expect(screen.getByText(/Latest chat reply:/)).toBeVisible();
});

it("explains a failed run and its failure message", () => {
  show(
    <FinanceHostRunSummary
      run={{
        id: "run-a",
        status: "failed_terminal",
        updatedAt: "2026-10-26T12:00:00Z",
        failureMessage: "The host lost access to the ledger.",
      }}
    />,
  );
  expect(screen.getByText(/Latest bookkeeping run: failed/)).toBeVisible();
  expect(screen.getByText("The host lost access to the ledger.")).toBeVisible();
  expect(screen.getByText("Review host setup before relying on another run.")).toBeVisible();
  expect(screen.getByRole("link", { name: "View Activity" })).toHaveAttribute(
    "href",
    "/finances/activity",
  );
});

it("keeps a completed run free of recovery guidance", () => {
  show(
    <FinanceHostRunSummary
      run={{ id: "run-b", status: "completed", updatedAt: "2026-10-26T12:00:00Z" }}
    />,
  );
  expect(screen.getByText(/Latest bookkeeping run: completed/)).toBeVisible();
  expect(screen.queryByText(/Review host setup/)).not.toBeInTheDocument();
});

it("says a run that closed unchecked is not waiting for answers", () => {
  show(
    <FinanceHostRunSummary
      run={{
        id: "run-c",
        status: "completed_with_questions",
        updatedAt: "2026-10-26T12:00:00Z",
        failureMessage: "No agent finished checking the evidence in time.",
      }}
    />,
  );
  expect(screen.getByText(/Latest bookkeeping run: closed without changes/)).toBeVisible();
  expect(screen.queryByText(/waiting for your answers/)).not.toBeInTheDocument();
});
