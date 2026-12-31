// @vitest-environment jsdom
import type { Calendar } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { takeTitle } from "./carried-title";
import type { GridTheme } from "./grid-style.web";
import { QuickAdd } from "./quick-add.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  create: vi.fn(),
  createAfterCheck: vi.fn(),
  push: vi.fn(),
  error: vi.fn(),
  preferred: undefined as string | undefined,
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("expo-router", () => ({ router: { push: h.push } }));
vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("../../components/chevron", () => ({ Chevron: () => null }));
vi.mock("../../components/action-toast", () => ({
  actionToast: (title: string) => ({ error: () => h.error(title) }),
}));
vi.mock("../../components/feedback-places", () => ({
  FormFeedback: ({ children }: { children: React.ReactNode }) => children,
  usePressFeedback: (label: string) => ({
    label,
    busy: false,
    press: (run: () => void) => run,
  }),
}));
vi.mock("./phone-parts", () => ({ spanLabel: () => "2:00 to 3:30 PM" }));
vi.mock("./calendar-options", () => ({
  calendarChoice: (options: { value: string; label: string }[], id: string) =>
    options.find(({ value }) => value === id)?.label ?? "None",
  useCalendarOptions: (calendars: Calendar[]) =>
    calendars.map(({ id, name }) => ({ value: id, label: name, icon: "calendar", tile: "red" })),
}));
vi.mock("./data", () => ({
  useEventDefaults: () => ({ ready: true, durationMinutes: 45, calendarId: h.preferred }),
  useEventWrites: () => ({
    pending: false,
    create: h.create,
    createAfterCheck: h.createAfterCheck,
  }),
}));

const calendar = (id: string, name: string, isWritable = true) =>
  ({ id, name, provider: "google", isSelected: true, isPrimary: false, isWritable }) as Calendar;
const onBusy = vi.fn();
const onClose = vi.fn();
const day = { year: 2026, month: 11, day: 18 };
const box = (span: { start?: number; end?: number } = { start: 840, end: 930 }) => (
  <QuickAdd
    t={{} as GridTheme}
    span={{ day, ...span }}
    timeZone="America/Chicago"
    calendars={[
      calendar("home", "Home"),
      calendar("work", "Work"),
      calendar("shared", "Shared", false),
    ]}
    scroller={{ current: null }}
    style={{}}
    onBusy={onBusy}
    onClose={onClose}
  />
);
const title = () => screen.getByRole("textbox", { name: "Event title" });
const type = (value: string) => fireEvent.change(title(), { target: { value } });
const add = () => screen.getByRole("button", { name: "Add event" });
const press = async (element: Element) => {
  await act(async () => {
    fireEvent.click(element);
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  h.preferred = undefined;
  h.create.mockResolvedValue({ ok: true, value: {} });
  takeTitle();
});
afterEach(cleanup);

it("adds what was drawn to the usual calendar, or the one that was picked", async () => {
  h.preferred = "work";
  render(box());
  expect(add()).toBeDisabled();
  expect(screen.getByText("Wed, Nov 18 · 2:00 to 3:30 PM")).toBeVisible();
  await press(screen.getByRole("button", { name: "Calendar, Work" }));
  expect(screen.queryByRole("radio", { name: "Shared" })).toBeNull();
  await press(screen.getByRole("radio", { name: "Home" }));
  type("  Lunch ");
  await press(add());
  expect(h.create).toHaveBeenCalledWith(
    expect.objectContaining({
      calendarId: "home",
      title: "Lunch",
      startsAt: "2026-11-18T20:00:00.000Z",
      endsAt: "2026-11-18T21:30:00.000Z",
    }),
  );
  expect(onClose).toHaveBeenCalledOnce();
  expect(onBusy.mock.calls).toEqual([[true], [false]]);
});

it("takes the usual time and length on a day with no time drawn", async () => {
  render(box({}));
  type("Errands");
  await press(add());
  expect(h.create).toHaveBeenCalledWith(
    expect.objectContaining({
      startsAt: "2026-11-18T15:00:00.000Z",
      endsAt: "2026-11-18T15:45:00.000Z",
    }),
  );
});

it("carries the title, the time and the length to the full editor", async () => {
  render(box());
  type("Lunch");
  await press(screen.getByRole("button", { name: "More options" }));
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/calendar-event-edit",
    params: { day: "2026-11-18", time: "14:00", minutes: "90" },
  });
  expect(onClose).toHaveBeenCalledOnce();
  expect(takeTitle()).toBe("Lunch");
  expect(takeTitle()).toBe("");
});

it("opens again after a refusal, and checks the calendar before repeating an unsure one", async () => {
  h.create.mockResolvedValueOnce({ ok: false, reason: "rejected" });
  h.create.mockResolvedValueOnce({ ok: false, reason: "uncertain" });
  render(box());
  type("Lunch");
  await press(add());
  expect(onClose).not.toHaveBeenCalled();
  expect(onBusy).toHaveBeenLastCalledWith(false);
  await press(add());
  // It may be on the calendar already, so the box is held and nothing in it changes.
  expect(onBusy).toHaveBeenLastCalledWith(true);
  expect(screen.getByRole("button", { name: "More options" })).toBeDisabled();
  h.createAfterCheck.mockResolvedValueOnce({ ok: true, value: {} });
  await press(add());
  expect(h.createAfterCheck).toHaveBeenCalledWith(
    expect.objectContaining({ title: "Lunch" }),
    expect.any(Function),
  );
  expect(h.create).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
});

it("says what is wrong with a time the clocks skip, and sends nothing", async () => {
  render(
    <QuickAdd
      t={{} as GridTheme}
      span={{ day: { year: 2026, month: 3, day: 8 }, start: 120, end: 180 }}
      timeZone="America/Chicago"
      calendars={[calendar("home", "Home")]}
      scroller={{ current: null }}
      style={{}}
      onBusy={onBusy}
      onClose={onClose}
    />,
  );
  type("Early flight");
  await press(add());
  expect(h.error).toHaveBeenCalledWith(expect.stringContaining("clocks skip"));
  expect(h.create).not.toHaveBeenCalled();
});

it("goes away with Escape, or with a press elsewhere until it has a title", () => {
  const page = render(
    <>
      <p>elsewhere</p>
      <div role="menu">a menu</div>
      {box()}
    </>,
  );
  fireEvent.pointerDown(title());
  fireEvent.pointerDown(screen.getByRole("menu"));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.pointerDown(screen.getByText("elsewhere"));
  expect(onClose).toHaveBeenCalledTimes(1);
  type("Lunch");
  fireEvent.pointerDown(screen.getByText("elsewhere"));
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(title(), { key: "a" });
  fireEvent.keyDown(title(), { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(2);
  page.unmount();
});
