// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ManagerPaneProvider, useManagerPane } from "./manager-pane";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => {
  // The file reaches Expo's own code, which reads this while it loads.
  vi.stubGlobal("__DEV__", false);
  return { path: "/tasks" };
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("expo-router", () => ({ usePathname: () => h.path, router: {} }));
vi.mock("../../navigation/access", () => ({ useWorkspaceAccess: () => ({ all: true }) }));
vi.mock("../finances/conversation", () => ({ DockedConversation: () => null }));
vi.mock("../manager/conversation", () => ({ ManagerConversation: () => null }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));

function Pane() {
  const pane = useManagerPane();
  return (
    <button type="button" onClick={pane?.toggle}>
      {pane?.hidden ? "closed" : "open"}
    </button>
  );
}
const at = (path: string) => {
  cleanup();
  h.path = path;
  render(
    <ManagerPaneProvider>
      <Pane />
    </ManagerPaneProvider>,
  );
  return screen.getByRole("button");
};
beforeEach(() => localStorage.clear());
afterEach(cleanup);

it("keeps agent chat closed beside a page until it is asked for, apart from other workspaces", () => {
  expect(at("/tasks")).toHaveTextContent("open");
  const notes = at("/notes/page");
  expect(notes).toHaveTextContent("closed");
  act(() => notes.click());
  expect(notes).toHaveTextContent("open");
  const tasks = at("/tasks");
  act(() => tasks.click());
  expect(tasks).toHaveTextContent("closed");
  expect(at("/notes")).toHaveTextContent("open");
});
