// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import type { RitualState, RitualStep } from "@personal-os/domain";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { createAppQueryClient } from "../../lib/query-client.js";
import { DueRitualCard } from "./due-ritual-card.js";

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  finance: vi.fn(),
  today: vi.fn(),
}));
vi.mock("../../api.js", () => ({
  api: {
    getMe: async () => ({ displayName: "Alex Morgan" }),
    getCurrentRitual: mocks.read,
    saveRitualResponse: vi.fn(),
    recordRitualAction: vi.fn(),
    getFinanceGlance: mocks.finance,
    getTodayGlance: mocks.today,
  },
}));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), dismiss: vi.fn(), loading: vi.fn(), success: vi.fn() },
  Toaster: () => null,
}));

function state(steps: RitualStep[]): RitualState {
  const now = Date.now();
  const definition = {
    id: "morning",
    owner: "today" as const,
    template: "morning" as const,
    title: "Good morning",
    enabled: true,
    trigger: "schedule" as const,
    eventKind: null,
    time: "06:00",
    windowEnds: "next_ritual" as const,
    notify: true,
    liveActivity: true,
    timeZone: "UTC",
    revision: 1,
    enabledAt: new Date(now - 86400000).toISOString(),
    steps,
  };
  return {
    definitions: [definition],
    current: {
      id: "today",
      ritualId: definition.id,
      definitionRevision: 1,
      scheduledLocalDate: new Date(now).toISOString().slice(0, 10),
      timeZone: "UTC",
      dueAt: new Date(now - 1000).toISOString(),
      expiresAt: new Date(now + 3600000).toISOString(),
      definition,
      status: "pending",
      revision: 1,
      settledAt: null,
      responses: [],
      actions: [],
    },
    serverNow: new Date(now).toISOString(),
    streakCount: 0,
    syncStatus: "saved",
  };
}

function setup() {
  return render(
    <QueryClientProvider client={createAppQueryClient({ queries: { retry: false } })}>
      <MemoryRouter>
        <main>
          <DueRitualCard userId="owner" onSettled={() => {}} />
          <button type="button">Elsewhere</button>
        </main>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("loads Show and Decide steps from the Finance and Today glances", async () => {
  mocks.read.mockResolvedValue(
    state([
      {
        id: "glance",
        label: "Left to spend",
        kind: "checkbox",
        type: "show",
        source: "finances.left_to_spend",
      },
      {
        id: "needs",
        label: "Anything that needs you",
        kind: "checkbox",
        type: "decide",
        source: "today.needs_you",
      },
    ]),
  );
  mocks.finance.mockResolvedValue({
    headline: "You’re okay",
    reason: null,
    currencyCode: "USD",
    leftToSpend: { amountCents: 42000, untilDate: "2026-12-15" },
    nextBill: null,
    openQuestions: 0,
  });
  mocks.today.mockResolvedValue({
    verdict: { kind: "clear", count: 0, lastCheckedAt: null, uncheckedWorkspace: null },
    needsYou: [],
    checklist: [],
    nextEvent: null,
    money: null,
    timeZone: "UTC",
  });
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Start Good morning" }));
  expect(await screen.findByText("$420.00 left to spend")).toBeInTheDocument();
  expect(await screen.findByText("Nothing needs you")).toBeInTheDocument();
  expect(mocks.finance).toHaveBeenCalledOnce();
  expect(mocks.today).toHaveBeenCalledOnce();
});

it("describes a ritual with no steps without dividing by zero", async () => {
  mocks.read.mockResolvedValue(state([]));
  setup();
  const card = await screen.findByRole("region", { name: "Good morning" });
  expect(card).toHaveTextContent("0 steps · about two minutes");
  const button = screen.getByRole("button", { name: "Start Good morning" });
  button.focus();
  fireEvent.blur(button, { relatedTarget: screen.getByRole("button", { name: "Elsewhere" }) });
  fireEvent.blur(button, { relatedTarget: null });
  expect(card).toBeInTheDocument();
});

it("ignores the Sonner Retry after the card has left the page", async () => {
  mocks.read.mockRejectedValue(new Error("offline"));
  const view = setup();
  await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
  const retry = vi.mocked(toast.error).mock.calls[0]?.[1]?.action as unknown as {
    onClick: () => void;
  };
  const reads = mocks.read.mock.calls.length;
  view.unmount();
  await act(async () => retry.onClick());
  expect(mocks.read).toHaveBeenCalledTimes(reads);
});
