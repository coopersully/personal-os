// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import PlanThisWeek from "../app/tasks/plan";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../test/native"));
vi.mock("../features/auth/context", () => ({ useOptionalAuth: () => undefined }));
const tasksUpkeep = vi.hoisted(() => ({ installed: true }));
vi.mock("../features/tasks/upkeep", () => ({
  useTasksUpkeep: () => ({ isPending: false, installed: tasksUpkeep.installed }),
}));
vi.mock("expo-router", () => ({
  Redirect: ({ href }: { href: string }) => <a href={href}>Continue</a>,
}));
vi.mock("../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../features/decisions/finance-decisions", () => ({
  WorkspaceDecisions: ({
    workspace,
    list,
    onEmptyChange,
  }: {
    workspace?: string;
    list?: boolean;
    onEmptyChange?: (empty: boolean) => void;
  }) => (
    <button type="button" onClick={() => onEmptyChange?.(true)}>
      {workspace} {list ? "list" : "one card at a time"}
    </button>
  ),
}));
afterEach(cleanup);

it("shows this week's Tasks proposals one card at a time, then a plain end", () => {
  render(<PlanThisWeek />);
  expect(screen.getByText(/Swipe right to reserve the time, left to skip/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "tasks one card at a time" }));
  expect(screen.getByText("Nothing left to plan.")).toBeVisible();
});

it("opens Tasks instead of a plan until a Tasks agent is registered", () => {
  tasksUpkeep.installed = false;
  try {
    render(<PlanThisWeek />);
    expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/tasks");
    expect(screen.queryByText(/one card at a time/)).toBeNull();
  } finally {
    tasksUpkeep.installed = true;
  }
});
