// @vitest-environment jsdom
import type { CalendarEvent } from "@personal-os/domain";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AttendanceActions, attendanceLinks } from "./attendance";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  openURL: vi.fn(async (_url: string) => {}),
  getEvent: vi.fn(),
  error: vi.fn(),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Linking: { openURL: h.openURL },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("sonner-native", () => ({ toast: { error: h.error, dismiss: vi.fn() } }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("./data", () => ({ useCalendarScope: () => ({ api: { getEvent: h.getEvent } }) }));

const event = {
  id: "standup",
  status: "confirmed",
  conferenceUrl: "https://meet.example.test/standup",
  location: null,
} as CalendarEvent;

beforeEach(() => {
  vi.clearAllMocks();
  h.getEvent.mockResolvedValue(event);
  // The Mac app's webview has no windows to open.
  vi.spyOn(window, "open").mockReturnValue(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

it("joins a call from the Mac app through the system browser, without asking for popups", async () => {
  Object.assign(window, { __TAURI_INTERNALS__: { invoke: vi.fn() } });
  render(<AttendanceActions event={event} />);
  fireEvent.click(screen.getByRole("button", { name: /Join video call/ }));
  await vi.waitFor(() =>
    expect(h.openURL).toHaveBeenCalledWith("https://meet.example.test/standup"),
  );
  expect(window.open).not.toHaveBeenCalled();
  expect(h.error).not.toHaveBeenCalled();
});

it("says so when the Mac app cannot hand the call over", async () => {
  Object.assign(window, { __TAURI_INTERNALS__: { invoke: vi.fn() } });
  h.openURL.mockRejectedValueOnce(new Error("refused"));
  render(<AttendanceActions event={event} />);
  fireEvent.click(screen.getByRole("button", { name: /Join video call/ }));
  await vi.waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t open the call.", expect.anything()),
  );
});

it("still reserves a tab in a browser, where a blocked popup needs the person", async () => {
  render(<AttendanceActions event={event} />);
  fireEvent.click(screen.getByRole("button", { name: /Join video call/ }));
  await vi.waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Allow popups to open this link.", expect.anything()),
  );
  expect(h.openURL).not.toHaveBeenCalled();
});

it("offers directions only for a whole address, and never for private notes", () => {
  const leads = (location: string) => attendanceLinks({ ...event, location }).directions !== null;
  for (const place of [
    "Room 12",
    "12 Main Street",
    "Room 4, 12 Main Street",
    "12 Main Street, Suite 300",
    "12 Main Street, Springfield, IL 62701",
    "12 Main Street, IL 62701",
    "10 Downing Street, London SW1A 2AA",
    "5 George Street, Sydney NSW 2000",
  ])
    expect([place, leads(place)]).toEqual([place, true]);
  for (const place of [
    "Mum’s house",
    "Room 4, Mum’s house",
    "Suite 5, the usual",
    "12 Main Street, door code 4411",
    "12 Main Street, ring twice",
    "12 Main Street, bring wine, IL 62701",
    "12 Main Street, Springfield, Greene County, IL 62701",
    `12 ${"Long ".repeat(60)}Street`,
  ])
    expect([place, leads(place)]).toEqual([place, false]);
  expect(attendanceLinks({ ...event, status: "cancelled", location: "Room 12" })).toEqual({
    join: null,
    directions: null,
  });
});

it("opens the link it has when the event can’t be read, and none that the event lost", async () => {
  Object.assign(window, { __TAURI_INTERNALS__: { invoke: vi.fn() } });
  h.getEvent.mockRejectedValueOnce(new Error("offline"));
  render(<AttendanceActions event={event} />);
  const join = screen.getByRole("button", { name: /Join video call/ });
  fireEvent.click(join);
  await vi.waitFor(() => expect(h.openURL).toHaveBeenCalledTimes(1));
  h.getEvent.mockResolvedValueOnce({ ...event, conferenceUrl: null });
  fireEvent.click(join);
  await vi.waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t open the call.", expect.anything()),
  );
  expect(h.openURL).toHaveBeenCalledTimes(1);
});
