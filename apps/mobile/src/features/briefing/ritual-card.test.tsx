// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import {
  type RitualOccurrence,
  type RitualState,
  type RitualStep,
  ritualSkipUndoMs,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { errorMessage } from "../tasks/data";
import { ritualLiveActivity, TodayRitualCard } from "./ritual-card";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
type Action = { label: string; onClick: () => void };
const h = vi.hoisted(() => ({
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  open: vi.fn(),
  live: vi.fn(async (_ritual: unknown) => null),
  toast: {
    loading: vi.fn(() => "toast-1"),
    success: vi.fn((_title: string, _options?: { id?: string; action?: Action }) => undefined),
    error: vi.fn((_title: string, _options?: { action?: Action }) => undefined),
    dismiss: vi.fn(),
  },
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("expo-crypto", () => ({ randomUUID: () => "00000000-0000-4000-8000-0000000000aa" }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../rituals/device", () => ({ ritualDeviceId: async () => "device" }));
vi.mock("./live-data", () => ({
  openGlancePath: h.open,
  glanceKey: (owner?: string) => ["today", owner, "glance"],
}));
vi.mock("../decisions/inbox-stack", () => ({
  InboxStack: ({ workspaces, heading }: { workspaces: string[]; heading?: string }) => (
    <p>{[heading, "stack", ...workspaces].filter(Boolean).join(" ")}</p>
  ),
}));
vi.mock("../widgets/ritual-live-activity", () => ({ syncRitualLiveActivity: h.live }));
vi.mock("../auth/origin", () => ({
  mobileApiOrigin: "https://api.example.test",
  mobileAppOrigin: "https://app.example.test",
}));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { status: "signedIn", user: { id: "owner", planningTimezone: "UTC" } },
    session: { api: () => h.api },
  }),
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/sheet-header", () => ({
  SheetHeader: ({ title, onClose }: { title: string; onClose: () => void }) => (
    <button type="button" onClick={onClose}>
      Close {title}
    </button>
  ),
}));

const checkbox = (id: string, label: string): RitualStep => ({ id, label, kind: "checkbox" });
function occurrence(
  steps: RitualStep[],
  overrides: Partial<RitualOccurrence> = {},
  template: "morning" | "evening" = "morning",
): RitualOccurrence {
  return {
    id: "occurrence",
    ritualId: "ritual",
    definitionRevision: 1,
    scheduledLocalDate: "2026-12-07",
    timeZone: "UTC",
    dueAt: "2026-12-07T07:00:00Z",
    expiresAt: "2026-12-07T23:00:00Z",
    definition: {
      id: "ritual",
      owner: "today",
      template,
      title: template === "evening" ? "Evening" : "Morning",
      enabled: true,
      trigger: "schedule",
      eventKind: null,
      time: "07:00",
      windowEnds: "next_ritual",
      notify: true,
      liveActivity: true,
      timeZone: "UTC",
      revision: 1,
      enabledAt: "2026-11-01T00:00:00Z",
      steps,
    },
    status: "pending",
    revision: 2,
    settledAt: null,
    responses: [],
    actions: [],
    ...overrides,
  };
}
const response = (stepId: string, value: string | boolean) => ({
  id: `r-${stepId}`,
  requestId: "00000000-0000-4000-8000-0000000000ab",
  stepId,
  value,
  submitted: true,
  observedAt: "2026-12-07T08:00:00Z",
  recordedAt: "2026-12-07T08:00:00Z",
});
const state = (current: RitualOccurrence | null, streakCount = 4): RitualState => ({
  definitions: [],
  current,
  serverNow: "2026-12-07T08:00:00Z",
  streakCount,
  syncStatus: "saved",
});
const morning = occurrence([checkbox("water", "Drink water"), checkbox("plan", "Pick one thing")]);

const clients: QueryClient[] = [];
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <TodayRitualCard />
    </QueryClientProvider>,
  );
}
async function openSheet(name = "morning") {
  fireEvent.click(await screen.findByRole("button", { name: `Open ${name}` }));
  return screen.getByRole("dialog");
}
const saved = (index: number) =>
  h.api.saveRitualResponse.mock.calls[index] as [string, string, Record<string, unknown>];

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T08:00:00Z"));
  h.api = {
    getCurrentRitual: vi.fn(async () => state(morning)),
    getTodayGlance: vi.fn(async () => ({ agentConnected: false })),
    recordRitualAction: vi.fn(async () => ({
      outcome: "applied",
      state: state({ ...morning, status: "skipped" }),
    })),
    saveRitualResponse: vi.fn(async () => state(morning)),
  };
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  for (const client of clients.splice(0)) client.clear();
});

it("names the card by its ritual title, counts one step and keeps a one-day streak quiet", async () => {
  const evening = occurrence(
    [{ id: "mood", label: "Mood", kind: "multiple_choice", options: ["Good", "Low"] }],
    {},
    "evening",
  );
  h.api.getCurrentRitual.mockResolvedValue(state(evening, 1));
  h.api.saveRitualResponse.mockResolvedValue(
    state({ ...evening, responses: [response("mood", "Good")] }, 1),
  );
  mount();
  const card = await screen.findByRole("group", { name: "Evening" });
  expect(within(card).getByText("1 step")).toBeVisible();
  expect(within(card).queryByText(/streak/)).toBeNull();

  const sheet = await openSheet("evening");
  const good = within(sheet).getByRole("radio", { name: "Good" });
  expect(good).not.toBeChecked();
  fireEvent.click(good);
  await waitFor(() => expect(within(sheet).getByRole("radio", { name: "Good" })).toBeChecked());
  expect(saved(0)).toEqual([
    "occurrence",
    "mood",
    expect.objectContaining({ value: "Good", submitted: true, expectedRevision: 2 }),
  ]);
  expect(within(sheet).getByRole("radio", { name: "Low" })).not.toBeChecked();
  fireEvent.click(within(sheet).getByRole("button", { name: "Close Evening" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("saves typed answers on blur or return, and not when the answer is unchanged", async () => {
  const typed = occurrence(
    [
      { id: "note", label: "Note", kind: "short_text", optional: true },
      { id: "sleep", label: "Hours slept", kind: "number" },
      { id: "wake", label: "Wake time", kind: "time" },
      { id: "trip", label: "Next trip", kind: "date" },
    ],
    { responses: [response("note", "Slept well")] },
  );
  h.api.getCurrentRitual.mockResolvedValue(state(typed));
  h.api.saveRitualResponse.mockResolvedValue(state(typed));
  mount();
  const sheet = await openSheet();
  expect(within(sheet).getByText("Note (optional)")).toBeVisible();
  const fields = within(sheet).getByTestId("ritual-fields");
  expect(fields).toContainElement(within(sheet).getByRole("textbox", { name: "Next trip" }));
  expect(fields).not.toContainElement(within(sheet).getByRole("button", { name: "Close Morning" }));
  expect(within(sheet).getByRole("textbox", { name: "Wake time" })).toHaveAttribute(
    "placeholder",
    "07:30",
  );
  expect(within(sheet).getByRole("textbox", { name: "Next trip" })).toHaveAttribute(
    "placeholder",
    "2026-12-07",
  );
  const note = within(sheet).getByRole("textbox", { name: "Note" });
  expect(note).toHaveValue("Slept well");
  fireEvent.blur(note);
  fireEvent.keyDown(note, { key: "Enter" });

  const sleep = within(sheet).getByRole("textbox", { name: "Hours slept" });
  fireEvent.change(sleep, { target: { value: "7.5" } });
  fireEvent.blur(sleep);
  const wake = within(sheet).getByRole("textbox", { name: "Wake time" });
  fireEvent.change(wake, { target: { value: "25:00" } });
  fireEvent.keyDown(wake, { key: "Enter" });
  await waitFor(() => expect(h.api.saveRitualResponse).toHaveBeenCalledTimes(2));
  expect(saved(0).slice(1)).toEqual([
    "sleep",
    expect.objectContaining({ value: "7.5", submitted: true }),
  ]);
  // An invalid answer is kept as a draft, not submitted.
  expect(saved(1).slice(1)).toEqual([
    "wake",
    expect.objectContaining({ value: "25:00", submitted: false }),
  ]);
  expect(within(sheet).getByRole("button", { name: "Done" })).toBeDisabled();
});

it("raises one Sonner error for an answer that fails for a reason other than a conflict", async () => {
  h.api.saveRitualResponse.mockRejectedValueOnce(new Error("offline"));
  mount();
  const sheet = await openSheet();
  fireEvent.click(within(sheet).getByRole("checkbox", { name: "Drink water" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t save this answer", {
      description: errorMessage(new Error("offline")),
    }),
  );
  expect(h.api.getCurrentRitual).toHaveBeenCalledOnce();
  expect(screen.queryByText(/Couldn’t save/)).toBeNull();

  // A conflict that persists after the one reread also ends in that single error.
  const conflict = () =>
    new ApiClientError({ code: "conflict", message: "This ritual changed.", status: 409 });
  h.api.saveRitualResponse.mockRejectedValueOnce(conflict()).mockRejectedValueOnce(conflict());
  fireEvent.click(within(sheet).getByRole("checkbox", { name: "Pick one thing" }));
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(2));
  expect(h.api.getCurrentRitual).toHaveBeenCalledTimes(2);
});

it("drops a queued answer once the occurrence it was given for has been replaced", async () => {
  let release: (() => void) | undefined;
  h.api.saveRitualResponse.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve(state({ ...morning, id: "next" }));
      }),
  );
  mount();
  const sheet = await openSheet();
  fireEvent.click(within(sheet).getByRole("checkbox", { name: "Drink water" }));
  fireEvent.click(within(sheet).getByRole("checkbox", { name: "Pick one thing" }));
  await waitFor(() => expect(release).toBeDefined());
  await act(async () => release?.());
  // Skip now finds no pending occurrence with the card's id either.
  fireEvent.click(screen.getByRole("button", { name: "Skip morning" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("This check-in changed", {
      id: "toast-1",
      description: "Open it again to continue.",
    }),
  );
  expect(h.api.saveRitualResponse).toHaveBeenCalledOnce();
  expect(h.api.recordRitualAction).not.toHaveBeenCalled();
});

it("reports a Skip that changed, kept conflicting or failed, keeping the card", async () => {
  mount();
  const skip = await screen.findByRole("button", { name: "Skip morning" });
  h.api.recordRitualAction.mockResolvedValue({ outcome: "conflict", state: state(morning) });
  fireEvent.click(skip);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenLastCalledWith("This check-in changed", {
      id: "toast-1",
      description: "Open it again to continue.",
    }),
  );
  // One conflict rereads and reapplies; a second one stops.
  expect(h.api.recordRitualAction).toHaveBeenCalledTimes(2);

  h.api.recordRitualAction.mockRejectedValueOnce(new Error("offline"));
  await waitFor(() => expect(skip).toBeEnabled());
  fireEvent.click(skip);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenLastCalledWith("Couldn’t skip this check-in", {
      id: "toast-1",
      description: errorMessage(new Error("offline")),
    }),
  );
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(screen.getByRole("group", { name: "Morning" })).toBeVisible();
});

it.each([
  ["morning", "Decide stack calendar tasks"],
  ["evening", "Decide stack calendar tasks finances"],
] as const)(
  "puts waiting choices above the %s chart without making them a step",
  async (template, text) => {
    h.api.getCurrentRitual.mockResolvedValue(
      state(occurrence([checkbox("water", "Drink water")], {}, template)),
    );
    h.api.getTodayGlance.mockResolvedValue({ agentConnected: true });
    mount();
    const card = await screen.findByRole("group");
    expect(within(card).getByText(/^1 step/)).toBeVisible();
    const sheet = await openSheet(template);
    expect(await within(sheet).findByText(text)).toBeVisible();
  },
);

it("leaves the choices to the chart's own Decide step, and out until an agent is connected", async () => {
  mount();
  let sheet = await openSheet();
  await waitFor(() => expect(h.api.getTodayGlance).toHaveBeenCalled());
  expect(within(sheet).queryByText(/stack/)).toBeNull();
  cleanup();
  h.api.getTodayGlance.mockResolvedValue({ agentConnected: true, needsYou: [] });
  h.api.getCurrentRitual.mockResolvedValue(
    state(
      occurrence([
        { ...checkbox("decide", "Clear the deck"), type: "decide", source: "today.needs_you" },
      ]),
    ),
  );
  mount();
  sheet = await openSheet();
  expect(await within(sheet).findByText("stack calendar tasks")).toBeVisible();
  expect(within(sheet).queryByText(/^Decide stack/)).toBeNull();
});

it("keeps the checklist open when Done fails", async () => {
  const answered = occurrence(
    [
      checkbox("water", "Drink water"),
      checkbox("plan", "Pick one thing"),
      { id: "note", label: "Note", kind: "short_text", optional: true },
    ],
    { responses: [response("water", true), response("plan", true)] },
  );
  h.api.getCurrentRitual.mockResolvedValue(state(answered));
  h.api.recordRitualAction.mockRejectedValueOnce(new Error("offline"));
  mount();
  const sheet = await openSheet();
  expect(within(sheet).getByRole("checkbox", { name: "Drink water" })).toBeChecked();
  fireEvent.click(within(sheet).getByRole("button", { name: "Done" }));
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t finish this check-in", {
      id: "toast-1",
      description: errorMessage(new Error("offline")),
    }),
  );
  expect(h.toast.loading).toHaveBeenCalledWith("Finishing check-in…");
  expect(screen.getByRole("dialog")).toBeVisible();
});

it("retries a failed ritual read from its Sonner error and clears it on recovery", async () => {
  h.api.getCurrentRitual.mockRejectedValueOnce(new Error("offline"));
  mount();
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  const retry = h.toast.error.mock.lastCall?.[1]?.action;
  expect(retry?.label).toBe("Retry");
  await act(async () => retry?.onClick());
  expect(await screen.findByRole("group", { name: "Morning" })).toBeVisible();
  expect(h.toast.dismiss).toHaveBeenCalledWith("today-ritual-owner");
});

it("offers no Done for a ritual whose steps are all required", async () => {
  mount();
  const sheet = await openSheet();
  expect(within(sheet).getByRole("checkbox", { name: "Drink water" })).toBeVisible();
  expect(within(sheet).queryByRole("button", { name: "Done" })).toBeNull();
});

it("finishes the ritual and closes the checklist when the last answer completes it", async () => {
  const answered = { ...morning, responses: [response("water", true)] };
  h.api.getCurrentRitual.mockResolvedValue(state(answered));
  h.api.saveRitualResponse.mockResolvedValue(
    state({
      ...answered,
      status: "completed",
      revision: 3,
      responses: [response("water", true), response("plan", true)],
    }),
  );
  mount();
  const sheet = await openSheet();
  fireEvent.click(within(sheet).getByRole("checkbox", { name: "Pick one thing" }));
  await waitFor(() => expect(h.toast.success).toHaveBeenCalledWith("Morning complete"));
  expect(h.toast.success).toHaveBeenCalledOnce();
  expect(h.api.recordRitualAction).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(screen.queryByRole("group", { name: "Morning" })).toBeNull());
  expect(screen.queryByText(/complete/)).toBeNull();
});

/** Skips the card and returns the Undo action from the Sonner success. */
async function skipForUndo() {
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Skip morning" }));
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Morning skipped", {
      id: "toast-1",
      duration: ritualSkipUndoMs,
      action: { label: "Undo", onClick: expect.any(Function) },
    }),
  );
  expect(h.toast.loading).toHaveBeenCalledWith("Skipping check-in…");
  await waitFor(() => expect(screen.queryByRole("group", { name: "Morning" })).toBeNull());
  expect(screen.queryByText(/skipped/)).toBeNull();
  const undo = h.toast.success.mock.lastCall?.[1]?.action;
  expect(undo?.label).toBe("Undo");
  h.api.recordRitualAction.mockClear();
  h.toast.success.mockClear();
  return undo as Action;
}

it("reopens a skipped ritual from the ten-second Undo on its Sonner result", async () => {
  const undo = await skipForUndo();
  h.api.recordRitualAction.mockResolvedValueOnce({
    outcome: "applied",
    state: state({ ...morning, revision: 4 }),
  });
  await act(async () => undo.onClick());
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Morning is open again", { id: "toast-1" }),
  );
  expect(h.toast.loading).toHaveBeenLastCalledWith("Reopening the ritual…");
  // The undo carries the revision of the skipped occurrence the cache holds.
  expect(h.api.recordRitualAction).toHaveBeenCalledWith(
    "occurrence",
    expect.objectContaining({ kind: "undo_skip", deviceId: "device", expectedRevision: 2 }),
  );
  expect(await screen.findByRole("group", { name: "Morning" })).toBeVisible();
  expect(screen.queryByText(/open again/)).toBeNull();
});

it("says through Sonner when a skipped ritual can no longer be reopened", async () => {
  const undo = await skipForUndo();
  h.api.recordRitualAction.mockResolvedValueOnce({
    outcome: "conflict",
    state: state({ ...morning, status: "skipped", revision: 4 }),
  });
  await act(async () => undo.onClick());
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("This ritual can no longer be reopened.", {
      id: "toast-1",
    }),
  );
  expect(h.toast.success).not.toHaveBeenCalled();

  // A failed request reports the same, with its reason.
  h.api.recordRitualAction.mockRejectedValueOnce(new Error("offline"));
  await act(async () => undo.onClick());
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenLastCalledWith("This ritual can no longer be reopened.", {
      id: "toast-1",
      description: errorMessage(new Error("offline")),
    }),
  );

  // Once the cached occurrence is no longer the skipped one, Undo sends nothing.
  h.api.recordRitualAction.mockClear();
  for (const client of clients)
    client.setQueryData(["today", "owner", "ritual"], {
      state: state({ ...morning, id: "next" }),
      receivedAt: Date.now(),
    });
  await act(async () => undo.onClick());
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(3));
  expect(h.toast.error).toHaveBeenLastCalledWith("This ritual can no longer be reopened.", {
    id: "toast-1",
  });
  expect(h.api.recordRitualAction).not.toHaveBeenCalled();
  expect(screen.queryByText(/reopened/)).toBeNull();
});

it("shows a Show step's live source and records Done for a Decide step", async () => {
  const steps: RitualStep[] = [
    {
      id: "money",
      label: "Left to spend",
      kind: "checkbox",
      type: "show",
      source: "finances.left_to_spend",
    },
    {
      id: "needs",
      label: "What needs you",
      kind: "checkbox",
      type: "decide",
      source: "today.needs_you",
    },
  ];
  const ritual = occurrence(steps);
  h.api.getCurrentRitual = vi.fn(async () => state(ritual));
  h.api.getFinanceGlance = vi.fn(async () => ({
    headline: "You’re okay",
    reason: null,
    currencyCode: "USD",
    leftToSpend: { amountCents: 42000, untilDate: "2026-12-15" },
    nextBill: null,
    openQuestions: 0,
  }));
  h.api.getTodayGlance = vi.fn(async () => ({
    needsYou: [{ id: "n1", title: "Reply to Dana", context: null, path: "/mail/1" }],
  }));
  h.api.saveRitualResponse = vi.fn(async () => state({ ...ritual, status: "completed" }));
  mount();
  const sheet = await openSheet();
  expect(await within(sheet).findByText("$420.00 left to spend")).toBeTruthy();
  fireEvent.click(await within(sheet).findByRole("link", { name: "Reply to Dana" }));
  expect(h.open).toHaveBeenCalledWith("/mail/1");
  fireEvent.click(await screen.findByRole("button", { name: "Open morning" }));
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Done deciding" }),
  );
  await waitFor(() => expect(h.api.saveRitualResponse).toHaveBeenCalled());
  expect(saved(0)[1]).toBe("needs");
  expect(saved(0)[2]).toMatchObject({ value: true, submitted: true });
});

it("shows the due ritual as a Live Activity and ends it once the ritual is skipped", async () => {
  mount();
  await waitFor(() =>
    expect(h.live).toHaveBeenLastCalledWith({
      ritualId: "occurrence",
      title: "Morning",
      phase: "morning",
      stepCount: 2,
      endsAt: "2026-12-07T23:00:00Z",
    }),
  );
  fireEvent.click(await screen.findByRole("button", { name: "Skip morning" }));
  await waitFor(() => expect(h.live).toHaveBeenLastCalledWith(null));
  expect(screen.queryByRole("button", { name: "Open morning" })).toBeNull();
});

it("keeps the Live Activity off for a ritual whose setting is off", () => {
  const quiet = occurrence([checkbox("water", "Drink water")], {}, "evening");
  quiet.definition.liveActivity = false;
  expect(ritualLiveActivity(quiet)).toBeNull();
  expect(ritualLiveActivity(null)).toBeNull();
  const evening = occurrence([checkbox("water", "Drink water")], {}, "evening");
  expect(ritualLiveActivity(evening)).toMatchObject({ phase: "evening", stepCount: 1 });
});
