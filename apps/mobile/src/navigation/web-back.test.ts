// @vitest-environment jsdom
import { readdirSync } from "node:fs";
import { router } from "expo-router";
import { beforeEach, expect, it, vi } from "vitest";
import { owns } from "./dispatch";
import { leaveTo } from "./leave-to";
import { leaveFirstPageOnBack, parentPage } from "./web-back";

vi.mock("react-native", () => import("../../test/native"));
vi.mock("expo-router", () => ({ router: {} }));

/** Expo Router keeps the object and assigns its methods again whenever the root mounts. */
function mountRoot(history: boolean) {
  const bound = { back: vi.fn(), canGoBack: vi.fn(() => history), replace: vi.fn() };
  Object.assign(router, bound);
  return bound;
}
const open = (address: string) => window.history.replaceState(null, "", address);

beforeEach(() => {
  leaveFirstPageOnBack();
});

it.each([
  ["/task-goal?id=1", "/tasks"],
  ["/finance-goal-edit?id=1", "/finances"],
  ["/finance-transaction-edit/", "/finances"],
  ["/calendar-event-edit", "/calendar"],
  ["/mail/managed", "/mail"],
  ["/settings/calendar/new", "/settings/calendar"],
  ["/settings/goals/edit?id=1", "/settings/goals"],
  ["/memory", "/"],
])("closes %s, opened as the first page, to %s", (address, parent) => {
  const root = mountRoot(false);
  open(address);
  router.back();
  expect(root.replace).toHaveBeenCalledExactlyOnceWith(parent);
  expect(root.back).not.toHaveBeenCalled();
});

it("goes back once when there is a page to go back to, also after the root mounts again", () => {
  open("/task-goal?id=1");
  mountRoot(false);
  const root = mountRoot(true);
  router.back();
  expect(root.back).toHaveBeenCalledOnce();
  expect(root.replace).not.toHaveBeenCalled();
});

it("leaves a screen that names its own parent as it was", () => {
  open("/task-goal?id=1");
  const first = mountRoot(false);
  leaveTo("/tasks/goals");
  expect(first.replace).toHaveBeenCalledExactlyOnceWith("/tasks/goals");
  const later = mountRoot(true);
  leaveTo("/tasks/goals");
  expect(later.back).toHaveBeenCalledOnce();
  expect(later.replace).not.toHaveBeenCalled();
});

it("never closes a page to an address the browser cannot open", () => {
  const files = readdirSync(`${process.cwd()}/apps/mobile/src/app`, {
    recursive: true,
    encoding: "utf8",
  });
  const pages = files
    .filter((file) => file.endsWith(".tsx") && !/(_layout|\+)/.test(file))
    .map((file) => `/${file.replace("(workspaces)/", "").replace(/(\/index)?(\.web)?\.tsx$/, "")}`)
    .filter((page) => !page.includes("[") && page !== "/index");
  expect(pages).toContain("/task-goal");
  expect(pages.map(parentPage).filter((parent) => parent !== "/" && !owns(parent))).toEqual([]);
});
