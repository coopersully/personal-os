// @vitest-environment jsdom
import type { Goal } from "@personal-os/domain";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { BriefText, GoalProgressCard } from "./brief-card";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("../auth/context", () => ({ useOptionalAuth: () => null }));
vi.mock("react-native", async () => await import("../../../test/native"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/dashboard-ui", () => ({
  Collapsible: ({ expanded, children }: PropsWithChildren<{ expanded: boolean }>) =>
    expanded ? <div>{children}</div> : null,
}));
afterEach(cleanup);
const goal = (title: string, targetDate: string | null, description: string | null): Goal => ({
  id: title,
  title,
  targetDate,
  description,
  status: "active",
  progress: 40,
  createdAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-11-01T00:00:00Z",
});
it("orders goals by date then title and reveals one goal's details at a time", () => {
  const goals = [
    goal("Undated", null, null),
    goal("Workshop", "2026-12-12", "Book the venue."),
    goal("Prepare", "2026-12-12", null),
    goal("Draft", null, "Finish the first draft."),
  ];
  const view = render(<GoalProgressCard goals={goals} empty="No goals" />);
  expect(screen.getByText("By target date")).toBeVisible();
  expect(
    screen
      .getAllByRole("button")
      .slice(0, 2)
      .map((node) => node.textContent),
  ).toEqual(["Prepare40%", "Workshop40%"]);
  const workshop = screen.getByRole("button", { name: /Workshop/ });
  fireEvent.click(workshop);
  expect(screen.getByText("Book the venue.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Prepare/ }));
  expect(screen.queryByText("Book the venue.")).toBeNull();
  expect(screen.getByText(/Target · Dec 12/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /Prepare/ }));
  expect(screen.queryByText(/Target ·/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Goal progress details" }));
  expect(screen.getByRole("button", { name: /Undated/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /Draft/ }));
  expect(screen.getByText("Finish the first draft.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Goal progress details" }));
  expect(screen.queryByText("Draft")).toBeNull();
  view.rerender(<GoalProgressCard goals={[]} empty="No active goals" />);
  expect(screen.queryByText("By target date")).toBeNull();
  expect(screen.getByText("No active goals")).toBeVisible();
});
it.each([
  true,
  false,
])("expands a manager note as continuous text then restores its preview (sentence boundary %s)", (boundary) => {
  const sentence = "Finish the summary and check the upcoming project milestones";
  const text =
    (boundary ? sentence + ". " : sentence + " ") +
    "Then review your deadlines and prepare for the next meeting ".repeat(4);
  render(<BriefText text={text} prominent />);
  const preview = boundary ? screen.getByText(sentence + ".") : screen.getByText(/…$/);
  expect(preview).toBeVisible();
  const collapsed = preview.textContent;
  fireEvent.click(screen.getByRole("button", { name: "Read more" }));
  expect(screen.getByText(text.trim())).toBeVisible();
  expect(screen.queryByText(collapsed ?? "")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Show less" }));
  expect(screen.getByText(collapsed ?? "")).toBeVisible();
});
