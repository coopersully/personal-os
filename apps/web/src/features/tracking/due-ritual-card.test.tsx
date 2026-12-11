// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type { RitualState } from "@personal-os/domain";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { createAppQueryClient } from "../../lib/query-client.js";
import { DueRitualCard } from "./due-ritual-card.js";

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  response: vi.fn(),
  action: vi.fn(),
}));
vi.mock("../../api.js", () => ({
  api: {
    getMe: async () => ({ displayName: "Alex Morgan" }),
    getCurrentRitual: mocks.read,
    saveRitualResponse: mocks.response,
    recordRitualAction: mocks.action,
  },
}));
vi.mock("sonner", () => ({
  toast: { error: vi.fn(), dismiss: vi.fn(), loading: vi.fn(), success: vi.fn() },
  Toaster: () => null,
}));
function state(): RitualState {
  const now = Date.now();
  const definition = {
    id: "morning",
    kind: "morning" as const,
    title: "Good morning",
    enabled: true,
    time: "06:00",
    timeZone: "UTC",
    revision: 1,
    enabledAt: new Date(now - 86400000).toISOString(),
    steps: [{ id: "water", label: "Drink water", kind: "checkbox" as const }],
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
      snoozedUntil: null,
      settledAt: null,
      responses: [],
      actions: [],
    },
    serverNow: new Date(now).toISOString(),
    snoozeCount: 0,
    streakCount: 3,
    syncStatus: "saved",
  };
}
async function openRitual() {
  fireEvent.click(await screen.findByRole("button", { name: "Open morning ritual" }));
  return screen.findByRole("checkbox", { name: "Drink water" });
}
beforeEach(() => {
  localStorage.clear();
});
function setup() {
  const client = createAppQueryClient({ queries: { retry: false } });
  const view = render(
    <QueryClientProvider client={client}>
      <main>
        <h1 tabIndex={-1}>Today</h1>
        <DueRitualCard
          userId="owner"
          onSettled={() => screen.getByRole("heading", { name: "Today" }).focus()}
        />
        <label>
          Existing draft
          <input defaultValue="Keep this draft" />
        </label>
      </main>
    </QueryClientProvider>,
  );
  return { ...view, client };
}
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});
it("is a card in the page that never floats and opens its steps in place", async () => {
  mocks.read.mockResolvedValue({
    ...state(),
    completionWeek: [{ date: "2026-12-08", status: "missed" }],
  });
  setup();
  const open = await screen.findByRole("button", { name: "Open morning ritual" });
  const card = screen.getByRole("region", { name: "Morning ritual" });
  expect(screen.getByRole("heading", { name: "Your morning ritual is ready" })).toBeInTheDocument();
  expect(card).toHaveTextContent("0 of 1 steps done");
  expect(screen.getByText("3-day morning streak")).toBeInTheDocument();
  // Nothing floats on the web: no dialog, no full-viewport surface, no focus trap, no anchors.
  expect(card.previousElementSibling).toBe(screen.getByRole("heading", { name: "Today" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(
    document.querySelector(
      ".ritual-fullscreen, .ritual-surface, .ritual-ready-card, [data-anchor]",
    ),
  ).toBeNull();
  expect(document.querySelector('[aria-modal="true"]')).toBeNull();
  const draft = screen.getByLabelText("Existing draft");
  fireEvent.change(draft, { target: { value: "Still editable" } });
  expect(draft).toHaveValue("Still editable");

  fireEvent.click(open);
  expect(await screen.findByRole("checkbox", { name: "Drink water" })).toBeInTheDocument();
  expect(card).toContainElement(screen.getByRole("checkbox", { name: "Drink water" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "3-day morning streak" })).toBeInTheDocument();
  // The streak is a quiet number: no seven-day strip and no warnings.
  expect(screen.queryByRole("region", { name: "Past 7 ritual days" })).not.toBeInTheDocument();
  expect(card).not.toHaveTextContent(/in a row|last 3 days|\blose\b|missed/i);
  expect(screen.queryByRole("button", { name: "Snooze" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(await screen.findByRole("button", { name: "Open morning ritual" })).toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: "Drink water" })).not.toBeInTheDocument();
  expect(mocks.action).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Existing draft")).toHaveValue("Still editable");
});
it("saves real answers and completes the same occurrence in place", async () => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  const answered = {
    ...initial,
    current: {
      ...initial.current!,
      revision: 2,
      responses: [
        {
          id: "answer",
          requestId: "answer",
          stepId: "water",
          value: true,
          submitted: true,
          observedAt: initial.serverNow,
          recordedAt: initial.serverNow,
        },
      ],
    },
  };
  mocks.response.mockResolvedValue(answered);
  mocks.action.mockResolvedValue({
    outcome: "applied",
    state: { ...answered, current: { ...answered.current!, status: "completed", revision: 3 } },
  });
  const { client } = setup();
  fireEvent.click(await openRitual());
  await waitFor(() => expect(screen.getByRole("button", { name: "Done" })).toBeEnabled());
  expect(mocks.response).toHaveBeenCalledWith(
    "today",
    "water",
    expect.objectContaining({ expectedRevision: 1, value: true, submitted: true }),
  );
  const done = screen.getByRole("button", { name: "Done" });
  done.focus();
  fireEvent.click(done);
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Morning ritual" })).not.toBeInTheDocument(),
  );
  expect(mocks.action).toHaveBeenCalledWith(
    "today",
    expect.objectContaining({ kind: "complete", expectedRevision: 2 }),
  );
  // Focus moves to a stable Today target instead of the document body.
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Today" })),
  );
  expect(screen.getByLabelText("Existing draft")).toHaveValue("Keep this draft");
  expect(client.getQueryData(["ritual-current", "owner"])).toEqual(
    expect.objectContaining({
      state: expect.objectContaining({ current: expect.objectContaining({ status: "completed" }) }),
    }),
  );
});
it("does not show before due, after completion, or while snoozed elsewhere", async () => {
  const initial = state();
  mocks.read.mockResolvedValue({
    ...initial,
    current: { ...initial.current!, snoozedUntil: new Date(Date.now() + 600000).toISOString() },
  });
  const { client } = setup();
  await waitFor(() => expect(mocks.read).toHaveBeenCalledOnce());
  expect(screen.queryByRole("region", { name: "Morning ritual" })).not.toBeInTheDocument();
  mocks.read.mockResolvedValue({
    ...initial,
    current: { ...initial.current!, status: "completed" },
  });
  await act(async () => {
    await client.refetchQueries({ queryKey: ["ritual-current", "owner"] });
  });
  expect(screen.queryByRole("region", { name: "Morning ritual" })).not.toBeInTheDocument();
});
it("skips with one tap and no dialog, then confirms through Sonner", async () => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  mocks.action.mockResolvedValue({
    outcome: "applied",
    state: { ...initial, current: { ...initial.current!, status: "skipped", revision: 2 } },
  });
  setup();
  const skip = await screen.findByRole("button", { name: "Skip for Today" });
  skip.focus();
  fireEvent.click(skip);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  await waitFor(() =>
    expect(mocks.action).toHaveBeenCalledWith(
      "today",
      expect.objectContaining({ kind: "skip", expectedRevision: 1 }),
    ),
  );
  expect(mocks.action).toHaveBeenCalledTimes(1);
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith("Skipped today’s morning ritual", expect.anything()),
  );
  // The ritual API has no un-skip, so the result offers no Undo.
  expect(vi.mocked(toast.success).mock.calls[0]?.[1]).not.toHaveProperty("action");
  expect(toast.loading).toHaveBeenCalledWith("Skipping today’s ritual…", expect.anything());
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Morning ritual" })).not.toBeInTheDocument(),
  );
  expect(screen.queryByText(/Skipped today/)).not.toBeInTheDocument();
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Today" })),
  );
});
it("uses the queued skip copy when the skip waits to sync", async () => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  mocks.action.mockResolvedValue({
    outcome: "applied",
    state: {
      ...initial,
      syncStatus: "queued",
      current: { ...initial.current!, status: "skipped", revision: 2 },
    },
  });
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Skip for Today" }));
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(
      "Today’s morning ritual is skipped on this Mac and waiting to sync.",
      expect.anything(),
    ),
  );
});
it("leaves focus alone when the card leaves while focus is elsewhere", async () => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  setup();
  await screen.findByRole("button", { name: "Open morning ritual" });
  const draft = screen.getByLabelText("Existing draft");
  draft.focus();
  mocks.read.mockResolvedValue({
    ...initial,
    current: { ...initial.current!, status: "completed" },
  });
  fireEvent.focus(window);
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Morning ritual" })).not.toBeInTheDocument(),
  );
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(document.activeElement).toBe(draft);
});
it("reports a failed or conflicting skip through Sonner and keeps the card", async () => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  mocks.action.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({
    outcome: "conflict",
    state: initial,
  });
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Skip for Today" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("skip this ritual"),
      expect.anything(),
    ),
  );
  expect(screen.getByRole("region", { name: "Morning ritual" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Skip for Today" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "This ritual changed. Please try again.",
      expect.anything(),
    ),
  );
  expect(toast.success).not.toHaveBeenCalled();
});
it("skips from the opened steps with one tap", async () => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  mocks.action.mockResolvedValue({
    outcome: "applied",
    state: { ...initial, current: { ...initial.current!, status: "skipped", revision: 2 } },
  });
  setup();
  await openRitual();
  const skip = screen.getByRole("button", { name: "Skip for Today" });
  skip.focus();
  fireEvent.click(skip);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await waitFor(() =>
    expect(mocks.action).toHaveBeenCalledWith("today", expect.objectContaining({ kind: "skip" })),
  );
  // One toast id goes from loading to the confirmed outcome, with the same copy as the card.
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith("Skipped today’s morning ritual", expect.anything()),
  );
  const loadingId = vi.mocked(toast.loading).mock.calls[0]?.[1]?.id;
  expect(vi.mocked(toast.loading).mock.calls[0]?.[0]).toBe("Skipping today’s ritual…");
  expect(vi.mocked(toast.success).mock.calls[0]?.[1]?.id).toBe(loadingId);
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Today" })),
  );
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Morning ritual" })).not.toBeInTheDocument(),
  );
});
it.each([401, 403])("clears private material on read denial %s", async (status) => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  const { client } = setup();
  await openRitual();
  mocks.read.mockRejectedValue(
    new ApiClientError({ status, code: "unauthorized", message: "Sign in again." }),
  );
  await act(async () => {
    await client.refetchQueries({ queryKey: ["ritual-current", "owner"] });
  });
  await waitFor(() =>
    expect(screen.queryByRole("checkbox", { name: "Drink water" })).not.toBeInTheDocument(),
  );
  expect(screen.queryByText("Your morning ritual is ready")).not.toBeInTheDocument();
});
it("reports read errors through Sonner without blocking the page or repeating polling errors", async () => {
  mocks.read.mockRejectedValue(new Error("offline"));
  const { client } = setup();
  await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
  await act(async () => {
    await client.refetchQueries({ queryKey: ["ritual-current", "owner"] });
  });
  expect(toast.error).toHaveBeenCalledOnce();
  expect(screen.queryByText(/Couldn’t refresh your ritual/)).not.toBeInTheDocument();
  expect(screen.getByLabelText("Existing draft")).toHaveValue("Keep this draft");
});
it("leaves when another client completes the occurrence", async () => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  setup();
  await openRitual();
  mocks.read.mockResolvedValue({
    ...initial,
    current: { ...initial.current!, status: "completed" },
  });
  fireEvent.focus(window);
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Morning ritual" })).not.toBeInTheDocument(),
  );
});
it("retries a failed read from its Sonner action and resumes the ritual", async () => {
  mocks.read.mockRejectedValue(new Error("offline"));
  setup();
  await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
  const feedback = vi.mocked(toast.error).mock.calls[0]?.[1];
  mocks.read.mockResolvedValue(state());
  await act(async () => {
    if (
      feedback?.action &&
      typeof feedback.action === "object" &&
      "onClick" in feedback.action &&
      typeof feedback.action.onClick === "function"
    )
      feedback.action.onClick({} as never);
  });
  await screen.findByRole("button", { name: "Open morning ritual" });
});
it("does not restore private state after an account change while a write is pending", async () => {
  const initial = state();
  initial.current!.definition.steps[0]!.optional = true;
  mocks.read.mockResolvedValueOnce(initial).mockResolvedValue({ ...initial, current: null });
  let resolve: (value: { outcome: string; state: RitualState }) => void = () => {};
  mocks.action.mockImplementationOnce(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const { client, rerender } = setup();
  await openRitual();
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
  rerender(
    <QueryClientProvider client={client}>
      <DueRitualCard key="other" userId="other" />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(mocks.read).toHaveBeenCalledTimes(2));
  await act(async () => {
    resolve({ outcome: "applied", state: initial });
  });
  expect(screen.queryByText("Your morning ritual is ready")).not.toBeInTheDocument();
  expect(client.getQueryData(["ritual-current", "owner"])).toBeUndefined();
});
it("names the evening ritual by its product name", async () => {
  const initial = state();
  mocks.read.mockResolvedValue({
    ...initial,
    streakCount: 0,
    current: {
      ...initial.current!,
      definition: { ...initial.current!.definition, kind: "night" },
    },
  });
  setup();
  expect(await screen.findByRole("button", { name: "Open evening ritual" })).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Evening ritual" })).toBeInTheDocument();
  expect(screen.queryByText(/streak/)).not.toBeInTheDocument();
});
it("still settles focus when focus fell from the card to the page while a skip saved", async () => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  let finish: (value: unknown) => void = () => {};
  mocks.action.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  setup();
  const open = await screen.findByRole("button", { name: "Open morning ritual" });
  open.focus();
  fireEvent.click(screen.getByRole("button", { name: "Skip for Today" }));
  await waitFor(() => expect(mocks.action).toHaveBeenCalledOnce());
  // Focus leaves the card for the page itself rather than another control.
  open.blur();
  expect(document.activeElement).toBe(document.body);
  finish({
    outcome: "applied",
    state: { ...initial, current: { ...initial.current!, status: "skipped", revision: 2 } },
  });
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Morning ritual" })).not.toBeInTheDocument(),
  );
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Today" })),
  );
});
it("shows an empty ritual as zero steps without dividing by zero", async () => {
  const initial = state();
  mocks.read.mockResolvedValue({
    ...initial,
    current: {
      ...initial.current!,
      definition: { ...initial.current!.definition, steps: [] },
    },
  });
  setup();
  await screen.findByRole("button", { name: "Open morning ritual" });
  const card = screen.getByRole("region", { name: "Morning ritual" });
  expect(card).toHaveTextContent("0 of 0 steps done");
  expect(card.querySelector('[data-slot="progress-indicator"]')).toHaveStyle({
    transform: "translateX(-100%)",
  });
});
