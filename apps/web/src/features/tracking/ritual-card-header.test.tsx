// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { nearestPreviewWeekday, RitualCardHeader } from "./ritual-card-header.js";

const mocks = vi.hoisted(() => ({ me: vi.fn() }));
vi.mock("../../api.js", () => ({ api: { getMe: mocks.me } }));

const hint = "Click here to preview a different day of the week.";
const props = {
  kind: "morning",
  timeZone: "UTC",
  date: "2026-12-14",
  required: 2,
  requiredDone: 1,
  optional: 1,
  optionalDone: 0,
};

beforeEach(() => {
  vi.useFakeTimers();
  mocks.me.mockResolvedValue({ displayName: "Alex Morgan" });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

it("hints at the weekday picker in a preview, then hides the hint", async () => {
  render(<RitualCardHeader {...props} onDateChange={vi.fn()} />);
  expect(screen.queryByText(hint)).not.toBeInTheDocument();
  await act(async () => vi.advanceTimersByTime(700));
  expect(screen.getAllByText(hint).length).toBeGreaterThan(0);
  await act(async () => vi.advanceTimersByTime(5000));
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  expect(screen.getByText("1/3 done")).toBeInTheDocument();
});

it("skips the hint once the person has already opened the weekday picker", async () => {
  render(<RitualCardHeader {...props} onDateChange={vi.fn()} />);
  const picker = screen.getByRole("button", { name: /Preview weekday/ });
  fireEvent.keyDown(picker, { key: "ArrowDown" });
  fireEvent.focus(picker);
  await act(async () => vi.advanceTimersByTime(700));
  expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
});

it("shows the real date without a picker outside a preview and ignores a late name", async () => {
  let resolve!: (value: { displayName: string }) => void;
  mocks.me.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const view = render(<RitualCardHeader {...props} kind="evening" />);
  expect(screen.queryByRole("button", { name: /Preview weekday/ })).not.toBeInTheDocument();
  expect(screen.getByText("Good evening")).toBeInTheDocument();
  view.unmount();
  await act(async () => resolve({ displayName: "Alex" }));
  expect(screen.queryByText(/Alex/)).not.toBeInTheDocument();
});
it("chooses the nearest weekday using the ritual time zone across month boundaries", () => {
  const instant = new Date("2026-11-01T01:00:00Z");
  expect(nearestPreviewWeekday(0, "America/New_York", instant)).toBe("2026-11-01");
  expect(nearestPreviewWeekday(5, "America/New_York", instant)).toBe("2026-10-30");
  expect(nearestPreviewWeekday(6, "America/New_York", instant)).toBe("2026-10-31");
  expect(nearestPreviewWeekday(3, "America/New_York", instant)).toBe("2026-10-28");
});
