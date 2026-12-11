// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import type { RitualOccurrence, RitualState, RitualStep } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { errorMessage } from "../tasks/data";
import { TodayRitualCard } from "./ritual-card";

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
  toast: {
    loading: vi.fn(() => "toast-1"),
    success: vi.fn(),
    error: vi.fn((_title: string, _options?: { action?: Action }) => undefined),
    dismiss: vi.fn(),
  },
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("expo-crypto", () => ({ randomUUID: () => "00000000-0000-4000-8000-0000000000aa" }));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../rituals/device", () => ({ ritualDeviceId: async () => "device" }));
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
  kind: "morning" | "night" = "morning",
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
      kind,
      title: kind === "night" ? "Night" : "Morning",
      enabled: true,
      time: "07:00",
      timeZone: "UTC",
      revision: 1,
      enabledAt: "2026-11-01T00:00:00Z",
      steps,
    },
    status: "pending",
    revision: 2,
    snoozedUntil: null,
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
  snoozeCount: 0,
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
async function openSheet(name = "morning check-in") {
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

it("names an evening check-in, counts one step and keeps a one-day streak quiet", async () => {
  const evening = occurrence(
    [{ id: "mood", label: "Mood", kind: "multiple_choice", options: ["Good", "Low"] }],
    {},
    "night",
  );
  h.api.getCurrentRitual.mockResolvedValue(state(evening, 1));
  h.api.saveRitualResponse.mockResolvedValue(
    state({ ...evening, responses: [response("mood", "Good")] }, 1),
  );
  mount();
  const card = await screen.findByRole("group", { name: "Evening check-in" });
  expect(within(card).getByText("1 step")).toBeVisible();
  expect(within(card).queryByText(/streak/)).toBeNull();

  const sheet = await openSheet("evening check-in");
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
  fireEvent.click(within(sheet).getByRole("button", { name: "Close Evening check-in" }));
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
  fireEvent.click(screen.getByRole("button", { name: "Skip morning check-in" }));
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
  const skip = await screen.findByRole("button", { name: "Skip morning check-in" });
  h.api.recordRitualAction.mockResolvedValueOnce({ outcome: "stale", state: state(morning) });
  fireEvent.click(skip);
  await waitFor(() =>
    expect(h.toast.error).toHaveBeenLastCalledWith("This check-in changed", {
      id: "toast-1",
      description: "Open it again to continue.",
    }),
  );

  h.api.recordRitualAction.mockClear();
  h.api.recordRitualAction.mockResolvedValue({ outcome: "conflict", state: state(morning) });
  await waitFor(() => expect(skip).toBeEnabled());
  fireEvent.click(skip);
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledTimes(2));
  expect(h.api.recordRitualAction).toHaveBeenCalledTimes(2);
  expect(h.toast.error).toHaveBeenLastCalledWith("This check-in changed", expect.anything());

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
  expect(screen.getByRole("group", { name: "Morning check-in" })).toBeVisible();
});

it("keeps the checklist open when Done fails", async () => {
  const answered = {
    ...morning,
    responses: [response("water", true), response("plan", true)],
  };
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
  expect(await screen.findByRole("group", { name: "Morning check-in" })).toBeVisible();
  expect(h.toast.dismiss).toHaveBeenCalledWith("today-ritual-owner");
});
