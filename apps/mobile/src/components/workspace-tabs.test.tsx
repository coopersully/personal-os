// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorkspaceTabs } from "./workspace-tabs";

const h = vi.hoisted(() => ({
  path: "/finances",
  still: false,
  animations: {} as Record<string, string>,
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("./motion", () => ({ motionIsStill: () => h.still }));
vi.mock("./kept-room", () => ({ KeptRoom: ({ children }: { children: ReactNode }) => children }));
vi.mock("../theme", () => ({ motion: { fade: 180, slide: 320 } }));
vi.mock("expo-router", () => ({
  usePathname: () => h.path,
  Stack: Object.assign(({ children }: { children: ReactNode }) => children, {
    Screen: ({ name, options }: { name: string; options: { animation: string } }) => {
      h.animations[name] = options.animation;
      return null;
    },
  }),
}));

beforeEach(() => {
  h.path = "/finances";
  h.still = false;
  h.animations = {};
});
afterEach(cleanup);

const right = "simple_push";
const left = "slide_from_left";

it("brings a page in from its own side of the bar", () => {
  const view = render(<WorkspaceTabs workspace="finances" />);
  const go = (path: string) => {
    h.path = path;
    view.rerender(<WorkspaceTabs workspace="finances" />);
    return h.animations;
  };
  // Each page is set before it is tapped, because the path can change after the stack does.
  expect(h.animations).toEqual({ index: "none", spending: right, plan: right, accounts: right });
  // The page that opened keeps the way it came, and the others turn to face it.
  expect(go("/finances/plan")).toEqual({
    index: left,
    spending: left,
    plan: right,
    accounts: right,
  });
  expect(go("/finances/spending")).toEqual({
    index: left,
    spending: left,
    plan: right,
    accounts: right,
  });
  // A page opened above the workspaces changes nothing.
  expect(go("/settings")).toMatchObject({ index: left, spending: left });
});

it("starts from the place in the bar that a page inside another belongs to", () => {
  h.path = "/tasks/habits";
  render(<WorkspaceTabs workspace="tasks" />);
  expect(h.animations).toEqual({ index: left, projects: left, lists: left, views: "none" });
});

it("opens a page at once along with its workspace, or when it has no place in the bar", () => {
  h.path = "/tasks";
  const view = render(<WorkspaceTabs workspace="mail" />);
  expect(new Set(Object.values(h.animations))).toEqual(new Set(["none"]));
  h.path = "/mail/sorted";
  view.rerender(<WorkspaceTabs workspace="mail" />);
  expect(h.animations).toEqual({
    index: left,
    review: left,
    sorted: "none",
    chat: right,
    compose: "none",
  });
});

it("doesn't slide with Reduce Motion", () => {
  h.still = true;
  render(<WorkspaceTabs workspace="finances" />);
  expect(new Set(Object.values(h.animations))).toEqual(new Set(["none"]));
});
