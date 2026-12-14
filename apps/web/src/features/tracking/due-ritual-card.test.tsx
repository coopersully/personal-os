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
      settledAt: null,
      responses: [],
      actions: [],
    },
    serverNow: new Date(now).toISOString(),
    streakCount: 3,
    syncStatus: "saved",
  };
}
async function openRitual() {
  fireEvent.click(await screen.findByRole("button", { name: "Start Good morning" }));
  return screen.findByRole("checkbox", { name: "Drink water" });
}
beforeEach(() => {
  localStorage.clear();
});
function setup(externalHeading = false) {
  const client = createAppQueryClient({ queries: { retry: false } });
  const view = render(
    <QueryClientProvider client={client}>
      <main>
        <h1 tabIndex={-1}>Today</h1>
        <DueRitualCard
          externalHeading={externalHeading}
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
it("places the Mac ritual heading outside the card while its checklist is open", async () => {
  mocks.read.mockResolvedValue(state());
  setup(true);
  const title = await screen.findByRole("heading", { name: "Good morning" });
  expect(title.closest("[data-slot=card]")).toBeNull();
  expect(title.closest("header")?.nextElementSibling).toContainElement(
    screen.getByRole("button", { name: "Start Good morning" }),
  );
  await openRitual();
  expect(screen.getByRole("heading", { name: "Good morning" })).toBe(title);
  expect(title).toBeVisible();
});
it("is a card in the page that never floats and opens its steps in place", async () => {
  mocks.read.mockResolvedValue(state());
  setup();
  const open = await screen.findByRole("button", { name: "Start Good morning" });
  const card = screen.getByRole("region", { name: "Good morning" });
  expect(screen.getByRole("heading", { name: "Good morning" })).toBeInTheDocument();
  expect(card).toHaveTextContent("Ritual · Today");
  expect(card).toHaveTextContent("1 step · about two minutes");
  expect(open).toHaveTextContent("Start");
  expect(card).toHaveAttribute("data-ritual-kind", "morning");
  expect(screen.getByText("3-day streak")).toBeInTheDocument();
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
  expect(screen.getByRole("button", { name: "3-day Good morning streak" })).toBeInTheDocument();
  // The streak is a quiet number: no seven-day strip and no warnings.
  expect(screen.queryByRole("region", { name: "Past 7 ritual days" })).not.toBeInTheDocument();
  expect(card).not.toHaveTextContent(/in a row|last 3 days|\blose\b|missed/i);
  expect(screen.queryByRole("button", { name: "Snooze" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(await screen.findByRole("button", { name: "Start Good morning" })).toBeInTheDocument();
  expect(screen.queryByRole("checkbox", { name: "Drink water" })).not.toBeInTheDocument();
  expect(mocks.action).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Existing draft")).toHaveValue("Still editable");
});
it("finishes by itself after the last step is answered, with no Done button", async () => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  const answered: RitualState = {
    ...initial,
    current: {
      ...initial.current!,
      // The server completes a ritual once its last step is answered.
      status: "completed",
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
  const { client } = setup();
  const checkbox = await openRitual();
  expect(screen.queryByRole("button", { name: "Done" })).not.toBeInTheDocument();
  expect(screen.getByText("1 left · finishes after the last step")).toBeInTheDocument();
  checkbox.focus();
  fireEvent.click(checkbox);
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Good morning" })).not.toBeInTheDocument(),
  );
  expect(mocks.response).toHaveBeenCalledWith(
    "today",
    "water",
    expect.objectContaining({ expectedRevision: 1, value: true, submitted: true }),
  );
  expect(mocks.action).not.toHaveBeenCalled();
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
it("completes explicitly with Done when optional steps remain", async () => {
  const initial = state();
  initial.current!.definition.steps.push({
    id: "stretch",
    label: "Stretch",
    kind: "checkbox",
    optional: true,
  });
  mocks.read.mockResolvedValue(initial);
  const answered: RitualState = {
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
  setup();
  fireEvent.click(await openRitual());
  await waitFor(() => expect(screen.getByRole("button", { name: "Done" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.click(await screen.findByRole("button", { name: "Done" }));
  await waitFor(() =>
    expect(mocks.action).toHaveBeenCalledWith(
      "today",
      expect.objectContaining({ kind: "complete", expectedRevision: 2 }),
    ),
  );
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Good morning" })).not.toBeInTheDocument(),
  );
});
it("does not show before due or after completion", async () => {
  const initial = state();
  mocks.read.mockResolvedValue({
    ...initial,
    current: { ...initial.current!, dueAt: new Date(Date.now() + 600000).toISOString() },
  });
  const { client } = setup();
  await waitFor(() => expect(mocks.read).toHaveBeenCalledOnce());
  expect(screen.queryByRole("region", { name: "Good morning" })).not.toBeInTheDocument();
  mocks.read.mockResolvedValue({
    ...initial,
    current: { ...initial.current!, status: "completed" },
  });
  await act(async () => {
    await client.refetchQueries({ queryKey: ["ritual-current", "owner"] });
  });
  expect(screen.queryByRole("region", { name: "Good morning" })).not.toBeInTheDocument();
});
it("skips with one tap and no dialog, then confirms through Sonner", async () => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  mocks.action.mockResolvedValue({
    outcome: "applied",
    state: { ...initial, current: { ...initial.current!, status: "skipped", revision: 2 } },
  });
  setup();
  const skip = await screen.findByRole("button", { name: "Skip" });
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
    expect(toast.success).toHaveBeenCalledWith("Skipped Good morning", expect.anything()),
  );
  // The result offers a ten-second Undo on the same toast.
  const options = vi.mocked(toast.success).mock.calls[0]?.[1];
  expect(options).toEqual(
    expect.objectContaining({
      id: vi.mocked(toast.loading).mock.calls[0]?.[1]?.id,
      duration: 10_000,
      action: expect.objectContaining({ label: "Undo" }),
    }),
  );
  expect(toast.loading).toHaveBeenCalledWith("Skipping today’s ritual…", expect.anything());
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Good morning" })).not.toBeInTheDocument(),
  );
  expect(screen.queryByText(/Skipped Good morning/)).not.toBeInTheDocument();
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
  fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(
      "Good morning is skipped on this Mac and waiting to sync.",
      expect.anything(),
    ),
  );
  // A skip still waiting to sync cannot be undone yet.
  expect(vi.mocked(toast.success).mock.calls[0]?.[1]).not.toHaveProperty("action");
});
function undoAction() {
  const options = vi.mocked(toast.success).mock.calls[0]?.[1];
  const action = options?.action;
  if (!action || typeof action !== "object" || !("onClick" in action))
    throw new Error("Undo action missing");
  return action as { label: string; onClick: (event: never) => void };
}
it("reopens a skipped ritual from the Sonner Undo with the skipped revision", async () => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  const skipped = { ...initial, current: { ...initial.current!, status: "skipped", revision: 2 } };
  mocks.action.mockResolvedValueOnce({ outcome: "applied", state: skipped }).mockResolvedValueOnce({
    outcome: "applied",
    state: { ...initial, current: { ...initial.current!, status: "pending", revision: 3 } },
  });
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Good morning" })).not.toBeInTheDocument(),
  );
  await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
  // Undo stays pending reads from replacing the reopened state.
  mocks.read.mockResolvedValue({
    ...initial,
    current: { ...initial.current!, status: "pending", revision: 3 },
  });
  const undo = undoAction();
  expect(undo.label).toBe("Undo");
  const toastId = vi.mocked(toast.success).mock.calls[0]?.[1]?.id;
  await act(async () => undo.onClick({} as never));
  await waitFor(() =>
    expect(mocks.action).toHaveBeenLastCalledWith(
      "today",
      expect.objectContaining({ kind: "undo_skip", expectedRevision: 2 }),
    ),
  );
  expect(toast.loading).toHaveBeenCalledWith("Reopening the ritual…", { id: toastId });
  await waitFor(() =>
    expect(toast.success).toHaveBeenLastCalledWith("Good morning is open again", { id: toastId }),
  );
  expect(await screen.findByRole("region", { name: "Good morning" })).toBeInTheDocument();
  expect(screen.queryByText(/open again|Skipped Good morning/)).not.toBeInTheDocument();
});
it("reports through Sonner when a skip can no longer be reopened", async () => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  const skipped = { ...initial, current: { ...initial.current!, status: "skipped", revision: 2 } };
  mocks.action
    .mockResolvedValueOnce({ outcome: "applied", state: skipped })
    .mockResolvedValueOnce({ outcome: "conflict", state: skipped });
  setup();
  fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
  await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
  const toastId = vi.mocked(toast.success).mock.calls[0]?.[1]?.id;
  await act(async () => undoAction().onClick({} as never));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith("This ritual can no longer be reopened.", {
      id: toastId,
    }),
  );
  expect(screen.queryByText(/can no longer be reopened/)).not.toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Good morning" })).not.toBeInTheDocument();
});
it("leaves focus alone when the card leaves while focus is elsewhere", async () => {
  const initial = state();
  mocks.read.mockResolvedValue(initial);
  setup();
  await screen.findByRole("button", { name: "Start Good morning" });
  const draft = screen.getByLabelText("Existing draft");
  draft.focus();
  mocks.read.mockResolvedValue({
    ...initial,
    current: { ...initial.current!, status: "completed" },
  });
  fireEvent.focus(window);
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Good morning" })).not.toBeInTheDocument(),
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
  fireEvent.click(await screen.findByRole("button", { name: "Skip" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("skip this ritual"),
      expect.anything(),
    ),
  );
  expect(screen.getByRole("region", { name: "Good morning" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Skip" }));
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
  // The opened checklist keeps its longer escape label.
  const skip = screen.getByRole("button", { name: /^Skip$/ });
  skip.focus();
  fireEvent.click(skip);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await waitFor(() =>
    expect(mocks.action).toHaveBeenCalledWith("today", expect.objectContaining({ kind: "skip" })),
  );
  // One toast id goes from loading to the confirmed outcome, with the same copy as the card.
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith("Skipped Good morning", expect.anything()),
  );
  const loadingId = vi.mocked(toast.loading).mock.calls[0]?.[1]?.id;
  expect(vi.mocked(toast.loading).mock.calls[0]?.[0]).toBe("Skipping today’s ritual…");
  expect(vi.mocked(toast.success).mock.calls[0]?.[1]?.id).toBe(loadingId);
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Today" })),
  );
  await waitFor(() =>
    expect(screen.queryByRole("region", { name: "Good morning" })).not.toBeInTheDocument(),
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
  expect(screen.queryByRole("heading", { name: "Good morning" })).not.toBeInTheDocument();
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
    expect(screen.queryByRole("region", { name: "Good morning" })).not.toBeInTheDocument(),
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
  await screen.findByRole("button", { name: "Start Good morning" });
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
  expect(screen.queryByRole("heading", { name: "Good morning" })).not.toBeInTheDocument();
  expect(client.getQueryData(["ritual-current", "owner"])).toBeUndefined();
});
it("names an evening ritual by its title and owner, with evening light", async () => {
  const initial = state();
  mocks.read.mockResolvedValue({
    ...initial,
    streakCount: 0,
    current: {
      ...initial.current!,
      definition: {
        ...initial.current!.definition,
        template: "evening",
        title: "Good evening",
        time: "21:00",
      },
    },
  });
  setup();
  expect(await screen.findByRole("button", { name: "Start Good evening" })).toBeInTheDocument();
  const card = screen.getByRole("region", { name: "Good evening" });
  expect(card).toHaveAttribute("data-ritual-kind", "evening");
  expect(card).toHaveTextContent("Ritual · Today");
  expect(screen.queryByText(/streak/)).not.toBeInTheDocument();
});
it("shows progress and Continue once a ritual has started, with its workspace owner", async () => {
  const initial = state();
  initial.current!.definition.owner = "finances";
  initial.current!.definition.steps.push({ id: "budget", label: "Check budget", kind: "checkbox" });
  initial.current!.responses = [
    {
      id: "answer",
      requestId: "answer",
      stepId: "water",
      value: true,
      submitted: true,
      observedAt: initial.serverNow,
      recordedAt: initial.serverNow,
    },
  ];
  mocks.read.mockResolvedValue(initial);
  setup();
  const start = await screen.findByRole("button", { name: "Start Good morning" });
  expect(start).toHaveTextContent("Continue");
  const card = screen.getByRole("region", { name: "Good morning" });
  expect(card).toHaveTextContent("Ritual · Finances");
  expect(card).toHaveTextContent("1 of 2 steps done");
});
