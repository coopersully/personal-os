// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openPolicyDocument, PolicyLinks } from "./policy-links";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  openURL: vi.fn(),
  openDesktop: vi.fn(async (_url: string) => {}),
  desktop: false,
  assign: vi.fn(),
  error: vi.fn(),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Linking: { openURL: h.openURL },
}));
vi.mock("./desktop-host", () => ({
  isDesktopHost: () => h.desktop,
  openDesktopUrl: (url: string) => h.openDesktop(url),
}));
vi.mock("../../components/action-toast", () => ({
  actionToast: () => ({ error: h.error }),
}));

const location = window.location;
beforeEach(() => {
  vi.clearAllMocks();
  h.desktop = false;
  Object.defineProperty(window, "location", { configurable: true, value: { assign: h.assign } });
});
afterEach(() => {
  cleanup();
  Object.defineProperty(window, "location", { configurable: true, value: location });
});

it("opens each policy on the public site, which serves it even from a development server", () => {
  render(<PolicyLinks />);
  fireEvent.click(screen.getByRole("link", { name: "Privacy Policy" }));
  expect(h.assign).toHaveBeenCalledWith("https://nohmi.coopersully.me/privacy/");
  fireEvent.click(screen.getByRole("link", { name: "Docs" }));
  expect(h.assign).toHaveBeenLastCalledWith("https://nohmi.coopersully.me/docs/");
  expect(h.openURL).not.toHaveBeenCalled();
});

it("opens policies in the system browser in the Mac app, keeping the app document", async () => {
  h.desktop = true;
  openPolicyDocument("/terms/");
  expect(h.openDesktop).toHaveBeenCalledWith("https://nohmi.coopersully.me/terms/");
  expect(h.openURL).not.toHaveBeenCalled();
  expect(h.assign).not.toHaveBeenCalled();
  h.openDesktop.mockRejectedValueOnce(new Error("not allowed"));
  openPolicyDocument("/privacy/");
  await vi.waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t open the page in your browser. Try again."),
  );
});
