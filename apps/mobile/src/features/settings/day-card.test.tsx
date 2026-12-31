// @vitest-environment jsdom
import { defaultNotificationPreferences } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clockTime, DayCard, moveDay } from "./day-card";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
type Pan = {
  onPanResponderGrant: () => void;
  onPanResponderMove: (event: unknown, move: { dx: number }) => void;
  onPanResponderRelease: () => void;
};
const h = vi.hoisted(() => ({
  pans: [] as unknown[],
  epoch: 1,
  briefing: { enabled: true, minute: 450 },
  change: vi.fn(),
  save: vi.fn(),
  status: vi.fn(),
  savePolicy: vi.fn(),
  error: vi.fn(),
  user: { id: "me", workdayStartMinute: 540, workdayEndMinute: 1020 },
}));
vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  PanResponder: {
    create: (pan: unknown) => {
      h.pans.push(pan);
      return { panHandlers: {} };
    },
  },
  Text: ({ children }: PropsWithChildren) => <span>{children}</span>,
  View: ({ children, testID }: PropsWithChildren<{ testID?: string }>) => (
    <div data-testid={testID}>{children}</div>
  ),
}));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/forms/row-look", () => ({ RowTile: () => null, rowTone: {} }));
vi.mock("../../components/picture", () => ({ pictureWidth: 393 }));
vi.mock("../../components/action-toast", () => ({
  actionToast: (title: string) => ({ error: (reason: string) => h.error(title, reason) }),
}));
vi.mock("../../lib/plain-reason", () => ({ plainReason: () => "Try again." }));
vi.mock("../../theme", () => ({ useTheme: () => ({}) }));
vi.mock("../calendar/your-day", () => ({
  moveEdge: (hours: object, edge: string, minute: number) => ({ ...hours, [edge]: minute }),
}));
vi.mock("../tasks/page-parts", () => ({
  RowGroup: ({ children }: PropsWithChildren) => <div>{children}</div>,
  PageRow: ({ title, value }: { title: string; value?: string }) => (
    <button type="button">
      {title} {value}
    </button>
  ),
}));
vi.mock("../briefing/setup-data", () => ({
  useMorningBriefing: () => h.briefing,
  useMorningBriefingChange: () => ({ mutate: h.change }),
}));
vi.mock("../auth/context", () => {
  const session = {
    epoch: () => h.epoch,
    api: () => ({ getNotificationStatus: h.status, saveNotificationPreferences: h.savePolicy }),
  };
  return { useAuth: () => ({ state: { user: h.user }, session }) };
});
vi.mock("./data", async () => {
  const { useQuery } = await import("@tanstack/react-query");
  return {
    useUserSettings: () => ({ user: h.user, save: h.save }),
    useSettingsResource: (key: string) =>
      useQuery({ queryKey: ["settings", "me", 1, key], queryFn: () => h.status(), retry: false }),
  };
});
const policy = (quietStartMinute: number, revision: number) => ({
  scope: "global",
  revision,
  preferences: { ...defaultNotificationPreferences, quietStartMinute },
});
beforeEach(() => {
  vi.clearAllMocks();
  h.pans.length = 0;
  h.epoch = 1;
  h.briefing = { enabled: true, minute: 450 };
  h.status.mockResolvedValue({ preferences: [policy(1320, 4)] });
  h.save.mockResolvedValue({ ok: true });
});
afterEach(cleanup);
const show = async (quiet = "Quiet 10:00 PM to 8:00 AM") => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <DayCard />
    </QueryClientProvider>,
  );
  await screen.findByRole("button", { name: quiet });
};
// Handles mount in this order: the sun and the work edges first, the moon once quiet hours are known.
const order = { briefing: 0, start: 1, end: 2, quiet: 3 };
const drag = (id: keyof typeof order, dx: number) => {
  const pan = h.pans[order[id]] as Pan;
  act(() => pan.onPanResponderGrant());
  act(() => pan.onPanResponderMove({}, { dx }));
  return () => act(async () => pan.onPanResponderRelease());
};

it("keeps every time on the quarter hour, in its part of the day", () => {
  const day = { briefing: 450, start: 540, end: 1020, quiet: 1320 };
  expect(moveDay(day, "briefing", 472).briefing).toBe(465);
  expect(moveDay(day, "briefing", 1200).briefing).toBe(720);
  expect(moveDay(day, "quiet", 5000).quiet).toBe(1425);
  expect(moveDay(day, "quiet", 60).quiet).toBe(1020);
  expect(moveDay(day, "start", 0).start).toBe(300);
  expect(clockTime(0)).toBe("12:00 AM");
});
it("moves the briefing with the sun and saves it on release", async () => {
  await show();
  const release = drag("briefing", 17.25);
  expect(screen.getByRole("button", { name: "Morning briefing 8:30 AM" })).toBeVisible();
  expect(h.change).not.toHaveBeenCalled();
  await release();
  expect(h.change).toHaveBeenCalledWith({ minute: 510 }, expect.anything());
});
it("puts the work hours back when they can’t be saved", async () => {
  h.save.mockResolvedValue({ ok: false });
  await show();
  const release = drag("end", 17.25);
  expect(screen.getByRole("button", { name: "Work 9:00 AM to 6:00 PM" })).toBeVisible();
  await release();
  expect(h.save).toHaveBeenCalledWith({ workdayStartMinute: 540, workdayEndMinute: 1080 });
  expect(screen.getByRole("button", { name: "Work 9:00 AM to 5:00 PM" })).toBeVisible();
});
it("saves quiet hours twice in a row, each on the revision before it", async () => {
  await show();
  h.savePolicy.mockResolvedValueOnce(policy(1260, 5)).mockResolvedValueOnce(policy(1320, 6));
  h.status.mockReturnValue(new Promise(() => {}));
  await drag("quiet", -17.25)();
  expect(h.savePolicy).toHaveBeenLastCalledWith("global", {
    expectedRevision: 4,
    preferences: { ...defaultNotificationPreferences, quietStartMinute: 1260 },
  });
  await screen.findByRole("button", { name: "Quiet 9:00 PM to 8:00 AM" });
  await drag("quiet", 17.25)();
  expect(h.savePolicy).toHaveBeenLastCalledWith(
    "global",
    expect.objectContaining({ expectedRevision: 5 }),
  );
});
it("says when quiet hours didn’t save, and saves nothing for a tap", async () => {
  await show();
  h.savePolicy.mockRejectedValue(new Error("offline"));
  await drag("quiet", -17.25)();
  await waitFor(() => expect(h.error).toHaveBeenCalledWith("Quiet hours not saved", "Try again."));
  expect(screen.getByRole("button", { name: "Quiet 10:00 PM to 8:00 AM" })).toBeVisible();
  h.savePolicy.mockClear();
  await drag("quiet", 0)();
  expect(h.savePolicy).not.toHaveBeenCalled();
});
it("draws no sun without a briefing", async () => {
  h.briefing = { enabled: false, minute: 450 };
  await show();
  expect(screen.queryByTestId("day-briefing")).toBeNull();
  expect(screen.getByRole("button", { name: "Morning briefing Off" })).toBeVisible();
});
it("keeps the new work hours once they are saved", async () => {
  await show();
  await drag("start", -17.25)();
  expect(h.save).toHaveBeenCalledWith({ workdayStartMinute: 480, workdayEndMinute: 1020 });
  expect(screen.getByRole("button", { name: "Work 8:00 AM to 5:00 PM" })).toBeVisible();
});
it("draws no moon while quiet hours are off", async () => {
  const rules = { ...defaultNotificationPreferences, quietMode: "any_time" };
  h.status.mockResolvedValue({
    preferences: [{ scope: "global", revision: 1, preferences: rules }],
  });
  await show("Quiet Off");
  expect(screen.queryByTestId("day-quiet")).toBeNull();
});
it("saves the first quiet hours of an account, also ones that end the same evening", async () => {
  h.status.mockResolvedValue({ preferences: [] });
  h.savePolicy.mockResolvedValue({
    scope: "global",
    revision: 1,
    preferences: {
      ...defaultNotificationPreferences,
      quietStartMinute: 1260,
      quietEndMinute: 1380,
    },
  });
  await show();
  h.status.mockReturnValue(new Promise(() => {}));
  await drag("quiet", -17.25)();
  expect(h.savePolicy).toHaveBeenCalledWith(
    "global",
    expect.objectContaining({ expectedRevision: null }),
  );
  await screen.findByRole("button", { name: "Quiet 9:00 PM to 11:00 PM" });
});
it("says nothing about a failed save after another account signed in", async () => {
  await show();
  h.savePolicy.mockImplementation(async () => {
    h.epoch = 2;
    throw new Error("signed out");
  });
  await drag("quiet", -17.25)();
  expect(h.savePolicy).toHaveBeenCalledOnce();
  expect(h.error).not.toHaveBeenCalled();
});
