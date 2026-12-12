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
const tasksUpkeep = vi.hoisted(() => ({ installed: true, isPending: false, isError: false }));
vi.mock("../features/tasks/upkeep", () => ({
  useTasksUpkeep: () => tasksUpkeep,
}));
vi.mock("../features/tasks/manual-plan", () => ({ ManualPlan: () => <p>Manual plan</p> }));
vi.mock("../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../features/decisions/finance-decisions", () => ({
  WorkspaceDecisions: ({
    workspace,
    list,
    scheduleOnly,
    onEmptyChange,
  }: {
    workspace?: string;
    list?: boolean;
    scheduleOnly?: boolean;
    onEmptyChange?: (empty: boolean) => void;
  }) => (
    <button type="button" onClick={() => onEmptyChange?.(true)}>
      {workspace} {scheduleOnly ? "schedules" : "all"} {list ? "list" : "one card at a time"}
    </button>
  ),
}));
afterEach(cleanup);

it("shows this week's Tasks proposals one card at a time, then a plain end", () => {
  render(<PlanThisWeek />);
  expect(screen.getByText(/Swipe right to reserve the time, left to skip/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "tasks schedules one card at a time" }));
  expect(screen.getByText("Nothing left to plan.")).toBeVisible();
});

it("plans the week by hand until a Tasks agent is registered", () => {
  tasksUpkeep.installed = false;
  try {
    render(<PlanThisWeek />);
    expect(screen.getByText("Manual plan")).toBeVisible();
    expect(screen.queryByText(/one card at a time/)).toBeNull();
  } finally {
    tasksUpkeep.installed = true;
  }
});

it("keeps both planners closed until host setup is known", () => {
  tasksUpkeep.isPending = true;
  try {
    const view = render(<PlanThisWeek />);
    expect(screen.getByText("Loading plan…")).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    tasksUpkeep.isPending = false;
    tasksUpkeep.isError = true;
    view.rerender(<PlanThisWeek />);
    expect(screen.getByText("Tasks are unavailable right now.")).toBeVisible();
    expect(screen.queryByText("Manual plan")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  } finally {
    tasksUpkeep.isPending = false;
    tasksUpkeep.isError = false;
  }
});
