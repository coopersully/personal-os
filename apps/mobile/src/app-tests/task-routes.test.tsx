// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ToDo from "../app/(workspaces)/tasks/index";
import Lists from "../app/(workspaces)/tasks/lists";
import OpenedProject from "../app/(workspaces)/tasks/project";
import Projects from "../app/(workspaces)/tasks/projects";
import Browse from "../app/(workspaces)/tasks/views";
import Reminders from "../app/reminders";
import TaskBrowser from "../app/task-browser";
import TaskContainers from "../app/task-containers";

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../test/native"));
vi.mock("react-native-svg", () => import("../../test/svg"));
vi.mock("../components/icons", () => ({ Icon: () => null }));
const h = vi.hoisted(() => ({
  params: {} as Record<string, unknown>,
  list: {} as Record<string, unknown>,
  redirect: {} as Record<string, unknown>,
  options: {} as Record<string, unknown>,
}));
vi.mock("expo-router", () => ({
  useLocalSearchParams: () => h.params,
  Stack: {
    Screen: ({ options }: { options: Record<string, unknown> }) => {
      h.options = options;
      return null;
    },
  },
  Redirect: ({ href }: { href: Record<string, unknown> }) => {
    h.redirect = href;
    return <span>redirecting</span>;
  },
}));
vi.mock("../features/tasks/task-list", () => ({
  TaskListScreen: (props: Record<string, unknown>) => {
    h.list = props;
    return <span>{String(props.title)}</span>;
  },
}));
vi.mock("../features/tasks/hub", () => ({
  TasksHub: ({ mode }: { mode: string }) => <span>{mode}</span>,
}));
// The iPhone pages have their own tests in features/tasks/pictures.test.tsx.
vi.mock("../features/tasks/todo-screen", () => ({ TodoScreen: () => <span>To-do page</span> }));
vi.mock("../features/tasks/directory-pages", () => ({}));
vi.mock("../features/tasks/project-screen", () => ({ ProjectScreen: () => null }));
afterEach(() => {
  cleanup();
  h.params = {};
});
it("validates browser link parameters and preserves valid scoped task filters", () => {
  h.params = { view: "all", kind: "task", due: "today", sort: "auto", title: "My tasks" };
  const { rerender } = render(<TaskBrowser />);
  expect(h.list).toMatchObject({
    title: "My tasks",
    standalone: true,
    scope: { view: "all", kind: "task", due: "today", sort: "auto" },
  });
  // A project's sky hides the bar on this same route, so a plain list names it again.
  expect(h.options).toMatchObject({
    title: "My tasks",
    headerShown: true,
    statusBarStyle: "dark",
  });
  h.params = { view: "invalid" };
  rerender(<TaskBrowser />);
  expect(h.options).toEqual({ headerShown: true });
  expect(screen.getByText("This task link is invalid.")).toBeVisible();
  expect(screen.queryByText("My tasks")).not.toBeInTheDocument();
  h.params = {};
  rerender(<TaskBrowser />);
  expect(h.list.title).toBe("Tasks");
});
it.each(["projects", "archive", "lists", "invalid"])(
  "resolves container mode %s safely",
  (mode) => {
    h.params = { mode };
    render(<TaskContainers />);
    expect(
      screen.getByText(mode === "projects" || mode === "archive" ? mode : "lists"),
    ).toBeVisible();
  },
);
it("routes notification reminder links to the exact record and generic links to reminders", () => {
  h.params = { reminder: "reminder-id" };
  const { rerender } = render(<Reminders />);
  expect(h.redirect).toEqual({
    pathname: "/task-editor",
    params: { id: "reminder-id", kind: "reminder" },
  });
  h.params = {};
  rerender(<Reminders />);
  expect(h.redirect).toEqual({
    pathname: "/task-browser",
    params: { view: "all", kind: "reminder", title: "Reminders" },
  });
});
it("opens To-do on its own page and keeps projects/lists/browse separate", () => {
  const { rerender } = render(<ToDo />);
  expect(screen.getByText("To-do page")).toBeVisible();
  rerender(<Lists />);
  expect(screen.getByText("lists")).toBeVisible();
  rerender(<Projects />);
  expect(screen.getByText("projects")).toBeVisible();
  rerender(<Browse />);
  expect(screen.getByText("views")).toBeVisible();
});

vi.mock("../features/auth/context", () => ({ useOptionalAuth: () => null }));

it("sends an opened project to the task browser off iPhone, and refuses a link without one", () => {
  h.params = { projectId: "11111111-1111-4111-8111-111111111111", title: "Move" };
  const { rerender } = render(<OpenedProject />);
  expect(h.redirect).toMatchObject({ pathname: "/task-browser", params: h.params });
  h.params = {};
  rerender(<OpenedProject />);
  expect(screen.getByText("This task link is invalid.")).toBeVisible();
});
