// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import {
  type RitualOccurrence,
  type RitualState,
  type RitualStep,
  ritualIsFullyAnswered,
  ritualSkipUndoMs,
  type TodayGlance,
} from "@personal-os/domain";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { errorMessage } from "../tasks/data";
import { afterRitual, marksThatFit, ritualLiveActivity, TodayRitualCard } from "./ritual-card";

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
  params: {} as { ritual?: string },
  setParams: vi.fn(),
  live: vi.fn(async (_ritual: unknown) => null),
  toast: {
    loading: vi.fn(() => "toast-1"),
    success: vi.fn((_title: string, _options?: { id?: string; action?: Action }) => undefined),
    error: vi.fn((_title: string, _options?: { action?: Action }) => undefined),
    dismiss: vi.fn(),
  },
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("expo-router", () => ({
  router: { setParams: h.setParams },
  useLocalSearchParams: () => h.params,
}));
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
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("expo-haptics", () => ({
  impactAsync: vi.fn(async () => {}),
  notificationAsync: vi.fn(async () => {}),
  ImpactFeedbackStyle: { Light: "light" },
  NotificationFeedbackType: { Success: "success" },
}));
vi.mock("../../components/glass-surface", async () => ({
  GlassSurface: (await import("../../../test/native")).View,
}));
vi.mock("../../components/keyboard-avoiding-page", async () => ({
  KeyboardAvoidingPage: (await import("../../../test/native")).View,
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

const today = (parts: object = {}) => ({
  verdict: { kind: "clear", count: 0, lastCheckedAt: null, uncheckedWorkspace: null },
  needsYou: [],
  checklist: [],
  nextEvent: null,
  agentConnected: false,
  timeZone: "UTC",
  ...parts,
});

const clients: QueryClient[] = [];
function mount() {
  const client = new QueryClient({
    // As the app sets it (tasks/data.tsx).
    defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
  });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <TodayRitualCard />
    </QueryClientProvider>,
  );
}
const card = (name = "Morning") =>
  screen.findByRole("button", { name: new RegExp(`^${name}\\. `) });
const noCard = (name = "Morning") =>
  waitFor(() =>
    expect(screen.queryByRole("button", { name: new RegExp(`^${name}\\. `) })).toBeNull(),
  );
type Sheet = ReturnType<typeof within>;
async function openSheet(name = "Morning"): Promise<Sheet> {
  fireEvent.click(await card(name));
  return within(screen.getByRole("dialog"));
}
const press = (sheet: Sheet, name: string) => fireEvent.click(sheet.getByRole("button", { name }));
/** A step's tile, whatever its second line says. */
const tile = (sheet: Sheet, label: string) =>
  sheet
    .getAllByLabelText(new RegExp(`^${label.replace("?", "\\?")}, `))
    .find((element: HTMLElement) => element.tagName === "BUTTON") as HTMLElement;
const tap = (sheet: Sheet, label: string) => fireEvent.click(tile(sheet, label));
const steps = (current: RitualOccurrence) => current.definition.steps;
/** Saves like the API: the answer lands, and the ritual completes once every step has one. */
function serve(first: RitualOccurrence, streak = 4) {
  let current = first;
  h.api.getCurrentRitual.mockImplementation(async () => state(current, streak));
  h.api.saveRitualResponse.mockImplementation(async (_id, stepId, input) => {
    current = {
      ...current,
      revision: current.revision + 1,
      responses: [
        ...current.responses.filter((row) => row.stepId !== stepId),
        { ...response(stepId, input.value), submitted: input.submitted },
      ],
    };
    const read = (step: RitualStep) =>
      step.type !== "show" || current.responses.some((row) => row.stepId === step.id && row.value);
    if (ritualIsFullyAnswered(current) && steps(current).every(read))
      current = { ...current, status: "completed" };
    return state(current, streak);
  });
  h.api.recordRitualAction.mockImplementation(async (_id, { kind }) => {
    current = { ...current, status: kind === "skip" ? "skipped" : "completed" };
    return { outcome: "applied", state: state(current, streak) };
  });
}
const saved = (index: number) =>
  h.api.saveRitualResponse.mock.calls[index] as [string, string, Record<string, unknown>];

beforeEach(() => {
  h.params = {};
  h.setParams.mockClear();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-07T08:00:00Z"));
  h.api = {
    getCurrentRitual: vi.fn(async () => state(morning)),
    getTodayGlance: vi.fn(async () => today()),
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

it("catches up with a step checked on the Lock Screen as soon as nohmi opens", async () => {
  mount();
  expect(await card()).toHaveAccessibleName(/^Morning\. 2 left, any order\. Drink water\. /);
  act(() => focusManager.setFocused(false));
  h.api.getCurrentRitual.mockResolvedValue(
    state({ ...morning, revision: 3, responses: [response("water", true)] }),
  );
  act(() => focusManager.setFocused(true));
  await waitFor(async () =>
    expect(await card()).toHaveAccessibleName(/^Morning\. One left\. Drink water, done\. /),
  );
  focusManager.setFocused(undefined);
});

it("says what is left on the card, and the whole card opens it", async () => {
  serve({ ...morning, responses: [response("water", true)] });
  mount();
  expect(await card()).toHaveAccessibleName("Morning. One left. Drink water, done. Pick one thing");
  expect(screen.getByText("Morning · 4-day streak")).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
  const sheet = await openSheet();
  expect(sheet.getByText("One left")).toBeVisible();
  press(sheet, "Close");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(h.api.saveRitualResponse).not.toHaveBeenCalled();
});

it("keeps a one-day streak quiet, and counts the marks that don't fit", async () => {
  serve(occurrence(Array.from({ length: 9 }, (_, n) => checkbox(`s${n}`, `Step ${n}`))), 1);
  mount();
  await card();
  expect(screen.getByText("Morning")).toBeVisible();
  expect(screen.getByText("+3")).toBeVisible();
});

it("shows only as many marks as fit across the card", () => {
  // The card on a 320, 390 and 1100 point wide page, and before it has been measured.
  expect([284, 354, 620, 0].map(marksThatFit)).toEqual([6, 7, 7, 7]);
});

it("says so when a ritual has only one step", async () => {
  serve(occurrence([checkbox("water", "Drink water")]));
  mount();
  expect(await card()).toHaveAccessibleName("Morning. One thing to do. Drink water");
});

it("takes the steps in any order, and says so when the last one finishes it", async () => {
  serve(morning);
  mount();
  const sheet = await openSheet();
  expect(sheet.getByText("Good morning")).toBeVisible();
  expect(sheet.getByText("Any order. Skip what you like.")).toBeVisible();
  // The last step first.
  tap(sheet, "Pick one thing");
  // It shows before the answer has been saved, with the time it was done.
  expect(tile(sheet, "Pick one thing")).toHaveAttribute("aria-checked", "true");
  expect(sheet.getByText(/^8:00\sAM$/)).toBeVisible();
  expect(sheet.getByText("One left")).toBeVisible();
  tap(sheet, "Drink water");
  expect(await sheet.findByText("Morning done")).toBeVisible();
  expect([saved(0), saved(1)]).toEqual([
    [
      "occurrence",
      "plan",
      expect.objectContaining({ value: true, submitted: true, expectedRevision: 2 }),
    ],
    ["occurrence", "water", expect.objectContaining({ expectedRevision: 3 })],
  ]);
  // A finished ritual is settled, so its ticks can't be taken back.
  expect(tile(sheet, "Drink water")).toBeDisabled();
  press(sheet, "Back to today");
  expect(screen.queryByRole("dialog")).toBeNull();
  await noCard();
  // The screen said it; no toast repeats it.
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.api.recordRitualAction).not.toHaveBeenCalled();
});

it("takes a tick back with a second tap", async () => {
  serve(morning);
  mount();
  const sheet = await openSheet();
  tap(sheet, "Drink water");
  tap(sheet, "Drink water");
  expect(tile(sheet, "Drink water")).toHaveAttribute("aria-checked", "false");
  await waitFor(() => expect(h.api.saveRitualResponse).toHaveBeenCalledTimes(2));
  expect(saved(1)[2]).toEqual(expect.objectContaining({ value: false }));
});

it("doesn't take back the last tick while it is finishing the ritual", async () => {
  serve(occurrence([checkbox("water", "Drink water")]));
  mount();
  const sheet = await openSheet();
  tap(sheet, "Drink water");
  tap(sheet, "Drink water");
  expect(tile(sheet, "Drink water")).toHaveAttribute("aria-checked", "true");
  expect(await sheet.findByText("Morning done")).toBeVisible();
  expect(h.api.saveRitualResponse).toHaveBeenCalledOnce();
});

it("leaves another step open when a slow one finishes behind it", async () => {
  const step = (id: string, label: string, extra: object = {}): RitualStep => ({
    ...checkbox(id, label),
    kind: "short_text",
    ...extra,
  });
  serve(
    occurrence([step("sort", "Sort", { suggest: "today.sort" }), step("mind", "On your mind")]),
  );
  let finish = () => {};
  const item = {
    kind: "task",
    record: { id: "a", title: "Deck", lifecycle: "open", revision: 1, dueAt: null },
  };
  Object.assign(h.api, {
    listTaskWorkspace: vi.fn(async () => ({
      items: [{ ...item, record: { ...item.record, workDay: "2026-12-07", scheduledAt: null } }],
      nextCursor: null,
    })),
    completeTask: vi.fn(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ ...item.record, revision: 2 });
        }),
    ),
  });
  mount();
  const sheet = await openSheet();
  tap(sheet, "Sort");
  fireEvent.click(await sheet.findByRole("checkbox", { name: "Deck" }));
  press(sheet, "Done");
  press(sheet, "Back");
  tap(sheet, "On your mind");
  const words = sheet.getByRole("textbox", { name: "On your mind" });
  fireEvent.change(words, { target: { value: "Half a thought" } });
  finish();
  await waitFor(() => expect(h.api.saveRitualResponse).toHaveBeenCalledOnce());
  expect(saved(0)[1]).toBe("sort");
  expect(sheet.getByDisplayValue("Half a thought")).toBeVisible();
});

it("finishes early without a toast, leaving the rest undone", async () => {
  serve(morning);
  mount();
  const sheet = await openSheet();
  expect(sheet.queryByRole("button", { name: "Finish here" })).toBeNull();
  tap(sheet, "Drink water");
  expect(sheet.queryByRole("button", { name: "Skip today" })).toBeNull();
  press(sheet, "Finish here");
  expect(await sheet.findByText("Morning done")).toBeVisible();
  expect(h.api.recordRitualAction).toHaveBeenCalledWith(
    "occurrence",
    expect.objectContaining({ kind: "complete" }),
  );
  expect(tile(sheet, "Pick one thing")).toHaveAttribute("aria-checked", "false");
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(h.toast.loading).not.toHaveBeenCalled();
});

it("answers a question with one choice, and opens it again on that answer", async () => {
  serve(
    occurrence(
      [
        { id: "mood", label: "Mood", kind: "multiple_choice", options: ["Good", "Low"] },
        checkbox("teeth", "Brush teeth"),
      ],
      {},
      "evening",
    ),
  );
  mount();
  const sheet = await openSheet("Evening");
  expect(sheet.getByText("Good evening")).toBeVisible();
  tap(sheet, "Mood");
  expect(sheet.getByRole("button", { name: "Done" })).toBeDisabled();
  fireEvent.click(sheet.getByRole("radio", { name: "Good" }));
  press(sheet, "Done");
  // Back on the tiles, with the answer on its tile.
  expect(tile(sheet, "Mood")).toHaveAccessibleName("Mood, done, Good");
  await waitFor(() => expect(saved(0)[2]).toEqual(expect.objectContaining({ value: "Good" })));
  tap(sheet, "Mood");
  expect(sheet.getByRole("radio", { name: "Good" })).toHaveAttribute("aria-checked", "true");
  press(sheet, "Back");
  expect(tile(sheet, "Brush teeth")).toBeVisible();
  expect(h.api.saveRitualResponse).toHaveBeenCalledOnce();
});

it("takes only a valid typed answer, and a time the way people write it", async () => {
  serve(
    occurrence([
      { id: "wake", label: "Wake time", kind: "time" },
      { id: "sleep", label: "Hours slept", kind: "number" },
      { id: "trip", label: "Next trip", kind: "date" },
      checkbox("water", "Drink water"),
    ]),
  );
  mount();
  const sheet = await openSheet();
  const type = (label: string, value: string) =>
    fireEvent.change(sheet.getByRole("textbox", { name: label }), { target: { value } });
  const enter = (label: string) =>
    fireEvent.keyDown(sheet.getByRole("textbox", { name: label }), { key: "Enter" });
  tap(sheet, "Wake time");
  type("Wake time", "25:00");
  expect(sheet.getByRole("button", { name: "Done" })).toBeDisabled();
  enter("Wake time");
  type("Wake time", "7:05");
  press(sheet, "Done");
  tap(sheet, "Hours slept");
  type("Hours slept", "7.5");
  enter("Hours slept");
  await waitFor(() => expect(tile(sheet, "Next trip")).toBeVisible());
  tap(sheet, "Next trip");
  type("Next trip", "2026-12-20");
  press(sheet, "Done");
  await waitFor(() => expect(h.api.saveRitualResponse).toHaveBeenCalledTimes(3));
  expect([0, 1, 2].map((index) => saved(index)[2].value)).toEqual(["07:05", "7.5", "2026-12-20"]);
});

it("runs a timer step on its own clock", async () => {
  serve(
    occurrence([{ ...checkbox("stretch", "Stretch"), timerMinutes: 5 }, checkbox("eat", "Eat")]),
  );
  mount();
  const sheet = await openSheet();
  expect(tile(sheet, "Stretch")).toHaveAccessibleName("Stretch, 5 minute timer");
  tap(sheet, "Stretch");
  expect(sheet.getByRole("button", { name: "5:00 left. Start" })).toBeVisible();
  press(sheet, "Start");
  vi.setSystemTime(new Date("2026-12-07T08:01:00Z"));
  press(sheet, "Pause");
  expect(sheet.getByRole("button", { name: "4:00 left. Resume" })).toBeVisible();
  press(sheet, "Done");
  expect(tile(sheet, "Stretch")).toHaveAccessibleName("Stretch, done, 5 min");
});

it("reads a step to look at, and only then finishes the ritual", async () => {
  const look: RitualStep = {
    ...checkbox("look", "Look at today"),
    type: "show",
    source: "today.needs_you",
  };
  serve(occurrence([look, checkbox("water", "Drink water")]));
  mount();
  const sheet = await openSheet();
  tap(sheet, "Drink water");
  await waitFor(() => expect(h.api.saveRitualResponse).toHaveBeenCalled());
  expect(sheet.getByText("One left")).toBeVisible();
  tap(sheet, "Look at today");
  press(sheet, "Done");
  expect(await sheet.findByText("Morning done")).toBeVisible();
  expect(saved(0)[2].tracksReading).toBe(true);
  expect(saved(1)[1]).toBe("look");
  // It can still be read after that, and nothing is saved again.
  tap(sheet, "Look at today");
  press(sheet, "Done");
  expect(tile(sheet, "Look at today")).toBeVisible();
  expect(h.api.saveRitualResponse).toHaveBeenCalledTimes(2);
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("keeps what was typed when its save fails", async () => {
  serve(
    occurrence([{ id: "note", label: "Note", kind: "short_text" }, checkbox("water", "Water")]),
  );
  h.api.saveRitualResponse.mockRejectedValueOnce(new Error("offline"));
  mount();
  const sheet = await openSheet();
  tap(sheet, "Note");
  fireEvent.change(sheet.getByRole("textbox", { name: "Note" }), { target: { value: "Slept" } });
  press(sheet, "Keep it");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  await waitFor(() =>
    expect(tile(sheet, "Note")).toHaveAccessibleName("Note, Not saved. Try again"),
  );
  tap(sheet, "Note");
  expect(sheet.getByRole("textbox", { name: "Note" })).toHaveValue("Slept");
});

it("ends on what the day needs, and starts clean when another ritual comes due", async () => {
  expect(afterRitual(undefined, new Date())).toBeNull();
  const glance = {
    verdict: { kind: "needs_you", count: 3 },
    nextEvent: null,
    agentConnected: false,
    timeZone: "UTC",
  } as unknown as TodayGlance;
  expect(afterRitual(glance, new Date())).toBe("3 things need you.");
  expect(
    afterRitual(
      {
        ...glance,
        verdict: { ...glance.verdict, kind: "clear", count: 0 },
        tomorrowEvent: {
          recordId: "e",
          title: "Standup",
          startsAt: "2026-12-08T09:00:00Z",
          endsAt: "2026-12-08T09:30:00Z",
          location: null,
          leaveBy: null,
          path: "/calendar",
        },
      },
      new Date("2026-12-07T21:00:00Z"),
    ),
  ).toBe("Tomorrow starts at 9:00 with Standup.");

  serve(morning);
  mount();
  await openSheet();
  await act(async () => {
    for (const client of clients)
      client.setQueryData(["today", "owner", "ritual"], {
        state: state(occurrence([checkbox("teeth", "Brush teeth")], { id: "next" }, "evening")),
        receivedAt: Date.now(),
      });
  });
  expect(await card("Evening")).toBeVisible();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("raises one Sonner error for an answer that fails for a reason other than a conflict", async () => {
  h.api.saveRitualResponse.mockRejectedValueOnce(new Error("offline"));
  mount();
  const sheet = await openSheet();
  tap(sheet, "Drink water");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t save this answer", {
      description: errorMessage(new Error("offline")),
    }),
  );
  expect(h.api.getCurrentRitual).toHaveBeenCalledOnce();
  expect(screen.queryByText(/Couldn’t save/)).toBeNull();
  // Its answer was never saved, so the step is open again.
  await waitFor(() => expect(tile(sheet, "Drink water")).toHaveAttribute("aria-checked", "false"));

  // A conflict that persists after the one reread also ends in that single error.
  const conflict = () =>
    new ApiClientError({ code: "conflict", message: "This ritual changed.", status: 409 });
  h.api.saveRitualResponse.mockRejectedValueOnce(conflict()).mockRejectedValueOnce(conflict());
  tap(sheet, "Drink water");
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
  tap(sheet, "Drink water");
  tap(sheet, "Pick one thing");
  await waitFor(() => expect(release).toBeDefined());
  await act(async () => release?.());
  // The replacement is a new visit: the screen closes and the late answer goes nowhere.
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(h.api.saveRitualResponse).toHaveBeenCalledOnce();
  expect(h.toast.error).not.toHaveBeenCalled();
});

it("reports a Skip that changed, kept conflicting or failed, keeping the card", async () => {
  mount();
  const sheet = await openSheet();
  h.api.recordRitualAction.mockResolvedValue({ outcome: "conflict", state: state(morning) });
  press(sheet, "Skip today");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenLastCalledWith("This check-in changed", {
      id: "toast-1",
      description: "Open it again to continue.",
    }),
  );
  // One conflict rereads and reapplies; a second one stops.
  expect(h.api.recordRitualAction).toHaveBeenCalledTimes(2);

  h.api.recordRitualAction.mockRejectedValueOnce(new Error("offline"));
  await waitFor(() => expect(sheet.getByRole("button", { name: "Skip today" })).toBeEnabled());
  press(sheet, "Skip today");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenLastCalledWith("Couldn’t skip this check-in", {
      id: "toast-1",
      description: errorMessage(new Error("offline")),
    }),
  );
  expect(h.toast.success).not.toHaveBeenCalled();
  expect(await card()).toBeVisible();
});

it.each([
  ["morning", "stack calendar tasks"],
  ["evening", "stack calendar tasks finances"],
] as const)(
  "offers waiting choices once the %s chart is done, without making them a step",
  async (template, text) => {
    serve(occurrence([checkbox("water", "Drink water")], {}, template));
    h.api.getTodayGlance.mockResolvedValue(today({ agentConnected: true }));
    mount();
    const sheet = await openSheet(template === "morning" ? "Morning" : "Evening");
    expect(sheet.queryByText(/stack/)).toBeNull();
    tap(sheet, "Drink water");
    expect(await sheet.findByText(text)).toBeVisible();
  },
);

it("leaves the choices to the chart's own Decide step, and out until an agent is connected", async () => {
  serve(morning);
  mount();
  let sheet = await openSheet();
  await waitFor(() => expect(h.api.getTodayGlance).toHaveBeenCalled());
  tap(sheet, "Drink water");
  tap(sheet, "Pick one thing");
  await sheet.findByText("Morning done");
  expect(sheet.queryByText(/stack/)).toBeNull();
  cleanup();
  h.api.getTodayGlance.mockResolvedValue(today({ agentConnected: true }));
  serve(
    occurrence([
      { ...checkbox("decide", "Clear the deck"), type: "decide", source: "today.needs_you" },
    ]),
  );
  mount();
  sheet = await openSheet();
  tap(sheet, "Clear the deck");
  expect(await sheet.findByText("stack calendar tasks")).toBeVisible();
  press(sheet, "Done");
  await sheet.findByText("Morning done");
  expect(sheet.queryByText(/stack/)).toBeNull();
});

it("keeps the ritual open when finishing early fails", async () => {
  serve(
    occurrence(
      [checkbox("water", "Drink water"), { id: "note", label: "Note", kind: "short_text" }],
      { responses: [response("water", true)] },
    ),
  );
  h.api.recordRitualAction.mockReset().mockRejectedValueOnce(new Error("offline"));
  mount();
  const sheet = await openSheet();
  press(sheet, "Finish here");
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenCalledWith("Couldn’t finish this check-in", {
      id: "today-ritual-owner",
      description: errorMessage(new Error("offline")),
    }),
  );
  expect(tile(sheet, "Note")).toBeEnabled();
});

it("retries a failed ritual read from its Sonner error and clears it on recovery", async () => {
  h.api.getCurrentRitual.mockRejectedValueOnce(new Error("offline"));
  mount();
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  const retry = h.toast.error.mock.lastCall?.[1]?.action;
  expect(retry?.label).toBe("Retry");
  await act(async () => retry?.onClick());
  expect(await card()).toBeVisible();
  expect(h.toast.dismiss).toHaveBeenCalledWith("today-ritual-owner");
});

/** Skips the card and returns the Undo action from the Sonner success. */
async function skipForUndo() {
  mount();
  press(await openSheet(), "Skip today");
  await waitFor(() =>
    expect(h.toast.success).toHaveBeenCalledWith("Morning skipped", {
      id: "toast-1",
      duration: ritualSkipUndoMs,
      action: { label: "Undo", onClick: expect.any(Function) },
    }),
  );
  expect(h.toast.loading).toHaveBeenCalledWith("Skipping check-in…");
  expect(screen.queryByRole("dialog")).toBeNull();
  await noCard();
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
  expect(await card()).toBeVisible();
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
  serve(occurrence(steps));
  h.api.getFinanceGlance = vi.fn(async () => ({
    headline: "You’re okay",
    reason: null,
    currencyCode: "USD",
    leftToSpend: { amountCents: 42000, untilDate: "2026-12-15" },
    nextBill: null,
    openQuestions: 0,
  }));
  h.api.getTodayGlance = vi.fn(async () =>
    today({ needsYou: [{ id: "n1", title: "Reply to Dana", context: null, path: "/mail/1" }] }),
  );
  mount();
  const sheet = await openSheet();
  tap(sheet, "Left to spend");
  expect(await sheet.findByText("$420.00 left to spend")).toBeTruthy();
  press(sheet, "Done");
  tap(sheet, "What needs you");
  fireEvent.click(await sheet.findByRole("link", { name: "Reply to Dana" }));
  expect(h.open).toHaveBeenCalledWith("/mail/1");
  expect(screen.queryByRole("dialog")).toBeNull();
  // Coming back lands on the tiles, with this one still to do.
  const again = await openSheet();
  tap(again, "What needs you");
  press(again, "Done");
  await waitFor(() => expect(h.api.saveRitualResponse).toHaveBeenCalledTimes(2));
  expect(saved(1)[1]).toBe("needs");
  expect(saved(1)[2]).toMatchObject({ value: true, submitted: true });
});

it("shows the due ritual as a Live Activity and ends it once the ritual is skipped", async () => {
  mount();
  await waitFor(() =>
    expect(h.live).toHaveBeenLastCalledWith({
      ritualId: "occurrence",
      title: "Morning",
      phase: "morning",
      total: 2,
      done: 0,
      next: [
        { id: "water", name: "Drink water", kind: "check" },
        { id: "plan", name: "Pick one thing", kind: "check" },
      ],
      after: null,
      endsAt: "2026-12-07T23:00:00Z",
    }),
  );
  press(await openSheet(), "Skip today");
  await waitFor(() => expect(h.live).toHaveBeenLastCalledWith(null));
  expect(screen.queryByRole("button", { name: "Open morning" })).toBeNull();
});

it("keeps the Live Activity off for a ritual whose setting is off", () => {
  const quiet = occurrence([checkbox("water", "Drink water")], {}, "evening");
  quiet.definition.liveActivity = false;
  expect(ritualLiveActivity(quiet)).toBeNull();
  expect(ritualLiveActivity(null)).toBeNull();
  const evening = occurrence([checkbox("water", "Drink water")], {}, "evening");
  expect(ritualLiveActivity(evening)).toMatchObject({ phase: "evening", total: 1 });
});

it("tells the Live Activity what is done, what each step takes and what the day still needs", () => {
  const steps: RitualStep[] = [
    checkbox("water", "Drink water"),
    { id: "sleep", label: "How did you sleep?", kind: "short_text" },
    { ...checkbox("day", "Your day"), type: "show", source: "today.glance" },
    { ...checkbox("needs", "What needs you"), type: "decide", source: "today.needs_you" },
  ];
  const started = occurrence(steps, { responses: [response("water", true)] });
  const line = (verdict: object) =>
    ritualLiveActivity(started, { glance: today({ verdict }) as never })?.after;
  expect(ritualLiveActivity(started)).toMatchObject({
    total: 4,
    done: 1,
    next: [
      { id: "sleep", kind: "answer" },
      { id: "day", kind: "show" },
      { id: "needs", kind: "decide" },
    ],
    after: null,
  });
  expect(line({ kind: "needs_you", count: 1 })).toBe("1 thing needs you");
  expect(line({ kind: "needs_you", count: 3 })).toBe("3 things need you");
  expect(line({ kind: "clear", count: 0 })).toBe("Nothing else needs you");
  // Something is unchecked, so this is not an all-clear.
  expect(line({ kind: "stale", count: 0 })).toBeNull();
});

it("opens the due ritual from the Live Activity's link, once", async () => {
  h.params = { ritual: "due" };
  mount();
  expect(await screen.findByRole("dialog")).toBeVisible();
  expect(h.setParams).toHaveBeenCalledWith({ ritual: undefined });
});

it("opens nothing from the link when no ritual is due", async () => {
  h.params = { ritual: "due" };
  h.api.getCurrentRitual?.mockResolvedValue(state(null));
  mount();
  await waitFor(() => expect(h.setParams).toHaveBeenCalledWith({ ritual: undefined }));
  expect(screen.queryByRole("dialog")).toBeNull();
});
