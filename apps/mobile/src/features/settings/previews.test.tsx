// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import type { PropsWithChildren, ReactElement } from "react";
import { afterEach, expect, it, vi } from "vitest";
import {
  CalendarWindowPreview,
  EventGapPreview,
  LockScreenPreview,
  MailRowsPreview,
  MailWindowPreview,
  MonthEndPreview,
  previewDays,
  SpendingCountsPreview,
  SpendingPagePreview,
  SwipePreview,
  TaskRowPreview,
  TextPreview,
  WeekPreview,
} from "./previews";

const theme = vi.hoisted(() => ({ dark: false }));
vi.mock("react-native", () => {
  type Props = PropsWithChildren<{ testID?: string; style?: unknown; "aria-hidden"?: boolean }>;
  const box = ({ children, testID, style, "aria-hidden": hidden }: Props) => (
    <div data-testid={testID} data-style={JSON.stringify(style)} aria-hidden={hidden}>
      {children}
    </div>
  );
  return {
    View: box,
    Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
    Platform: { OS: "web", select: (from: Record<string, unknown>) => from.web ?? from.default },
    useColorScheme: () => "light",
    useWindowDimensions: () => ({ width: 393, height: 852, fontScale: 1 }),
  };
});
vi.mock("../../components/settings-accent", () => ({ useSettingsAccentColor: () => "#cc0055" }));
vi.mock("../../theme", () => ({
  mixed: (under: string) => under,
  withAlpha: (color: string, alpha: number) => `${color}/${alpha}`,
  useTheme: () => ({
    dark: theme.dark,
    surface: "#eeeeee",
    canvas: "#ffffff",
    ink: "#202024",
    secondary: "#626268",
  }),
}));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <i data-icon={name} />,
}));
afterEach(() => {
  cleanup();
  theme.dark = false;
});
const drawn = (view: ReactElement) => {
  cleanup();
  render(view);
  return screen.getByTestId("settings-preview");
};
/** How many shapes a drawing has, to tell two drawings apart without pinning their pixels. */
const shapes = (view: ReactElement) => drawn(view).querySelectorAll("*").length;

it("starts the week on the chosen day and leaves weekends out", () => {
  expect(previewDays("sunday", true)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  expect(previewDays("monday", true)).toEqual([1, 2, 3, 4, 5, 6, 0]);
  expect(previewDays("sunday", false)).toEqual([1, 2, 3, 4, 5]);
});
it("keeps every drawing away from assistive technology", () => {
  expect(drawn(<TextPreview detail="minimal" />)).toHaveAttribute("aria-hidden", "true");
});
it("changes what it draws with each choice", () => {
  const swipe = drawn(<SwipePreview left="archive" right="none" />);
  expect(within(swipe).getByText("Archive")).toBeInTheDocument();
  expect(within(swipe).queryByText("Read")).toBeNull();
  // More, smaller emails; fewer, taller ones.
  const html = (view: ReactElement) => drawn(view).innerHTML;
  expect(html(<MailRowsPreview density="compact" />)).not.toBe(
    html(<MailRowsPreview density="expanded" />),
  );
  expect(html(<MailRowsPreview density="unknown" />)).toBe(
    html(<MailRowsPreview density="comfortable" />),
  );
  expect(html(<MailWindowPreview layout="split" density="comfortable" listWidth={28} />)).not.toBe(
    html(<MailWindowPreview layout="split" density="comfortable" listWidth={45} />),
  );
  expect(html(<MailWindowPreview layout="split" density="comfortable" listWidth={34} />)).not.toBe(
    html(<MailWindowPreview layout="single" density="comfortable" listWidth={34} />),
  );
  expect(shapes(<WeekPreview startsOn="sunday" tasks />)).toBeGreaterThan(
    shapes(<WeekPreview startsOn="sunday" tasks={false} />),
  );
  const views = ["auto", "day", "month"].map((view) =>
    html(<CalendarWindowPreview view={view} weekends startsOn="monday" now />),
  );
  expect(new Set(views).size).toBe(3);
  expect(shapes(<CalendarWindowPreview view="week" weekends startsOn="monday" now />)).not.toBe(
    shapes(<CalendarWindowPreview view="week" weekends={false} startsOn="monday" now={false} />),
  );
  expect(html(<EventGapPreview before={0} after={0} />)).not.toBe(
    html(<EventGapPreview before={15} after={30} />),
  );
  const spending = ["list", "trends", "rhythm"].map((view) =>
    html(<SpendingPagePreview view={view} />),
  );
  expect(new Set(spending).size).toBe(3);
});
it("names what counts, what stays and what a task shows", () => {
  const counts = drawn(
    <SpendingCountsPreview whole={false} pending uncategorized={false} refunds />,
  );
  expect(within(counts).getByText("Pending")).toBeInTheDocument();
  expect(within(counts).queryByText("No category")).toBeNull();
  const month = drawn(
    <MonthEndPreview
      flexible="reset"
      setAsides="carry_over"
      goals="carry_over"
      destination="Savings"
    />,
  );
  expect(within(month).getAllByText("Kept")).toHaveLength(2);
  expect(within(month).getByText("Moves →")).toBeInTheDocument();
  const task = drawn(<TaskRowPreview estimate={false} tags notes={false} />);
  expect(within(task).getByText("tag")).toBeInTheDocument();
  expect(within(task).queryByText("10 min")).toBeNull();
});
it("shows on the drawn Lock Screen only what a locked phone may show", () => {
  const closed = drawn(<LockScreenPreview titles={false} amounts={false} steps={false} full />);
  expect(within(closed).getByText("2 need you")).toBeInTheDocument();
  expect(within(closed).queryByText(/\$/)).toBeNull();
  const open = drawn(<LockScreenPreview titles amounts steps full />);
  expect(within(open).getByText("Call the dentist")).toBeInTheDocument();
  expect(within(open).getByText(/\$240/)).toBeInTheDocument();
  const money = drawn(<LockScreenPreview titles amounts={false} steps full={false} />);
  expect(within(money).queryByText("Call the dentist")).toBeNull();
});
it("writes a text the way nohmi does, with and without its subject", () => {
  expect(drawn(<TextPreview detail="minimal" />)).toHaveTextContent("Finance item");
  expect(drawn(<TextPreview detail="context" />)).toHaveTextContent("Dinner");
});
it("draws on dark paper in the dark, and slides nothing for a swipe that does nothing", () => {
  const html = (view: ReactElement) => drawn(view).innerHTML;
  const row = <SwipePreview left="archive" right="trash" />;
  const light = html(row);
  theme.dark = true;
  expect(html(row)).not.toBe(light);
  const still = drawn(<SwipePreview left="none" right="archive" />);
  expect(within(still).getAllByText("Archive")).toHaveLength(1);
  expect(html(<SwipePreview left="none" right="none" />)).not.toContain("Archive");
  // A refund lowers the total only when refunds count.
  expect(
    html(<SpendingCountsPreview whole pending={false} uncategorized refunds={false} />),
  ).not.toBe(html(<SpendingCountsPreview whole pending={false} uncategorized refunds />));
});
