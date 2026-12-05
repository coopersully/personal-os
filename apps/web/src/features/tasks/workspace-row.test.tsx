// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { taskRowCssVariables } from "@personal-os/design-tokens/task-row";
import type { TaskWorkspaceItem } from "@personal-os/domain";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach } from "vitest";
import { WorkspaceRow } from "./workspace-row";

afterEach(cleanup);

const item = (kind: "task" | "reminder", record: object = {}) =>
  ({
    kind,
    deletedAt: null,
    readOnly: false,
    groupKey: "none",
    relevantAt: null,
    record: {
      id: "one",
      title: "Pay rent",
      notes: "Landlord portal",
      completedAt: null,
      dueAt: null,
      scheduledAt: null,
      tags: [],
      priority: "medium",
      estimateMinutes: null,
      lifecycle: "open",
      revision: 1,
      ...record,
    },
  }) as unknown as TaskWorkspaceItem;

function show(value: TaskWorkspaceItem) {
  render(
    <WorkspaceRow
      item={value}
      timeZone="UTC"
      details={["notes"]}
      selectionMode={false}
      selected={false}
      disabled={false}
      onOpen={() => {}}
      onAction={() => {}}
    />,
  );
}

const role = (name: keyof typeof taskRowCssVariables) => `(${taskRowCssVariables[name]})`;

it("styles the row from the generated task-row roles", () => {
  show(item("task", { dueAt: "2020-01-01T12:00:00Z" }));
  const checkbox = screen.getByRole("checkbox", { name: "Complete Pay rent" });
  expect(checkbox.className).toContain(`bg-${role("statusOpen")}/70`);
  expect(checkbox.className).toContain(`data-checked:bg-${role("statusCompleted")}`);
  expect(checkbox.className).not.toMatch(/\bbg-input\b|data-checked:bg-primary\b/);
  const due = screen.getByText(/^Due /).closest("span");
  expect(due?.className).toBe(`text-${role("statusOverdue")}`);
  for (const description of [due?.closest("p"), screen.getByText("Landlord portal")]) {
    expect(description?.className).toContain(`text-${role("labelSecondary")}`);
    expect(description?.className).not.toContain("text-muted-foreground");
  }
});

it("names every status in text or accessibility state, never by color alone", () => {
  show(item("task"));
  expect(screen.getByRole("checkbox", { name: "Complete Pay rent" })).not.toBeChecked();
  cleanup();
  show(item("task", { lifecycle: "completed", completedAt: "2026-11-01T12:00:00Z" }));
  expect(screen.getByRole("checkbox", { name: "Reopen Pay rent" })).toBeChecked();
  cleanup();
  show(item("task", { dueAt: "2020-01-01T12:00:00Z" }));
  expect(screen.getByText(/^Due /).closest("span")).toHaveTextContent(/^Overdue\. Due /);
  cleanup();
  show(item("reminder", { dueAt: "2999-01-01T12:00:00Z" }));
  expect(screen.getByText("Reminder")).toHaveClass("sr-only");
  expect(screen.queryByText(/Overdue/)).not.toBeInTheDocument();
  expect(screen.getByText(/^Due /).closest("span")).not.toHaveClass(
    `text-${role("statusOverdue")}`,
  );
});
