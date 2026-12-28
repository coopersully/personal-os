// @vitest-environment jsdom

import type { CalendarEvent } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CalendarTimePicker } from "./calendar-time-picker";
import { draftFromEvent, draftProblem } from "./event-draft";

vi.mock(
  "../../components/forms/planning-picker",
  () => import("../../components/forms/planning-picker.ios"),
);

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("../../theme", () => ({
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, page: 20 },
  radius: { control: 8, panel: 16 },
  touchTarget: 44,
  workspaceColor: () => "blue",
  useTheme: () => ({ ink: "black", secondary: "gray", information: "blue" }),
}));
const h = vi.hoisted(() => ({
  value: undefined as Date | undefined,
  zone: "",
  nativeChange: undefined as undefined | ((event: unknown, date: Date) => void),
}));
vi.mock("@expo/ui/community/datetime-picker", () => ({
  default: ({
    onChange,
    disabled,
    value,
    timeZoneName,
  }: {
    onChange: (event: unknown, date: Date) => void;
    disabled?: boolean;
    value: Date;
    timeZoneName: string;
  }) => {
    h.value = value;
    h.zone = timeZoneName;
    if (!disabled) h.nativeChange = onChange;
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => onChange({}, new Date("2026-11-10T01:30:00Z"))}
      >
        Pick date
      </button>
    );
  },
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it("keeps a valid future 02:30 clock on today's New York gap day", () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-03-08T07:30:00Z"));
  const original = {
    title: "Series",
    calendarId: "work",
    provider: "local",
    allDay: false,
    timezone: "America/New_York",
    startsAt: "2026-03-15T06:30:00.000Z",
    endsAt: "2026-03-15T07:30:00.000Z",
    location: null,
    notes: null,
  } as CalendarEvent;
  const draft = draftFromEvent(original, "Europe/London");
  expect(draft.startTime).toBe("02:30");
  expect(draftProblem(draft, "Europe/London")).toBeNull();
  const change = vi.fn();
  render(<CalendarTimePicker label="Start time" value={draft.startTime} onChange={change} />);
  fireEvent.click(screen.getByRole("button", { name: /Start time, .*2:30/ }));
  expect(h.zone).toBe("UTC");
  expect(h.value?.toISOString()).toBe("2026-03-08T02:30:00.000Z");
  act(() => h.nativeChange?.({}, new Date("2026-03-08T02:45:00Z")));
  expect(change).toHaveBeenCalledWith("02:45");
  expect(
    draftProblem({ ...draft, startDate: "2026-03-08", endDate: "2026-03-08" }, "Europe/London"),
  ).toContain("The clocks skip");
});
