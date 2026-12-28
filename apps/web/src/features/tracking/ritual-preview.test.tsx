// @vitest-environment jsdom
import {
  type RitualDefinition,
  type RitualState,
  ritualDefinitionForDate,
} from "@personal-os/domain";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { nearestPreviewWeekday } from "./ritual-card-header.js";
import { RitualPreviewChecklist } from "./ritual-preview.js";

const mocks = vi.hoisted(() => ({ desktop: vi.fn(), close: vi.fn() }));
vi.mock("../../api.js", () => ({
  api: { getMe: async () => ({ displayName: "Alex Morgan" }) },
  errorMessage: (e: Error) => e.message,
}));
vi.mock("../desktop/bridge.js", () => ({ isDesktop: mocks.desktop }));
vi.mock("../desktop/ritual-bridge.js", () => ({
  showRitualPreview: mocks.close,
  ritualDeviceId: () => "test",
}));
const definition: RitualDefinition = {
  id: "evening",
  owner: "today",
  template: "evening",
  title: "Good evening",
  revision: 2,
  enabled: true,
  enabledAt: "2026-09-29T00:00:00Z",
  trigger: "schedule",
  eventKind: null,
  time: "21:00",
  windowEnds: "next_ritual",
  notify: true,
  liveActivity: true,
  timeZone: "UTC",
  steps: [
    { id: "check", kind: "checkbox", label: "Teeth" },
    { id: "text", kind: "short_text", label: "Reflection" },
    { id: "time", kind: "time", label: "Bedtime" },
    { id: "date", kind: "date", label: "Day" },
    { id: "number", kind: "number", label: "Minutes" },
    { id: "choice", kind: "multiple_choice", label: "Mood", options: ["Good", "Okay"] },
  ],
};
const previewOf = (ritual: RitualDefinition): RitualState => {
  const now = new Date().toISOString();
  const date = now.slice(0, 10);
  return {
    definitions: [ritual],
    serverNow: now,
    syncStatus: "saved",
    preview: true,
    current: {
      id: "preview",
      ritualId: ritual.id,
      definitionRevision: ritual.revision,
      scheduledLocalDate: date,
      timeZone: ritual.timeZone,
      dueAt: now,
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      definition: ritualDefinitionForDate(ritual, date),
      revision: 1,
      status: "pending",
      settledAt: null,
      responses: [],
      actions: [],
    },
  };
};
beforeEach(() => {
  vi.resetAllMocks();
});
afterEach(cleanup);
it("supports all six responses locally and keeps the preview close action available", async () => {
  mocks.desktop.mockReturnValue(true);
  const state = previewOf(definition);
  const close = vi.fn();
  render(<RitualPreviewChecklist initialState={state} onClose={close} />);
  expect(screen.queryByText("Preview only")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "Teeth" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Close Preview" })).toBeEnabled());
  for (const [label, value] of [
    ["Reflection", "A good day"],
    ["Bedtime", "22:30"],
    ["Day", "2026-09-29"],
    ["Minutes", "10"],
  ]) {
    fireEvent.change(screen.getByLabelText(new RegExp(label!)), { target: { value } });
    await waitFor(() => expect(screen.getByRole("radio", { name: "Good" })).toBeEnabled());
  }
  await waitFor(() => expect(screen.getByRole("button", { name: "Close Preview" })).toBeEnabled(), {
    timeout: 2500,
  });
  fireEvent.click(screen.getByRole("radio", { name: "Good" }));
  const complete = await screen.findByRole("button", { name: "Close Preview" });
  fireEvent.click(complete);
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
});
it("closes a preview through its escape or close control", async () => {
  const close = vi.fn();
  const state: RitualState = previewOf(definition);
  render(<RitualPreviewChecklist initialState={state} onClose={close} />);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(close).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Close Preview" }));
  await waitFor(() => expect(close).toHaveBeenCalledTimes(2));
});

it("previews another weekday with its scheduled steps and resets local answers", async () => {
  const state = previewOf({
    ...definition,
    steps: [
      { id: "daily", kind: "checkbox", label: "Daily" },
      { id: "monday", kind: "checkbox", label: "Monday only", days: [1], optional: true },
    ],
  });
  state.current!.scheduledLocalDate = "2026-10-18";
  state.current!.definition = {
    ...definition,
    steps: [{ id: "daily", kind: "checkbox", label: "Daily" }],
  };
  render(<RitualPreviewChecklist initialState={state} onClose={vi.fn()} />);
  expect(await screen.findByText("Good evening, Alex")).toBeInTheDocument();
  expect(screen.getByText("0/1 done")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("checkbox", { name: "Daily" })).toHaveFocus());
  fireEvent.click(screen.getByRole("checkbox", { name: "Daily" }));
  await waitFor(() => expect(screen.getByText("1/1 done")).toBeInTheDocument());
  fireEvent.keyDown(screen.getByRole("button", { name: /Preview weekday/ }), { key: "ArrowDown" });
  fireEvent.click(screen.getByRole("menuitemradio", { name: /^Monday$/ }));
  await waitFor(() =>
    expect(screen.getByRole("checkbox", { name: "Monday only" })).toBeInTheDocument(),
  );
  expect(screen.getByText("0/2 done")).toBeInTheDocument();
});

it("chooses the nearest weekday using the ritual time zone across month boundaries", () => {
  const instant = new Date("2026-11-01T01:00:00Z");
  expect(nearestPreviewWeekday(0, "America/New_York", instant)).toBe("2026-11-01");
  expect(nearestPreviewWeekday(5, "America/New_York", instant)).toBe("2026-10-30");
  expect(nearestPreviewWeekday(6, "America/New_York", instant)).toBe("2026-10-31");
  expect(nearestPreviewWeekday(3, "America/New_York", instant)).toBe("2026-10-28");
});

it("keeps local answers when the same weekday or an unknown ritual is chosen", async () => {
  const state = previewOf({
    ...definition,
    steps: [{ id: "daily", kind: "checkbox", label: "Daily" }],
  });
  const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const today = weekdays[new Date(`${state.current?.scheduledLocalDate}T12:00:00`).getDay()]!;
  const other = weekdays[(weekdays.indexOf(today) + 3) % 7]!;
  render(<RitualPreviewChecklist initialState={{ ...state, definitions: [] }} onClose={vi.fn()} />);
  fireEvent.click(await screen.findByRole("checkbox", { name: "Daily" }));
  await waitFor(() => expect(screen.getByText("1/1 done")).toBeInTheDocument());
  for (const day of [today, other]) {
    fireEvent.keyDown(screen.getByRole("button", { name: /Preview weekday/ }), {
      key: "ArrowDown",
    });
    fireEvent.click(await screen.findByRole("menuitemradio", { name: day }));
    expect(screen.getByText("1/1 done")).toBeInTheDocument();
  }
});
