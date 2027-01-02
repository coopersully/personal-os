// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useChatInBar, useRememberedChat } from "./chat-in-bar";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const device = vi.hoisted(() => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn() }));
vi.mock("../auth/context", () => ({ useAuth: () => h.auth }));
vi.mock("../../navigation/access", () => ({
  useWorkspaceAccess: () => ({ opens: () => true }),
}));
vi.mock("./channel", () => ({ readChannel: h.read }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: unknown) => h.query(options),
}));
const h = vi.hoisted(() => ({
  auth: { state: { user: { id: "me" } }, session: { api: () => "api" } },
  read: vi.fn(),
  query: vi.fn(),
}));
vi.mock("../../components/device-storage", () => device);
const open = async (owner: string | undefined, known: boolean, now: boolean) => {
  const view = renderHook(
    (props: [string | undefined, boolean, boolean]) => useRememberedChat("mail", ...props),
    { initialProps: [owner, known, now] },
  );
  await act(async () => {});
  return view;
};
beforeEach(() => {
  device.getItemAsync.mockResolvedValue(null);
  device.setItemAsync.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("shows Chat as it was last time until nohmi answers, then what is true", async () => {
  device.getItemAsync.mockResolvedValue("1");
  const view = await open("me", false, false);
  expect(view.result.current).toBe(true);
  expect(device.setItemAsync).not.toHaveBeenCalled();
  view.rerender(["me", true, true]);
  expect(view.result.current).toBe(true);
  expect(device.setItemAsync).toHaveBeenCalledExactlyOnceWith(
    "personal-os.mail.bar-pages.v1.me",
    "1",
  );
  view.rerender(["me", true, false]);
  expect(view.result.current).toBe(false);
});

it("adds nothing it doesn't know, and works on a device that can't keep it", async () => {
  expect((await open(undefined, false, false)).result.current).toBe(false);
  expect(device.getItemAsync).not.toHaveBeenCalled();
  device.getItemAsync.mockRejectedValue(new Error("locked"));
  device.setItemAsync.mockRejectedValue(new Error("locked"));
  const view = await open("me", false, false);
  expect(view.result.current).toBe(false);
  view.rerender(["me", true, true]);
  await act(async () => {});
  expect(view.result.current).toBe(true);
});

it("doesn't use an answer that arrives after the page is gone", async () => {
  let answer: (saved: string) => void = () => {};
  device.getItemAsync.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const view = await open("me", false, false);
  view.unmount();
  await act(async () => answer("11"));
  expect(view.result.current).toBe(false);
});

it("reads what an older version saved, which had a second digit", async () => {
  device.getItemAsync.mockResolvedValue("01");
  expect((await open("me", false, false)).result.current).toBe(false);
  device.getItemAsync.mockResolvedValue("10");
  expect((await open("me", false, false)).result.current).toBe(true);
});

it("adds Tasks' and Calendar's Chat once an agent answers there", async () => {
  h.query.mockReturnValue({ isSuccess: true, data: true });
  const view = renderHook(() => useChatInBar("tasks"));
  await act(async () => {});
  expect(view.result.current).toBe(true);
  const [asked] = h.query.mock.lastCall as [{ queryFn: () => Promise<boolean>; enabled: boolean }];
  const { queryFn, enabled } = asked;
  expect(enabled).toBe(true);
  h.read.mockResolvedValueOnce({ upkeepConnected: true }).mockResolvedValueOnce({});
  expect(await queryFn()).toBe(true);
  expect(await queryFn()).toBe(false);
  expect(h.read).toHaveBeenCalledWith("api", "tasks", "UTC", undefined);
  h.query.mockReturnValue({ isSuccess: false, data: undefined });
  const unasked = renderHook(() => useChatInBar("calendar", false));
  await act(async () => {});
  expect(unasked.result.current).toBe(false);
  expect(h.query.mock.calls.at(-1)?.[0]).toMatchObject({ enabled: false });
});
