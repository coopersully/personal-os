import { expect, it, type Mock, vi } from "vitest";
import { preloadFocusedRoutes } from "./route-preload";

vi.mock("expo-router", () => ({ Navigator: { useContext: () => ({ state: undefined }) } }));
vi.mock("expo-router/build/Route", () => ({ useRouteNode: () => null }));

type TestNode = { route: string; children: TestNode[]; loadRoute: Mock<() => Promise<unknown>> };
const node = (route: string, children: TestNode[] = []): TestNode => ({
  route,
  children,
  loadRoute: vi.fn<() => Promise<unknown>>(() => Promise.resolve({})),
});

it("loads each focused route module from the layout down", () => {
  const inbox = node("index");
  const mail = node("mail", [inbox, node("decisions")]);
  const today = node("today");
  const group = node("(workspaces)", [mail]);
  const root = node("", [today, group]);
  preloadFocusedRoutes(root, {
    index: 1,
    routes: [
      { name: "today" },
      {
        name: "(workspaces)",
        state: { routes: [{ name: "mail", state: { routes: [{ name: "index" }] } }] },
      },
    ],
  });
  expect(group.loadRoute).toHaveBeenCalledOnce();
  expect(mail.loadRoute).toHaveBeenCalledOnce();
  expect(inbox.loadRoute).toHaveBeenCalledOnce();
  expect(today.loadRoute).not.toHaveBeenCalled();
});

it("stops at an unknown route or a failing load, and ignores a rejected one", async () => {
  const failing = node("today");
  failing.loadRoute.mockImplementation(() => {
    throw new Error("missing");
  });
  const rejected = node("mail");
  rejected.loadRoute.mockImplementation(() => Promise.reject(new Error("offline")));
  const root = node("", [failing, rejected]);
  preloadFocusedRoutes(root, { index: 0, routes: [{ name: "today", state: { routes: [] } }] });
  expect(failing.loadRoute).toHaveBeenCalledOnce();
  preloadFocusedRoutes(root, { routes: [{ name: "mail" }] });
  expect(rejected.loadRoute).toHaveBeenCalledOnce();
  preloadFocusedRoutes(root, { routes: [{ name: "settings" }] });
  preloadFocusedRoutes(null, undefined);
  await Promise.resolve();
});
