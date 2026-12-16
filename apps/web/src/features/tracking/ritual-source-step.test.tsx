// @vitest-environment jsdom

import type { FinanceGlance, RitualState, TodayGlance } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { RitualChecklist } from "./ritual-overlay.js";

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), loading: vi.fn(), success: vi.fn(), dismiss: vi.fn() },
  Toaster: () => null,
}));
afterEach(cleanup);

const today = {
  verdict: { kind: "needs_you", count: 1, lastCheckedAt: null, uncheckedWorkspace: null },
  needsYou: [
    {
      id: "n1",
      title: "Reply to Dana",
      context: "Waiting 2 days",
      path: "/mail/1",
    },
  ],
  checklist: [],
  nextEvent: null,
  money: null,
  timeZone: "UTC",
} as unknown as TodayGlance;
const finance = {
  headline: "You’re okay",
  reason: null,
  currencyCode: "USD",
  leftToSpend: { amountCents: 42000, untilDate: "2026-12-15" },
  nextBill: null,
  openQuestions: 0,
} as unknown as FinanceGlance;

const state = {
  current: {
    id: "occ",
    revision: 1,
    status: "pending",
    definition: {
      owner: "today",
      template: "morning",
      time: "07:30",
      title: "Morning check-in",
      steps: [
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
        { id: "good", label: "One good thing", kind: "short_text", optional: true },
      ],
    },
    responses: [],
  },
  syncStatus: "saved",
} as unknown as RitualState;

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>,
  );
}

it("shows one decision per source row with its question and ranking reason", async () => {
  const decision = {
    ...today.needsYou[0],
    id: "decision:calendar:1",
    workspace: "calendar",
    title: "Team call",
    context: "Move to noon?",
    reason: "Another call overlaps",
    path: "/reviews",
    action: "yes_no",
  } as TodayGlance["needsYou"][number];
  const ranked = { ...today, decisions: [decision], needsYou: [...today.needsYou, decision] };
  const load = vi.fn(async (reads: "today" | "finance") => (reads === "today" ? ranked : finance));
  wrap(<RitualChecklist state={state} saveResponse={vi.fn()} act={vi.fn()} loadSource={load} />);
  const link = await screen.findByRole("link", { name: /Team call/ });
  expect(link.getAttribute("href")).toBe("/reviews");
  expect(link.textContent).toContain("calendar · Move to noon? · Another call overlaps");
  expect(screen.getAllByText("Team call")).toHaveLength(1);
});

it("shows a live source and records Done for a Decide step", async () => {
  const load = vi.fn(async (reads: "today" | "finance") => (reads === "today" ? today : finance));
  const saveResponse = vi.fn(async () => state);
  wrap(
    <RitualChecklist state={state} saveResponse={saveResponse} act={vi.fn()} loadSource={load} />,
  );
  expect(await screen.findByText("$420.00 left to spend")).toBeTruthy();
  expect(screen.getByRole("link", { name: /Reply to Dana/ }).getAttribute("href")).toBe("/mail/1");
  expect(load).toHaveBeenCalledWith("finance");
  expect(load).toHaveBeenCalledWith("today");
  fireEvent.click(screen.getByRole("button", { name: "Done deciding" }));
  await waitFor(() =>
    expect(saveResponse).toHaveBeenCalledWith(
      "needs",
      expect.objectContaining({ value: true, submitted: true }),
    ),
  );
});

it("points to nohmi when no loader is given and says when a source is empty or fails", async () => {
  const { unmount } = wrap(<RitualChecklist state={state} saveResponse={vi.fn()} act={vi.fn()} />);
  expect(screen.getAllByText("Open nohmi to see this step.")).toHaveLength(2);
  unmount();
  wrap(
    <RitualChecklist
      state={state}
      saveResponse={vi.fn()}
      act={vi.fn()}
      loadSource={async (reads) => {
        if (reads === "finance") throw new Error("down");
        return { ...today, needsYou: [] };
      }}
    />,
  );
  expect(await screen.findByText("Couldn’t load this right now.")).toBeTruthy();
  expect(await screen.findByText("Nothing needs you")).toBeTruthy();
});

it("lists items without a destination as text and marks a finished decision", async () => {
  const decided = {
    ...state,
    current: {
      ...state.current!,
      responses: [
        {
          id: "r1",
          requestId: "r1",
          stepId: "needs",
          value: true,
          submitted: true,
          observedAt: "2026-12-15T07:31:00Z",
          recordedAt: "2026-12-15T07:31:00Z",
        },
      ],
    },
  } as unknown as RitualState;
  wrap(
    <RitualChecklist
      state={decided}
      saveResponse={vi.fn()}
      act={vi.fn()}
      loadSource={async (reads) =>
        reads === "today"
          ? ({
              ...today,
              needsYou: [{ id: "n2", title: "Sign the lease", context: null, path: null }],
            } as unknown as TodayGlance)
          : finance
      }
    />,
  );
  expect(await screen.findByText("Sign the lease")).toBeTruthy();
  expect(screen.queryByRole("link", { name: /Sign the lease/ })).toBeNull();
  const button = screen.getByRole("button", { name: "Decided" }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
});
