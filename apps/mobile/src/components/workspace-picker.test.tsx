// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspacePicker } from "./workspace-picker";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../test/native"));
vi.mock("./dropdown", () => ({
  DropdownSurface: ({ children }: PropsWithChildren) => <div data-testid="surface">{children}</div>,
}));
vi.mock("./icons", () => ({
  Icon: ({ name, filled }: { name: string; filled: boolean }) => (
    <i data-testid={`${name}-${filled ? "solid" : "outline"}`} />
  ),
}));
afterEach(cleanup);

it("draws every workspace on the shared surface and fills the chosen one", () => {
  render(
    <WorkspacePicker
      selected="mail"
      options={[
        { id: "mail", label: "Mail", icon: "mail" },
        { id: "tasks", label: "Tasks", icon: "tasks" },
      ]}
      statuses={{ tasks: "3 today" }}
    />,
  );
  expect(screen.getByTestId("surface").contains(screen.getByText("Tasks"))).toBe(true);
  expect(screen.getByTestId("workspace-mail-selected").textContent).toBe("Mail");
  expect(screen.getByTestId("workspace-tasks").textContent).toBe("Tasks3 today");
  expect(screen.getByTestId("mail-solid")).toBeTruthy();
  expect(screen.getByTestId("tasks-outline")).toBeTruthy();
});
