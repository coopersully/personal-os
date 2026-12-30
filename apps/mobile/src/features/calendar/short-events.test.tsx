// @vitest-environment jsdom
import type { CalendarEvent } from "@personal-os/domain";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps, CSSProperties, PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { CalendarScreen } from "./workspace";

/* Events of a few minutes, one after another, on the website and the Mac. */

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const zone = "America/New_York";
const day = { year: 2026, month: 11, day: 17 };
const h = vi.hoisted(() => ({ events: [] as unknown[] }));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  // Shows where each block is drawn, which the shared stand-in leaves out.
  Pressable: ({
    children,
    accessibilityLabel,
    style,
    testID,
  }: PropsWithChildren<{
    accessibilityLabel?: string;
    style?: CSSProperties;
    testID?: string;
  }>) => (
    <button
      type="button"
      aria-label={accessibilityLabel}
      data-testid={testID}
      style={testID ? style : undefined}
    >
      {children}
    </button>
  ),
}));
vi.mock("expo-router", () => ({ router: {} }));
vi.mock("../../components/connection-alert", () => ({ ConnectionAlert: () => null }));
vi.mock("../../components/connection-problems", () => ({
  useConnectionProblems: () => ({ known: true, problems: [] }),
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("react-native-svg", () => ({ default: "svg" }));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/picture-screen", () => ({ hasPictures: false }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("./held-event", async () => {
  const { Pressable } = await import("react-native");
  return {
    EventRecordRow: () => null,
    EventPressable: ({
      style,
      ...props
    }: ComponentProps<typeof Pressable> & { style: (state: { pressed: boolean }) => object }) => (
      <Pressable {...props} style={style({ pressed: false })} />
    ),
  };
});
vi.mock("./calendar-picker", () => ({ CalendarPicker: () => null }));
vi.mock("./month-picker", () => ({ MonthPicker: () => null }));
vi.mock("./phone-calendar", () => ({ PhoneCalendar: () => null }));
vi.mock("./task-items", () => ({ DayTaskItems: () => null }));
vi.mock("./agenda-days", () => ({ AgendaDays: () => null }));
vi.mock("./today-view", () => ({ TodayView: () => null }));
vi.mock("./data", () => ({
  useCalendarScope: () => ({ timeZone: zone }),
  useToday: () => day,
  useWeekStart: () => "sunday",
  useNow: () => new Date("2026-11-17T17:00:00.000Z"),
  useCalendarEvents: () => ({ data: h.events }),
  useCalendarToday: () => ({}),
  useCalendars: () => ({
    data: [{ id: "work", name: "Work", provider: "local", isSelected: true, isWritable: true }],
  }),
  useCalendarTaskItems: () => ({ data: [] }),
  useCalendarRefresh: () => async () => {},
  useTasksInCalendar: () => ({ shown: false, ready: true, toggle: () => {} }),
}));

const event = (title: string, from: string, to: string) =>
  ({
    id: title,
    title,
    startsAt: `2026-11-17T${from}:00.000Z`,
    endsAt: `2026-11-17T${to}:00.000Z`,
    allDay: false,
    provider: "google",
    calendarId: "work",
    timezone: zone,
    status: "confirmed",
    recurrence: [],
    location: null,
  }) as unknown as CalendarEvent;
h.events = [
  event("Standup", "14:00", "14:15"),
  event("Check-in", "14:15", "14:30"),
  event("Review", "14:30", "15:30"),
  event("Interview", "15:00", "15:45"),
];

function blocks() {
  return screen.getAllByTestId("calendar-timeline-event").map((block) => {
    const { top, height, left, width } = block.style;
    const [y, tall, x, wide] = [top, height, left, width].map(Number.parseFloat) as number[];
    return { name: block.getAttribute("aria-label") ?? "", y, tall, x, wide };
  });
}

afterEach(cleanup);

it("draws no short event over the next one in Day", () => {
  render(<CalendarScreen browser={{ day, view: "Day" } as never} />);
  const drawn = blocks();
  expect(drawn).toHaveLength(4);
  for (const one of drawn)
    for (const other of drawn)
      if (one !== other && one.x < other.x + other.wide && other.x < one.x + one.wide)
        expect(one.y + one.tall <= other.y || other.y + other.tall <= one.y).toBe(true);
  // Only events at the same time are said to overlap.
  expect(
    drawn.filter(({ name }) => name.endsWith("overlaps another event")).map(({ name }) => name),
  ).toEqual([expect.stringMatching(/^Review/), expect.stringMatching(/^Interview/)]);
});
