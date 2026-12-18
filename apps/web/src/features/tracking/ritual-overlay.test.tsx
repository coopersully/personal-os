// @vitest-environment jsdom

import type { RitualState } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import * as ritualBridge from "../desktop/ritual-bridge.js";
import { RitualChecklist, RitualOverlay, ritualSkippedMessage } from "./ritual-overlay.js";
import { RitualReadyCard } from "./ritual-ready-card.js";

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), loading: vi.fn(), success: vi.fn(), dismiss: vi.fn() },
  Toaster: () => null,
}));
beforeEach(() => vi.mocked(toast.error).mockClear());

const state = {
  current: {
    id: "occ",
    revision: 1,
    status: "pending",
    definition: {
      owner: "today",
      template: "morning",
      time: "06:00",
      title: "Good morning",
      steps: [
        { id: "teeth", label: "Brush teeth", kind: "checkbox" },
        { id: "journal", label: "Journal", kind: "short_text" },
      ],
    },
    responses: [],
  },
  syncStatus: "saved",
} as unknown as RitualState;
afterEach(cleanup);
/** The fixture with one optional step, so the ritual keeps an explicit Done button. */
function withOptionalStep(base: RitualState = state): RitualState {
  const current = base.current!;
  return {
    ...base,
    current: {
      ...current,
      definition: {
        ...current.definition,
        steps: [
          ...current.definition.steps,
          { id: "stretch", label: "Stretch", kind: "checkbox", optional: true },
        ],
      },
    },
  };
}
it("keeps minimize and skip beside completion and offers no snooze", () => {
  const minimize = vi.fn();
  render(
    <RitualChecklist
      state={withOptionalStep()}
      saveResponse={vi.fn()}
      act={vi.fn()}
      onMinimize={minimize}
    />,
  );
  const done = screen.getByRole("button", { name: "Done" });
  const footer = done.closest('[data-slot="card-footer"]');
  expect(footer).toContainElement(screen.getByRole("button", { name: "Minimize" }));
  expect(footer).toContainElement(screen.getByRole("button", { name: /^Skip$/ }));
  expect(screen.queryByRole("button", { name: /snooze/i })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Minimize" }));
  expect(minimize).toHaveBeenCalledTimes(1);
});

it("shows no Done button when every step is required, only how many steps remain", () => {
  render(
    <RitualChecklist state={state} saveResponse={vi.fn()} act={vi.fn()} onMinimize={vi.fn()} />,
  );
  expect(screen.queryByRole("button", { name: "Done" })).not.toBeInTheDocument();
  const progress = screen.getByText("2 left · finishes after the last step");
  expect(progress.closest('[data-slot="card-footer"]')).toContainElement(
    screen.getByRole("button", { name: /^Skip$/ }),
  );
});

it("finishes by itself when the last required step is answered", async () => {
  const answered = {
    ...state,
    current: {
      ...state.current!,
      revision: 2,
      responses: [
        { stepId: "journal", value: "Done", submitted: true },
        { stepId: "teeth", value: true, submitted: true },
      ],
    },
  } as RitualState;
  const response = vi.fn().mockResolvedValue({
    ...answered,
    current: { ...answered.current!, status: "completed", revision: 3 },
  });
  const action = vi.fn();
  render(
    <RitualChecklist
      state={
        {
          ...state,
          current: {
            ...state.current!,
            responses: [{ stepId: "journal", value: "Done", submitted: true }],
          },
        } as RitualState
      }
      saveResponse={response}
      act={action}
    />,
  );
  expect(screen.getByText("1 left · finishes after the last step")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "Brush teeth" }));
  expect(await screen.findByRole("heading", { name: "All done." })).toBeInTheDocument();
  expect(action).not.toHaveBeenCalled();
});

it("autosaves text after a short pause", async () => {
  const response = vi.fn().mockImplementation(async (stepId, input) => ({
    ...state,
    current: { ...state.current!, revision: 2, responses: [{ ...input, stepId }] },
  }));
  render(<RitualChecklist state={state} saveResponse={response} act={vi.fn()} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Journal" }), {
    target: { value: "Today" },
  });
  expect(response).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(response).toHaveBeenCalledWith(
      "journal",
      expect.objectContaining({ submitted: true, value: "Today" }),
    ),
  );
  await waitFor(() => expect(screen.getByRole("button", { name: /^Skip$/ })).toBeEnabled());
});

it("keeps unsaved text after failure and enables explicit completion only after all answers save", async () => {
  let current = structuredClone(withOptionalStep());
  const response = vi
    .fn()
    .mockRejectedValueOnce(new Error("Save unavailable"))
    .mockImplementation(async (stepId, input) => {
      current = {
        ...current,
        current: {
          ...current.current!,
          revision: current.current!.revision + 1,
          responses: [...current.current!.responses, { ...input, stepId }],
        },
      };
      return current;
    });
  const action = vi.fn().mockImplementation(async () => ({
    outcome: "applied",
    state: { ...current, current: { ...current.current!, status: "completed", revision: 10 } },
  }));
  render(<RitualChecklist state={withOptionalStep()} saveResponse={response} act={action} />);
  expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
  fireEvent.change(screen.getByRole("textbox", { name: "Journal" }), {
    target: { value: "Keep this answer" },
  });
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("save your ritual answers"),
      expect.anything(),
    ),
  );
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Journal" })).toHaveValue("Keep this answer");
  fireEvent.change(screen.getByRole("textbox", { name: "Journal" }), {
    target: { value: "Keep this answer too" },
  });
  await waitFor(() => expect(screen.getByRole("button", { name: "Done" })).toBeDisabled());
  fireEvent.click(screen.getByRole("checkbox", { name: "Brush teeth" }));
  const complete = await screen.findByRole("button", { name: "Done" });
  await waitFor(() => expect(complete).toBeEnabled());
  expect(action).not.toHaveBeenCalled();
  fireEvent.click(complete);
  // An unfinished optional step asks once before finishing.
  fireEvent.click(await screen.findByRole("button", { name: "Done" }));
  expect(await screen.findByRole("heading", { name: "All done." })).toBeInTheDocument();
  expect(action).toHaveBeenCalledWith(expect.objectContaining({ kind: "complete" }));
});

it("skips with one tap and no dialog, confirming through Sonner with an Undo", async () => {
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.loading).mockClear();
  const skipped = { ...state, current: { ...state.current!, status: "skipped", revision: 2 } };
  const action = vi
    .fn()
    .mockResolvedValueOnce({ outcome: "conflict", state })
    .mockResolvedValueOnce({ outcome: "applied", state: skipped });
  render(
    <RitualChecklist
      state={{ ...state, streakCount: 12 } as RitualState}
      saveResponse={vi.fn()}
      act={action}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Skip$/ }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /hold to skip/i })).not.toBeInTheDocument();
  await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
  expect(action).toHaveBeenCalledWith(expect.objectContaining({ kind: "skip" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "This ritual changed. Please try again.",
      expect.anything(),
    ),
  );
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByText("This ritual changed. Please try again.")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Skip$/ }));
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith("Skipped Good morning", expect.anything()),
  );
  const loading = vi.mocked(toast.loading).mock.calls.at(-1);
  expect(loading?.[0]).toBe("Skipping today’s ritual…");
  const options = vi.mocked(toast.success).mock.calls.at(-1)?.[1];
  expect(options?.id).toBe(loading?.[1]?.id);
  expect(options).toEqual(
    expect.objectContaining({
      duration: 10_000,
      action: expect.objectContaining({ label: "Undo" }),
    }),
  );
  expect(screen.queryByText("Skipped Good morning")).not.toBeInTheDocument();
  expect(await screen.findByRole("heading", { name: "You’re up to date." })).toBeInTheDocument();

  // Undo reopens the skipped occurrence at its skipped revision, on the same toast.
  action.mockResolvedValueOnce({
    outcome: "applied",
    state: { ...state, current: { ...state.current!, status: "pending", revision: 3 } },
  });
  const undo = options?.action as { onClick: (event: never) => void };
  await act(async () => undo.onClick({} as never));
  expect(action).toHaveBeenLastCalledWith(
    expect.objectContaining({ kind: "undo_skip", expectedRevision: 2 }),
  );
  expect(toast.loading).toHaveBeenLastCalledWith("Reopening the ritual…", { id: options?.id });
  await waitFor(() =>
    expect(toast.success).toHaveBeenLastCalledWith("Good morning is open again", {
      id: options?.id,
    }),
  );
  expect(await screen.findByRole("checkbox", { name: "Brush teeth" })).toBeInTheDocument();
  expect(screen.queryByText(/open again/)).not.toBeInTheDocument();
});

it("offers no Undo for a skip still waiting to sync on this Mac", async () => {
  vi.mocked(toast.success).mockClear();
  const action = vi.fn().mockResolvedValue({
    outcome: "applied",
    state: {
      ...state,
      syncStatus: "queued",
      current: { ...state.current!, status: "skipped", revision: 2 },
    },
  });
  render(<RitualChecklist state={state} saveResponse={vi.fn()} act={action} />);
  fireEvent.click(screen.getByRole("button", { name: /^Skip$/ }));
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(
      "Good morning is skipped on this Mac and waiting to sync.",
      expect.anything(),
    ),
  );
  expect(vi.mocked(toast.success).mock.calls.at(-1)?.[1]).not.toHaveProperty("action");
  expect(screen.queryByText(/waiting to sync/)).not.toBeInTheDocument();
});

it("reports through Sonner when the Undo fails", async () => {
  vi.mocked(toast.success).mockClear();
  const action = vi
    .fn()
    .mockResolvedValueOnce({
      outcome: "applied",
      state: { ...state, current: { ...state.current!, status: "skipped", revision: 2 } },
    })
    .mockRejectedValueOnce(new Error("offline"));
  render(<RitualChecklist state={state} saveResponse={vi.fn()} act={action} />);
  fireEvent.click(screen.getByRole("button", { name: /^Skip$/ }));
  await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
  const options = vi.mocked(toast.success).mock.calls[0]?.[1];
  const undo = options?.action as { onClick: (event: never) => void } | undefined;
  if (!undo) throw new Error("Undo action missing");
  await act(async () => undo.onClick({} as never));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining("reopen this ritual"), {
      id: options?.id,
    }),
  );
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "You’re up to date." })).toBeInTheDocument();
});

it("adopts a newer remote correction without resubmitting an already saved local answer", async () => {
  const saved = {
    ...state,
    current: {
      ...state.current!,
      revision: 2,
      responses: [{ stepId: "journal", value: "Local answer", submitted: true }],
    },
  } as RitualState;
  const response = vi.fn().mockResolvedValue(saved);
  const view = render(<RitualChecklist state={state} saveResponse={response} act={vi.fn()} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Journal" }), {
    target: { value: "Local answer" },
  });
  await waitFor(() => expect(screen.getByRole("button", { name: /^Skip$/ })).toBeEnabled());
  expect(response).toHaveBeenCalledTimes(1);
  const remote = {
    ...saved,
    current: {
      ...saved.current!,
      revision: 3,
      responses: [{ stepId: "journal", value: "Remote correction", submitted: true }],
    },
  } as RitualState;
  view.rerender(<RitualChecklist state={remote} saveResponse={response} act={vi.fn()} />);
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Journal" })).toHaveValue("Remote correction"),
  );
  await new Promise((resolve) => setTimeout(resolve, 350));
  expect(response).toHaveBeenCalledTimes(1);
});

it("keeps newer typing while an older answer finishes saving", async () => {
  let finish: (value: RitualState) => void = () => {};
  const response = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<RitualState>((resolve) => {
          finish = resolve;
        }),
    )
    .mockImplementation(async (stepId, input) => ({
      ...state,
      current: { ...state.current!, revision: 3, responses: [{ ...input, stepId }] },
    }));
  render(<RitualChecklist state={state} saveResponse={response} act={vi.fn()} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Journal" }), {
    target: { value: "First" },
  });
  await waitFor(() => expect(response).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByRole("textbox", { name: "Journal" }), {
    target: { value: "Second" },
  });
  finish({
    ...state,
    current: {
      ...state.current!,
      revision: 2,
      responses: [{ stepId: "journal", value: "First", submitted: true }],
    },
  } as RitualState);
  await waitFor(() => expect(response).toHaveBeenCalledTimes(2));
  expect(response).toHaveBeenLastCalledWith(
    "journal",
    expect.objectContaining({ value: "Second", expectedRevision: 2 }),
  );
  expect(screen.getByRole("textbox", { name: "Journal" })).toHaveValue("Second");
});

it("does not retry a failed draft at the same revision, but resumes after a newer authoritative state", async () => {
  const response = vi.fn().mockRejectedValue(new Error("Revision conflict"));
  const view = render(<RitualChecklist state={state} saveResponse={response} act={vi.fn()} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Journal" }), {
    target: { value: "Unsaved answer" },
  });
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("save your ritual answers"),
      expect.anything(),
    ),
  );
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  view.rerender(
    <RitualChecklist state={structuredClone(state)} saveResponse={response} act={vi.fn()} />,
  );
  await new Promise((resolve) => setTimeout(resolve, 800));
  expect(response).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("textbox", { name: "Journal" })).toHaveValue("Unsaved answer");
  const refreshed = { ...state, current: { ...state.current!, revision: 2 } } as RitualState;
  response.mockImplementation(async (stepId, input) => ({
    ...refreshed,
    current: { ...refreshed.current!, revision: 3, responses: [{ ...input, stepId }] },
  }));
  view.rerender(<RitualChecklist state={refreshed} saveResponse={response} act={vi.fn()} />);
  await waitFor(() => expect(response).toHaveBeenCalledTimes(2));
  expect(response).toHaveBeenLastCalledWith(
    "journal",
    expect.objectContaining({ value: "Unsaved answer", expectedRevision: 2 }),
  );
  await waitFor(() => expect(screen.getByRole("button", { name: /^Skip$/ })).toBeEnabled());
});

it("retries readiness while preserving its visible error across successful state polling", async () => {
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
  const read = vi.spyOn(ritualBridge, "readRitualState").mockResolvedValue(state);
  let finish: () => void = () => {};
  const ready = vi
    .spyOn(ritualBridge, "ritualContentReady")
    .mockRejectedValueOnce(new Error("Unable to present ritual"))
    .mockImplementation(
      () =>
        new Promise<{ expanded?: boolean } | null>((resolve) => {
          finish = () => resolve(null);
        }),
    );
  const frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    callback(0);
    return 1;
  });
  const view = render(<RitualOverlay />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Couldn’t prepare this ritual. Try again.",
  );
  expect(screen.getByRole("alert").closest("main")).toBeNull();
  await waitFor(() => expect(read.mock.calls.length).toBeGreaterThan(1), { timeout: 2000 });
  await waitFor(() => expect(ready).toHaveBeenCalledTimes(2), { timeout: 2000 });
  expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t prepare this ritual. Try again.");
  finish();
  await waitFor(() => expect(screen.getByRole("main")).toHaveAttribute("data-ready", "true"));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  await new Promise((resolve) => setTimeout(resolve, 1100));
  expect(ready).toHaveBeenCalledTimes(2);
  view.unmount();
  read.mockRestore();
  ready.mockRestore();
  frame.mockRestore();
});

it("reports state-read failures as retryable without claiming an uncertain write", async () => {
  const read = vi
    .spyOn(ritualBridge, "readRitualState")
    .mockRejectedValueOnce(new Error("private state failure"))
    .mockResolvedValue({ ...state, current: null });
  const view = render(<RitualOverlay />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Couldn’t load this ritual. Try again.",
  );
  expect(screen.queryByText(/making the change twice/)).not.toBeInTheDocument();
  await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument(), {
    timeout: 2000,
  });
  expect(read).toHaveBeenCalledTimes(2);
  view.unmount();
  read.mockRestore();
});

it("completes optional steps without requiring answers and sends only an opted-in reminder time", async () => {
  const optionalState: RitualState = {
    ...state,
    current: {
      ...state.current!,
      scheduledLocalDate: "2026-10-17",
      timeZone: "UTC",
      definition: {
        ...state.current!.definition,
        timeZone: "UTC",
        reminderTime: "15:30",
        steps: [{ id: "journal", label: "Journal", kind: "short_text", optional: true }],
      },
    },
  };
  const action = vi.fn().mockResolvedValue({ outcome: "applied", state: optionalState });
  render(<RitualChecklist state={optionalState} saveResponse={vi.fn()} act={action} />);
  const finish = screen.getByRole("button", { name: "Done" });
  expect(finish).toBeEnabled();
  expect(screen.queryByLabelText("Reminder time")).not.toBeInTheDocument();
  fireEvent.click(finish);
  expect(action).not.toHaveBeenCalled();
  expect(screen.queryByRole("region", { name: "Ritual progress" })).not.toBeInTheDocument();
  expect(screen.queryByText("Saved to your account")).not.toBeInTheDocument();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(screen.queryByLabelText("Reminder time")).not.toBeInTheDocument();
  expect(action).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  // Only Escape leaves the confirmation; other keys keep it open.
  fireEvent.keyDown(window, { key: "Enter" });
  expect(screen.getByLabelText("Reminder time")).toHaveValue("15:30");
  fireEvent.click(screen.getByRole("checkbox", { name: "Remind me about these later" }));
  fireEvent.change(screen.getByLabelText("Reminder time"), { target: { value: "16:45" } });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() =>
    expect(action).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "complete",
        optionalReminderAt: expect.stringMatching(/T16:45:00.000Z$/),
      }),
    ),
  );
  await waitFor(() => expect(screen.getByRole("button", { name: "Done" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Remind me about these later" }));
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(action).toHaveBeenCalledTimes(2));
  expect(action.mock.calls[1]![0]).not.toHaveProperty("optionalReminderAt");
});

it.each(["saved", "queued", "failure"] as const)(
  "uses one Sonner toast for optional reminder completion: %s",
  async (outcome) => {
    vi.mocked(toast.loading).mockClear();
    vi.mocked(toast.success).mockClear();
    const current = {
      ...state.current!,
      timeZone: "UTC",
      definition: {
        ...state.current!.definition,
        timeZone: "UTC",
        reminderTime: "12:00",
        steps: [{ id: "one", label: "Stretch", kind: "checkbox" as const, optional: true }],
      },
    };
    const initial = { ...state, current };
    const action =
      outcome === "failure"
        ? vi.fn().mockRejectedValue(new Error("unavailable"))
        : vi.fn().mockResolvedValue({
            outcome: "applied",
            state: {
              ...initial,
              syncStatus: outcome,
              current: {
                ...current,
                status: "completed",
                optionalFollowUp: {
                  dueAt: "2026-10-18T12:00:00Z",
                  stepIds: ["one"],
                  ...(outcome === "saved" ? { reminderIds: ["reminder"] } : {}),
                },
              },
            },
          });
    render(<RitualChecklist state={initial} saveResponse={vi.fn()} act={action} />);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Remind me about these later" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(toast.loading).toHaveBeenCalledWith("Finishing ritual…", expect.anything());
    const loadingId = vi.mocked(toast.loading).mock.calls[0]![1]!.id;
    if (outcome === "failure") {
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          expect.stringContaining("save your ritual answers"),
          { id: loadingId },
        ),
      );
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByRole("checkbox", { name: "Remind me about these later" })).toBeChecked();
    } else {
      const message =
        outcome === "saved"
          ? "Ritual complete. Reminders saved."
          : "Ritual saved on this Mac. Reminders are waiting to sync.";
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith(message, { id: loadingId }));
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    }
  },
);

it("keeps the streak as quiet information without warning copy", () => {
  render(
    <RitualChecklist state={{ ...state, streakCount: 12 }} saveResponse={vi.fn()} act={vi.fn()} />,
  );
  expect(screen.getByRole("button", { name: "12-day Good morning streak" })).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/ends your|will end|last 3 days|in a row/i);
});

it("keeps the streak number but drops the weekly completion strip", () => {
  const progressState = { ...state, streakCount: 0 };
  const view = render(
    <RitualChecklist state={progressState} saveResponse={vi.fn()} act={vi.fn()} />,
  );
  expect(screen.getByRole("button", { name: "0-day Good morning streak" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Past 7 ritual days" })).not.toBeInTheDocument();
  const questions = screen.getByRole("region", { name: "Ritual questions" });
  expect(questions).toContainElement(screen.getByRole("checkbox", { name: "Brush teeth" }));
  expect(questions).toContainElement(screen.getByRole("region", { name: "Ritual actions" }));
  // The sky is a gradient scene with no canvas.
  expect(view.container.querySelector(".ritual-scene")).not.toBeNull();
  expect(view.container.querySelector("canvas")).toBeNull();
});

it("fills required progress independently of completed optional steps", () => {
  const current = state.current!;
  const response = (stepId: string) => ({
    id: stepId,
    requestId: stepId,
    stepId,
    value: true,
    submitted: true,
    observedAt: "2026-10-20T07:00:00Z",
    recordedAt: "2026-10-20T07:00:00Z",
  });
  const view = render(
    <RitualChecklist
      state={{
        ...state,
        current: {
          ...current,
          definition: {
            ...current.definition,
            steps: [
              ...current.definition.steps,
              { id: "stretch", label: "Stretch", kind: "checkbox", optional: true },
            ],
          },
          responses: [response("teeth"), response("stretch")],
        },
      }}
      saveResponse={vi.fn()}
      act={vi.fn()}
    />,
  );
  expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
  expect(view.container.querySelector(".ritual-button-progress")).toHaveStyle({ width: "50%" });
  expect(screen.getByText("1 required left")).toBeInTheDocument();
  expect(screen.queryByLabelText("Reminder time")).not.toBeInTheDocument();
});

it("keeps failed answers retryable and permits discarding only local drafts to regain escape actions", async () => {
  const response = vi.fn().mockRejectedValue(new Error("Network unavailable"));
  render(<RitualChecklist state={state} saveResponse={response} act={vi.fn()} />);
  fireEvent.change(screen.getByRole("textbox", { name: "Journal" }), {
    target: { value: "Keep this answer" },
  });
  await screen.findByRole("button", { name: "Retry saving" });
  expect(screen.getByRole("textbox", { name: "Journal" })).toHaveValue("Keep this answer");
  expect(screen.queryByText("Saving")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Skip$/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Retry saving" }));
  await waitFor(() => expect(response).toHaveBeenCalledTimes(2));
  fireEvent.click(await screen.findByRole("button", { name: "Discard unsaved changes" }));
  await waitFor(() => expect(screen.getByRole("button", { name: /^Skip$/ })).toBeEnabled());
  expect(screen.getByRole("textbox", { name: "Journal" })).toHaveValue("");
});

it("rests a due desktop ritual as a card that opens and minimizes only when asked", async () => {
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
  const read = vi.spyOn(ritualBridge, "readRitualState").mockResolvedValue(state);
  const ready = vi.spyOn(ritualBridge, "ritualContentReady").mockResolvedValue(null);
  const resize = vi.spyOn(ritualBridge, "setRitualExpanded").mockResolvedValue(undefined);
  const view = render(<RitualOverlay />);
  const open = await screen.findByRole("button", { name: "Open Good morning" });
  expect(screen.queryByRole("checkbox", { name: "Brush teeth" })).not.toBeInTheDocument();
  expect(view.container.querySelector(".ritual-ready-card")).not.toBeNull();
  // Polling never opens the card by itself.
  await new Promise((resolve) => setTimeout(resolve, 1100));
  expect(resize).not.toHaveBeenCalled();
  fireEvent.click(open);
  await waitFor(() => expect(resize).toHaveBeenCalledWith("occ", true));
  expect(await screen.findByRole("checkbox", { name: "Brush teeth" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Minimize" }));
  await waitFor(() => expect(resize).toHaveBeenLastCalledWith("occ", false));
  expect(await screen.findByRole("button", { name: "Open Good morning" })).toBeInTheDocument();
  view.unmount();
  read.mockRestore();
  ready.mockRestore();
  resize.mockRestore();
});

it("starts a ritual the person opened as the checklist, and grows a resting card on request", async () => {
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
  const read = vi.spyOn(ritualBridge, "readRitualState").mockResolvedValue(state);
  const ready = vi.spyOn(ritualBridge, "ritualContentReady").mockResolvedValue({ expanded: true });
  const resize = vi.spyOn(ritualBridge, "setRitualExpanded").mockResolvedValue(undefined);
  let grow: ((id: string) => void) | undefined;
  const listen = vi.spyOn(ritualBridge, "onRitualExpanded").mockImplementation(async (handler) => {
    grow = handler;
    return () => {};
  });
  const view = render(<RitualOverlay />);
  expect(await screen.findByRole("checkbox", { name: "Brush teeth" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Open Good morning" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Minimize" }));
  await waitFor(() => expect(resize).toHaveBeenLastCalledWith("occ", false));
  expect(await screen.findByRole("button", { name: "Open Good morning" })).toBeInTheDocument();
  // Opening it again from quick access grows the resting card into the checklist.
  act(() => grow?.("occ"));
  expect(await screen.findByRole("checkbox", { name: "Brush teeth" })).toBeInTheDocument();
  view.unmount();
  read.mockRestore();
  ready.mockRestore();
  resize.mockRestore();
  listen.mockRestore();
});

it("reports a failed open through Sonner and keeps the resting card", async () => {
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
  const read = vi.spyOn(ritualBridge, "readRitualState").mockResolvedValue(state);
  const ready = vi.spyOn(ritualBridge, "ritualContentReady").mockResolvedValue(null);
  const resize = vi
    .spyOn(ritualBridge, "setRitualExpanded")
    .mockRejectedValue(new Error("Ritual window unavailable"));
  const view = render(<RitualOverlay />);
  fireEvent.click(await screen.findByRole("button", { name: "Open Good morning" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("open this ritual"),
      expect.anything(),
    ),
  );
  expect(screen.getByRole("button", { name: "Open Good morning" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  view.unmount();
  read.mockRestore();
  ready.mockRestore();
  resize.mockRestore();
});

it("names the evening ritual and its queued state in every skip confirmation", () => {
  expect(ritualSkippedMessage("Good evening", false)).toBe("Skipped Good evening");
  expect(ritualSkippedMessage("Good evening", true)).toBe(
    "Good evening is skipped on this Mac and waiting to sync.",
  );
});

const night = {
  ...state,
  syncStatus: "queued",
  streakCount: 4,
  current: {
    ...state.current!,
    definition: {
      ...state.current!.definition,
      template: "evening",
      time: "21:00",
      title: "Good evening",
    },
  },
} as RitualState;

it("shows an evening ritual in place on a page with queued sync and no sky", async () => {
  const view = render(<RitualChecklist state={night} panel saveResponse={vi.fn()} act={vi.fn()} />);
  expect(screen.getByRole("heading", { level: 2, name: "Good evening" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  expect(view.container.querySelector(".ritual-logo")).toBeNull();
  expect(view.container.querySelector("canvas")).toBeNull();
  expect(view.container.querySelector(".ritual-panel")).not.toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("Saved on this Mac and waiting to sync");
  const streak = screen.getByRole("button", { name: "4-day Good evening streak" });
  act(() => streak.focus());
  expect(await screen.findByRole("tooltip")).toHaveTextContent("4-day streak · Last synced");
});

it("says when streak history is unavailable and when changes need review", () => {
  render(
    <RitualChecklist
      state={{ ...state, syncStatus: "conflict" }}
      saveResponse={vi.fn()}
      act={vi.fn()}
    />,
  );
  expect(screen.getByText("Streak history unavailable")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /streak/ })).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Changes need review in Ritual settings");
});

it("keeps the skip result toast by never dismissing the id it is about to reuse", async () => {
  vi.mocked(toast.dismiss).mockClear();
  vi.mocked(toast.success).mockClear();
  const skipped = {
    ...state,
    current: { ...state.current!, status: "skipped" as const, revision: 2 },
  };
  const action = vi.fn().mockResolvedValue({ outcome: "applied", state: skipped });
  render(<RitualChecklist state={state} saveResponse={vi.fn()} act={action} />);
  fireEvent.click(screen.getByRole("button", { name: /^Skip$/ }));
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(
      "Skipped Good morning",
      expect.objectContaining({ action: expect.objectContaining({ label: "Undo" }) }),
    ),
  );
  // Sonner applies dismissals a frame later, so a dismiss here would remove the Undo toast.
  expect(toast.dismiss).not.toHaveBeenCalled();
});

it("confirms a queued evening skip through Sonner", async () => {
  vi.mocked(toast.success).mockClear();
  const action = vi.fn().mockResolvedValue({ outcome: "applied", state: night });
  render(<RitualChecklist state={night} saveResponse={vi.fn()} act={action} />);
  fireEvent.click(screen.getByRole("button", { name: /^Skip$/ }));
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(
      "Good evening is skipped on this Mac and waiting to sync.",
      expect.anything(),
    ),
  );
  expect(
    screen.queryByText("Good evening is skipped on this Mac and waiting to sync."),
  ).not.toBeInTheDocument();
});

it("clears the skip progress toast when the skip needs confirmation instead", async () => {
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.dismiss).mockClear();
  const action = vi.fn().mockResolvedValue({
    outcome: "confirmation_required",
    count: 2,
    challengeId: "challenge",
    state,
  });
  render(<RitualChecklist state={state} saveResponse={vi.fn()} act={action} />);
  vi.mocked(toast.dismiss).mockClear();
  fireEvent.click(screen.getByRole("button", { name: /^Skip$/ }));
  await waitFor(() => expect(toast.dismiss).toHaveBeenCalledTimes(1));
  const loading = vi.mocked(toast.loading).mock.calls.at(-1);
  expect(vi.mocked(toast.dismiss).mock.calls.at(-1)?.[0]).toBe(loading?.[1]?.id);
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
});

it("answers choice, number, time and date steps with their own controls", async () => {
  const response = vi.fn().mockImplementation(async (stepId, input) => ({
    ...state,
    current: { ...state.current!, revision: 2, responses: [{ ...input, stepId }] },
  }));
  render(
    <RitualChecklist
      state={
        {
          ...state,
          current: {
            ...state.current!,
            definition: {
              ...state.current!.definition,
              steps: [
                { id: "mood", label: "Mood", kind: "multiple_choice", options: ["Calm", "Busy"] },
                { id: "energy", label: "Energy", kind: "multiple_choice", optional: true },
                { id: "pages", label: "Pages", kind: "number" },
                { id: "bed", label: "Bedtime", kind: "time" },
                { id: "trip", label: "Trip", kind: "date", optional: true },
              ],
            },
          },
        } as RitualState
      }
      saveResponse={response}
      act={vi.fn()}
    />,
  );
  expect(screen.getByRole("radiogroup", { name: "Mood" })).toHaveAttribute("aria-required", "true");
  expect(screen.getByRole("radiogroup", { name: "Energy" })).toHaveAttribute(
    "aria-required",
    "false",
  );
  expect(screen.getByPlaceholderText("Enter a number")).toHaveAttribute("step", "any");
  expect(screen.getByPlaceholderText("HH:MM")).toHaveAttribute("type", "time");
  expect(screen.getByPlaceholderText("YYYY-MM-DD")).not.toBeRequired();
  fireEvent.click(screen.getByRole("radio", { name: "Busy" }));
  await waitFor(() =>
    expect(response).toHaveBeenCalledWith(
      "mood",
      expect.objectContaining({ value: "Busy", submitted: true }),
    ),
  );
});

it("counts several unfinished optional steps and offers tomorrow for a passed reminder time", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-17T18:00:00Z") });
  try {
    render(
      <RitualChecklist
        state={
          {
            ...state,
            current: {
              ...state.current!,
              scheduledLocalDate: "2026-10-17",
              timeZone: "UTC",
              definition: {
                ...state.current!.definition,
                timeZone: "UTC",
                reminderTime: "08:00",
                steps: [
                  { id: "stretch", label: "Stretch", kind: "checkbox", optional: true },
                  { id: "read", label: "Read", kind: "checkbox", optional: true },
                ],
              },
            },
          } as RitualState
        }
        saveResponse={vi.fn()}
        act={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("heading", { name: "2 optional steps left" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Remind me about these later" }));
    expect(screen.getByText(/^Tomorrow · UTC\./)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(screen.getByRole("region", { name: "Ritual questions" })).toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it("presents a ritual preview in the desktop window and closes it through the bridge", async () => {
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
  const read = vi
    .spyOn(ritualBridge, "readRitualState")
    .mockResolvedValue({ ...state, preview: true } as RitualState);
  const ready = vi.spyOn(ritualBridge, "ritualContentReady").mockResolvedValue({ expanded: true });
  const close = vi.spyOn(ritualBridge, "showRitualPreview").mockResolvedValue(undefined);
  const view = render(<RitualOverlay />);
  fireEvent.click(await screen.findByRole("button", { name: "Close Preview" }));
  await waitFor(() => expect(close).toHaveBeenCalledWith(null));
  expect(screen.queryByRole("button", { name: "Open morning ritual" })).not.toBeInTheDocument();
  view.unmount();
  read.mockRestore();
  ready.mockRestore();
  close.mockRestore();
});

it("reports a failed minimize through Sonner and keeps the checklist open", async () => {
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
  const read = vi.spyOn(ritualBridge, "readRitualState").mockResolvedValue(state);
  const ready = vi.spyOn(ritualBridge, "ritualContentReady").mockResolvedValue({ expanded: true });
  const resize = vi
    .spyOn(ritualBridge, "setRitualExpanded")
    .mockRejectedValue(new Error("Ritual window unavailable"));
  const view = render(<RitualOverlay />);
  fireEvent.click(await screen.findByRole("button", { name: "Minimize" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("minimize this ritual"),
      expect.anything(),
    ),
  );
  expect(screen.getByRole("checkbox", { name: "Brush teeth" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  view.unmount();
  read.mockRestore();
  ready.mockRestore();
  resize.mockRestore();
});

it("releases a late expansion listener and skips readiness once the window closes", async () => {
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve() },
  });
  const unlisten = vi.fn();
  let attach: (stop: () => void) => void = () => {};
  const listen = vi.spyOn(ritualBridge, "onRitualExpanded").mockImplementation(
    () =>
      new Promise((resolve) => {
        attach = resolve;
      }),
  );
  const read = vi.spyOn(ritualBridge, "readRitualState").mockResolvedValue(state);
  const ready = vi.spyOn(ritualBridge, "ritualContentReady").mockResolvedValue(null);
  const frames: FrameRequestCallback[] = [];
  const frame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frames.push(callback);
    return frames.length;
  });
  const view = render(<RitualOverlay />);
  await waitFor(() => expect(read).toHaveBeenCalled());
  await waitFor(() => expect(frames.length).toBeGreaterThan(0));
  view.unmount();
  attach(unlisten);
  await waitFor(() => expect(unlisten).toHaveBeenCalledTimes(1));
  act(() => frames.shift()!(0));
  act(() => frames.shift()!(0));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(ready).not.toHaveBeenCalled();
  listen.mockRestore();
  read.mockRestore();
  ready.mockRestore();
  frame.mockRestore();
});

it("rests an evening ritual with no steps as an empty, openable card", () => {
  const open = vi.fn();
  const view = render(
    <RitualReadyCard
      occurrence={{
        ...night.current!,
        timeZone: "UTC",
        definition: { ...night.current!.definition, steps: [] },
      }}
      weather={undefined}
      now={Date.parse("2026-10-17T21:05:00Z")}
      onOpen={open}
    />,
  );
  expect(screen.getByText("Good evening", { exact: true })).toBeInTheDocument();
  expect(screen.getByText("0 of 0 steps done")).toBeInTheDocument();
  expect(view.container.querySelector('[data-slot="progress-indicator"]')).toHaveStyle({
    transform: "translateX(-100%)",
  });
  fireEvent.click(screen.getByRole("button", { name: "Open Good evening" }));
  expect(open).toHaveBeenCalledTimes(1);
});

it("retries a failed answer from its Sonner action only while that draft is unchanged", async () => {
  vi.mocked(toast.error).mockClear();
  const response = vi
    .fn()
    .mockRejectedValueOnce(new Error("Network unavailable"))
    .mockRejectedValueOnce(new Error("Network unavailable"))
    .mockImplementation(async (stepId, input) => ({
      ...state,
      current: { ...state.current!, revision: 2, responses: [{ ...input, stepId }] },
    }));
  render(<RitualChecklist state={state} saveResponse={response} act={vi.fn()} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Brush teeth" }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
  const first = vi.mocked(toast.error).mock.calls[0]![1] as unknown as {
    action: { label: string; onClick: () => void };
  };
  expect(first.action.label).toBe("Retry");
  act(() => first.action.onClick());
  await waitFor(() => expect(response).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
  const second = vi.mocked(toast.error).mock.calls[1]![1] as unknown as {
    action: { onClick: () => void };
  };
  // A later successful save for the same step clears the failed draft, so a stale Retry does nothing.
  fireEvent.click(screen.getByRole("checkbox", { name: "Brush teeth" }));
  await waitFor(() => expect(response).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Brush teeth" })).toBeEnabled());
  act(() => second.action.onClick());
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(response).toHaveBeenCalledTimes(3);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("names today’s ritual when a skip returns no occurrence", async () => {
  vi.mocked(toast.success).mockClear();
  const action = vi
    .fn()
    .mockResolvedValue({ outcome: "applied", state: { ...state, current: null } });
  render(<RitualChecklist state={state} saveResponse={vi.fn()} act={action} />);
  fireEvent.click(screen.getByRole("button", { name: /^Skip$/ }));
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringContaining("today’s ritual"),
      expect.not.objectContaining({ action: expect.anything() }),
    ),
  );
});

it("shows a full progress bar for a ritual without steps", () => {
  const empty = {
    ...state,
    current: {
      ...state.current!,
      definition: { ...state.current!.definition, steps: [] },
    },
  } as unknown as RitualState;
  render(<RitualChecklist state={empty} saveResponse={vi.fn()} act={vi.fn()} />);
  expect(screen.getByText("0 left · finishes after the last step")).toBeInTheDocument();
  expect((document.querySelector(".ritual-button-progress") as HTMLElement).style.width).toBe(
    "100%",
  );
});
