// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import Specialist from "../app/(workspaces)/finances/chat";
import LegacyManage from "../app/(workspaces)/finances/manage";
import LegacyMoney from "../app/(workspaces)/finances/money";
import LegacyPlanning from "../app/(workspaces)/finances/planning";
import Chat from "../app/agent-chat";
import Calendar from "../app/calendar/decisions";
import Finance from "../app/finances/decisions";
import Mail from "../app/mail/decisions";
import Messages from "../app/messages";
import Reviews from "../app/reviews";
import Tasks from "../app/tasks/decisions";
import Today from "../app/today";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const upkeep = vi.hoisted(() => ({ schedules: [{ state: "active" }] }));
vi.mock("../features/mail/data", () => ({
  useMailUpkeep: () => ({ data: upkeep, isPending: false }),
}));
const tasksUpkeep = vi.hoisted(() => ({ installed: true }));
vi.mock("../features/tasks/upkeep", () => ({
  useTasksUpkeep: () => ({ isPending: false, installed: tasksUpkeep.installed }),
}));
vi.mock("expo-router", () => ({
  useLocalSearchParams: () => ({}),
  Redirect: ({ href }: { href: string }) => <a href={href}>Continue</a>,
}));
vi.mock("../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../features/decisions/finance-decisions", () => ({
  WorkspaceDecisions: ({ workspace, list }: { workspace?: string; list?: boolean }) => (
    <p>
      {workspace ?? "all"} {list ? "list" : "stack"}
    </p>
  ),
  FinanceDecisions: ({ list }: { list?: boolean }) => <p>finance {list ? "list" : "stack"}</p>,
}));
vi.mock("../features/briefing/sky-context", () => ({
  TodaySkyProvider: ({ enabled, children }: PropsWithChildren<{ enabled: boolean }>) => (
    <section aria-label={enabled ? "Local sky" : "Sky disabled"}>{children}</section>
  ),
}));
vi.mock("../features/briefing/today", () => ({ default: () => <h1>Daily brief</h1> }));
vi.mock("../features/manager/conversation", () => ({
  ManagerConversation: () => <h1>Manager conversation</h1>,
}));
vi.mock("../features/finances/ui", () => ({
  FinanceScreen: ({ title, children }: PropsWithChildren<{ title: string }>) => (
    <main aria-label={title}>{children}</main>
  ),
}));
vi.mock("../features/finances/conversation", () => ({
  Conversation: () => <h1>Specialist conversation</h1>,
}));
afterEach(cleanup);
it.each([
  [Calendar, "calendar list"],
  [Mail, "mail stack"],
  [Tasks, "tasks list"],
  [Finance, "finance list"],
  [Reviews, "all stack"],
] as const)("opens workspace-specific review lists and the cross-workspace stack", (Route, scope) => {
  render(<Route />);
  expect(screen.getByText(scope)).toBeVisible();
});
it("opens Tasks instead of Tasks decisions until a Tasks agent is registered", () => {
  tasksUpkeep.installed = false;
  render(<Tasks />);
  expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/tasks");
  expect(screen.queryByText("tasks list")).toBeNull();
  tasksUpkeep.installed = true;
});
it("keeps both manager bookmarks distinct from the Finance specialist and shows the Today sky on a cold link", () => {
  const view = render(<Chat />);
  expect(screen.getByRole("heading", { name: "Manager conversation" })).toBeVisible();
  view.rerender(<Messages />);
  expect(screen.getByRole("heading", { name: "Manager conversation" })).toBeVisible();
  view.rerender(<Specialist />);
  expect(screen.getByRole("main", { name: "Finance chat" })).toHaveTextContent(
    "Specialist conversation",
  );
  view.rerender(<Today />);
  expect(screen.getByRole("region", { name: "Local sky" })).toHaveTextContent("Daily brief");
});
it.each([
  [LegacyManage, "/finances/assistant"],
  [LegacyMoney, "/finances/spending"],
  [LegacyPlanning, "/finances/plan"],
] as const)("preserves the destination for legacy finance links", (Route, path) => {
  render(<Route />);
  expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", path);
});

it("returns an unconfigured Mail decision link to the inbox", () => {
  upkeep.schedules = [];
  try {
    render(<Mail />);
    expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/mail");
  } finally {
    upkeep.schedules = [{ state: "active" }];
  }
});
