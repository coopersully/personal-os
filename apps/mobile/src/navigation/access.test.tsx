// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { grantedScreens, routeLocation } from "./access";
import * as browser from "./tour-access";
import * as iphone from "./tour-access.native";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ workspaces: undefined as string[] | undefined }));
vi.mock("../features/auth/context", () => ({
  useAuth: () => ({ state: { user: { workspaces: h.workspaces } } }),
}));
vi.mock("expo-router", () => ({
  Redirect: ({ href }: { href: string }) => <p>redirect {href}</p>,
}));
afterEach(() => {
  cleanup();
  h.workspaces = undefined;
});

it("names the location a screen shows", () => {
  expect(routeLocation("", { name: "index" })).toBe("/today");
  expect(routeLocation("", { name: "finance-account", params: { id: "1" } })).toBe(
    "/finance-account",
  );
  expect(routeLocation("/settings", { name: "index" })).toBe("/settings");
  expect(routeLocation("/settings", { name: "[section]", params: { section: "mail" } })).toBe(
    "/settings/mail",
  );
  expect(routeLocation("/settings", { name: "guidance", params: { domain: "finances" } })).toBe(
    "/settings/guidance?domain=finances",
  );
});

const show = (parent: string, name: string, params?: object) => {
  render(grantedScreens(parent)({ route: { name, params }, children: <p>screen</p> }));
  const shown = screen.queryByText("screen") !== null;
  if (!shown) expect(screen.getByText("redirect /finances")).toBeTruthy();
  cleanup();
  return shown;
};

it("never mounts a screen of a workspace the account does not have", () => {
  h.workspaces = ["finances"];
  for (const [parent, name, params] of [
    ["", "(workspaces)"],
    ["", "sign-in"],
    ["", "finances"],
    ["", "finances/payday"],
    ["", "finances/months"],
    ["", "finance-notification"],
    ["", "settings", { screen: "[section]", section: "notifications" }],
    ["/settings", "[section]", { section: "finances" }],
    ["/settings", "agents/connected"],
  ] as const)
    expect(show(parent, name, params), name).toBe(true);
  for (const [parent, name, params] of [
    ["", "index"],
    ["", "today"],
    ["", "tasks"],
    ["", "mail/decisions"],
    ["", "task-editor"],
    ["", "messages"],
    ["", "memory"],
    ["/settings", "[section]", { section: "texting" }],
    ["/settings", "friends/person"],
    ["/settings", "workspace-tour"],
  ] as const)
    expect(show(parent, name, params), name).toBe(false);
  h.workspaces = undefined;
  expect(show("", "tasks")).toBe(true);
});

it("lets every account take the iPhone tour, which shows only its own workspaces", () => {
  h.workspaces = ["finances"];
  const opens = vi.spyOn(browser, "opensTour").mockImplementation(iphone.opensTour);
  expect(show("/settings", "workspace-tour")).toBe(true);
  expect(show("/settings", "friends/person")).toBe(false);
  opens.mockRestore();
  expect(show("/settings", "workspace-tour")).toBe(false);
});
