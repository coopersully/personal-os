// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { DropdownGroup } from "./dropdown";
import { RowActions } from "./row-actions";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ groups: [] as unknown[], style: {} }));
vi.mock("react-native", () => import("../../test/native"));
vi.mock("./dropdown", () => ({
  Dropdown: ({
    label,
    groups,
    style,
    children,
  }: PropsWithChildren<{ label: string; groups: DropdownGroup[]; style: object }>) => {
    h.groups = groups.map(({ items }) => items.map((item) => item.label));
    h.style = style;
    return <fieldset aria-label={label}>{children}</fieldset>;
  },
}));
vi.mock("./chevron", () => ({
  Chevron: ({ direction }: { direction: string }) => <i data-testid={direction} />,
}));
vi.mock("./icons", () => ({ Icon: ({ name }: { name: string }) => <i data-testid={name} /> }));
afterEach(cleanup);
const action = (label: string, destructive = false) => ({
  id: label,
  label,
  icon: "edit" as const,
  destructive,
  onPress: vi.fn(),
});

it("shows nothing for no action and one button for one", () => {
  const { container, rerender } = render(<RowActions label="Actions" actions={[]} />);
  expect(container.innerHTML).toBe("");
  rerender(<RowActions label="Actions" actions={[action("Edit")]} />);
  expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
  expect(screen.queryByRole("group")).toBeNull();
});

it("keeps an action whose icon says too little behind the dots", () => {
  render(<RowActions label="Actions" actions={[{ ...action("Block time"), menuOnly: true }]} />);
  expect(h.groups).toEqual([["Block time"], []]);
  expect(screen.getByTestId("more")).toBeTruthy();
});

it("opens the shared menu for several, with what cannot be taken back last", () => {
  const actions = [action("Remove", true), action("Edit"), action("Archive")];
  const { rerender } = render(<RowActions label="Actions" actions={actions} />);
  expect(h.groups).toEqual([["Edit", "Archive"], ["Remove"]]);
  expect(screen.getByTestId("more")).toBeTruthy();
  expect(h.style).toMatchObject({ width: 44, minHeight: 44, alignItems: "flex-end" });
  rerender(<RowActions label="Actions" actions={actions} placement="header" />);
  expect(h.style).toMatchObject({ alignItems: "center", justifyContent: "center" });
  rerender(<RowActions label="Actions" actions={actions} chevron />);
  expect(screen.getByTestId("down")).toBeTruthy();
});
