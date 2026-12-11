// @vitest-environment jsdom

import type { RitualState } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import * as ritualBridge from "../desktop/ritual-bridge.js";
import { RitualChecklist, RitualOverlay } from "./ritual-overlay.js";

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
  expect(footer).toContainElement(screen.getByRole("button", { name: "Skip", exact: true }));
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
    screen.getByRole("button", { name: "Skip", exact: true }),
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
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Skip", exact: true })).toBeEnabled(),
  );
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
  fireEvent.click(screen.getByRole("button", { name: "Skip", exact: true }));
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
  fireEvent.click(screen.getByRole("button", { name: "Skip", exact: true }));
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
  fireEvent.click(screen.getByRole("button", { name: "Skip", exact: true }));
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
  fireEvent.click(screen.getByRole("button", { name: "Skip", exact: true }));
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
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Skip", exact: true })).toBeEnabled(),
  );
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
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Skip", exact: true })).toBeEnabled(),
  );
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

it.each([
  "saved",
  "queued",
  "failure",
] as const)("uses one Sonner toast for optional reminder completion: %s", async (outcome) => {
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
});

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
  expect(screen.getByRole("button", { name: "Skip", exact: true })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Retry saving" }));
  await waitFor(() => expect(response).toHaveBeenCalledTimes(2));
  fireEvent.click(await screen.findByRole("button", { name: "Discard unsaved changes" }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Skip", exact: true })).toBeEnabled(),
  );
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
