import { afterEach, expect, it, vi } from "vitest";
import { hasWorkspaceDock } from "./workspace-clearance";

const platform = vi.hoisted(() => ({ OS: "ios" }));
vi.mock("react-native", () => ({ Platform: platform }));
afterEach(() => {
  platform.OS = "ios";
});

it("gives a Finances conversation the whole iPhone page, however it was opened", () => {
  for (const path of ["/finances/assistant", "/finances/chat"]) {
    platform.OS = "ios";
    expect(hasWorkspaceDock(path)).toBe(false);
    platform.OS = "web";
    expect(hasWorkspaceDock(path)).toBe(true);
  }
  platform.OS = "ios";
  expect(hasWorkspaceDock("/finances/spending")).toBe(true);
});
