// @vitest-environment jsdom
import type { Calendar } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CalendarPicker } from "./calendar-picker";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  apply: vi.fn(),
  reload: vi.fn(),
  read: vi.fn(),
  save: vi.fn(),
  dismiss: vi.fn(),
  said: vi.fn(),
  calendars: {} as { data?: unknown; isPending?: boolean; isError?: boolean },
}));
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../../components/action-toast", () => ({
  dismissToast: h.dismiss,
  actionToast: (title: string) => ({
    loading: () => "toast",
    success: () => h.said(title),
    error: () => h.said(title),
  }),
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/modal", () => ({ Modal: ({ children }: PropsWithChildren) => children }));
vi.mock("../../components/sheet-header", () => ({
  SheetHeader: ({ onClose }: { onClose: () => void }) => (
    <button type="button" onClick={onClose}>
      Close
    </button>
  ),
}));
vi.mock("../../components/settings-accent", () => ({
  SettingsAccentProvider: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../../components/row-pressable", async () => ({
  RowPressable: (await import("../../../test/native")).Pressable,
}));
vi.mock("../../components/forms/form-rows", () => ({
  formRow: { minHeight: 52, paddingHorizontal: 16 },
  Group: ({ children }: PropsWithChildren) => children,
  Section: ({ children }: PropsWithChildren) => children,
  Action: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("../../components/forms/enum-choice", () => ({
  EnumChoice: ({ onChange }: { onChange: (name: string) => void }) => (
    <button type="button" onClick={() => onChange("Work")}>
      Name it Work
    </button>
  ),
}));
vi.mock("../appearance/data", () => ({
  useLooks: () => (_: string, id: string) => ({ description: id === "work" ? "Meetings." : null }),
  useRecordLook: () => ({}),
}));
vi.mock("../appearance/look-editor", () => ({ LookButton: () => null }));
vi.mock("./calendar-set-data", () => ({
  useCalendarSetApply: () => ({ pending: false, apply: h.apply, reload: h.reload }),
}));
vi.mock("./calendar-set-store", () => ({
  calendarSetNames: ["Everyday", "Work"],
  readCalendarSets: h.read,
  saveCalendarSet: h.save,
}));
vi.mock("./data", () => ({
  useCalendarScope: () => ({ owner: "owner", epoch: 1, timeZone: "UTC" }),
  useCalendars: () => h.calendars,
}));
vi.mock("./logic", () => ({
  calendarFreshness: () => ({ attention: false, label: "Up to date" }),
  calendarSourceLabel: () => "Google",
  fallbackEventColor: "#888",
}));
vi.mock("./ui", () => ({ Copy: ({ children }: PropsWithChildren) => <p>{children}</p> }));

const calendar = (id: string, name: string, change: Partial<Calendar> = {}) =>
  ({ id, name, color: null, isSelected: true, isWritable: true, ...change }) as Calendar;
const onClose = vi.fn();
const row = (name: RegExp) => screen.getByRole("checkbox", { name });
const press = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};
const tap = async (name: RegExp) => {
  await act(async () => {
    fireEvent.click(row(name));
  });
};

beforeEach(() => {
  vi.resetAllMocks();
  h.calendars = {
    data: [
      calendar("work", "Work"),
      calendar("home", "Home", { isSelected: false, isWritable: false }),
    ],
  };
  h.read.mockResolvedValue([{ name: "Focus", selectedIds: ["work"] }]);
  h.apply.mockResolvedValue(true);
});
afterEach(cleanup);

it("sends taps made during a save as one more save, and closes once they are in", async () => {
  let finish = (_: boolean) => {};
  h.apply.mockReturnValueOnce(
    new Promise<boolean>((resolve) => {
      finish = resolve;
    }),
  );
  render(<CalendarPicker onClose={onClose} />);
  await tap(/^Show Home, Google, Read only/);
  expect(row(/^Show Home/)).toBeChecked();
  await tap(/^Show Work/);
  await press("Close");
  // Both taps show at once, and only the first is on its way.
  expect(row(/^Show Work/)).not.toBeChecked();
  expect(h.apply).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => finish(true));
  expect(h.apply.mock.calls.map(([, ids]) => ids)).toEqual([["work", "home"], ["home"]]);
  expect(onClose).toHaveBeenCalledOnce();
});

it("goes back to what is saved when a save fails", async () => {
  h.apply.mockResolvedValue(false);
  render(<CalendarPicker onClose={onClose} />);
  await tap(/^Show Home/);
  expect(row(/^Show Home/)).not.toBeChecked();
  await press("Close");
  expect(onClose).toHaveBeenCalledOnce();
});

it("shows a saved set, unless one of its calendars is gone", async () => {
  h.read.mockResolvedValue([
    { name: "Focus", selectedIds: ["home"] },
    { name: "Weekend", selectedIds: ["sold"] },
  ]);
  render(<CalendarPicker onClose={onClose} />);
  await press(await screen.findByRole("button", { name: "Show Focus" }).then(() => "Show Focus"));
  expect(h.apply).toHaveBeenLastCalledWith(expect.anything(), ["home"]);
  await press("Show Weekend");
  expect(h.said).toHaveBeenCalledWith("This set needs review.");
  expect(h.apply).toHaveBeenCalledTimes(1);
});

it("saves the calendars on screen as a set, once, and says when it couldn’t", async () => {
  h.read.mockRejectedValue(new Error("unreadable"));
  render(<CalendarPicker onClose={onClose} />);
  await waitFor(() => expect(h.said).toHaveBeenCalledWith("Couldn’t load saved calendars."));
  await press("Name it Work");
  h.save.mockResolvedValueOnce([{ name: "Work", selectedIds: ["work"] }]);
  const save = screen.getByRole("button", { name: "Save these as Work" });
  await act(async () => {
    fireEvent.click(save);
    fireEvent.click(save);
  });
  expect(h.save.mock.calls).toEqual([["owner", { name: "Work", selectedIds: ["work"] }]]);
  expect(h.said).toHaveBeenLastCalledWith("Set saved");
  expect(screen.getByRole("button", { name: "Show Work" })).toBeVisible();
  h.save.mockRejectedValueOnce(new Error("full"));
  await press("Save these as Work");
  expect(h.said).toHaveBeenLastCalledWith("Couldn’t save this set.");
});

it("puts its message away, without a word, when it closes during a save", async () => {
  for (const settle of ["resolve", "reject"] as const) {
    h.dismiss.mockClear();
    let end = () => {};
    h.save.mockReturnValueOnce(
      new Promise((resolve, reject) => {
        end = () => (settle === "resolve" ? resolve([]) : reject(new Error("late")));
      }),
    );
    const page = render(<CalendarPicker onClose={onClose} />);
    await press("Save these as Everyday");
    page.unmount();
    await act(async () => end());
    expect(h.dismiss).toHaveBeenCalledWith("toast");
  }
  expect(h.said).not.toHaveBeenCalled();
});

it("waits, offers another try, or says there is nothing to show", async () => {
  h.calendars = { isPending: true };
  const page = render(<CalendarPicker onClose={onClose} />);
  expect(screen.queryByRole("button", { name: "Retry loading" })).toBeNull();
  h.calendars = { isError: true };
  page.rerender(<CalendarPicker onClose={onClose} />);
  await press("Retry loading");
  expect(h.reload).toHaveBeenCalledOnce();
  h.calendars = { data: [] };
  page.rerender(<CalendarPicker onClose={onClose} />);
  expect(screen.getByText(/^No calendars yet/)).toBeVisible();
});
