// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type BarPages, useBarPages } from "./bar-pages";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const device = vi.hoisted(() => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn() }));
vi.mock("../../components/device-storage", () => device);
const none = { chat: false, decisions: false };
const both = { chat: true, decisions: true };
const open = async (owner: string | undefined, known: boolean, now: BarPages) => {
  const view = renderHook(
    (props: [string | undefined, boolean, BarPages]) => useBarPages(...props),
    {
      initialProps: [owner, known, now],
    },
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

it("shows the pages from last time until nohmi answers, then what is true", async () => {
  device.getItemAsync.mockResolvedValue("01");
  const view = await open("me", false, none);
  expect(view.result.current).toEqual({ chat: false, decisions: true });
  expect(device.setItemAsync).not.toHaveBeenCalled();
  view.rerender(["me", true, both]);
  expect(view.result.current).toEqual(both);
  expect(device.setItemAsync).toHaveBeenCalledExactlyOnceWith(
    "personal-os.mail.bar-pages.v1.me",
    "11",
  );
  view.rerender(["me", true, none]);
  expect(view.result.current).toEqual(none);
});

it("adds nothing it doesn't know, and works on a device that can't keep it", async () => {
  expect((await open(undefined, false, none)).result.current).toEqual(none);
  expect(device.getItemAsync).not.toHaveBeenCalled();
  device.getItemAsync.mockRejectedValue(new Error("locked"));
  device.setItemAsync.mockRejectedValue(new Error("locked"));
  const view = await open("me", false, none);
  expect(view.result.current).toEqual(none);
  view.rerender(["me", true, both]);
  await act(async () => {});
  expect(view.result.current).toEqual(both);
});

it("doesn't use an answer that arrives after the page is gone", async () => {
  let answer: (saved: string) => void = () => {};
  device.getItemAsync.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const view = await open("me", false, none);
  view.unmount();
  await act(async () => answer("11"));
  expect(view.result.current).toEqual(none);
});
