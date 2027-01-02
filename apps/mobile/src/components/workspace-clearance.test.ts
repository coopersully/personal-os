import { afterEach, expect, it, vi } from "vitest";
import { hasWorkspaceDock, nativePageClearance } from "./workspace-clearance";

const platform = vi.hoisted(() => ({ OS: "ios" }));
vi.mock("react-native", () => ({ Platform: platform }));
afterEach(() => {
  platform.OS = "ios";
});

it("keeps the bar under every workspace's chat", () => {
  for (const workspace of ["finances", "tasks", "mail", "calendar"])
    for (const OS of ["ios", "web"]) {
      platform.OS = OS;
      expect(hasWorkspaceDock(`/${workspace}/chat`)).toBe(true);
    }
  expect(hasWorkspaceDock("/")).toBe(false);
  expect(hasWorkspaceDock("/notes/page")).toBe(false);
});

it("leaves a chat's message field just over the bar, and other pages room for the round button", () => {
  for (const workspace of ["finances", "tasks", "mail", "calendar"])
    expect(nativePageClearance(`/${workspace}/chat`, 78)).toBe(78);
  expect(nativePageClearance("/tasks", 78)).toBe(150);
  // Calendar's round button is on the page, so the bar's fade stays off it.
  expect(nativePageClearance("/calendar", 78)).toBe(78);
});
