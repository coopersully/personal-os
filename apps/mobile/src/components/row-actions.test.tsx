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
const h = vi.hoisted(() => ({ groups: [] as unknown[], spoken: [] as unknown[], style: {} }));
vi.mock("react-native", () => import("../../test/native"));
vi.mock("./dropdown", () => ({
  Dropdown: ({
    label,
    groups,
    style,
    children,
  }: PropsWithChildren<{ label: string; groups: DropdownGroup[]; style: object }>) => {
    h.groups = groups.map(({ items }) => items.map((item) => item.label));
    h.spoken = groups[0]?.items.map((item) => item.spoken) ?? [];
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
  expect(h.groups).toEqual([[], ["Block time"], []]);
  expect(screen.getByTestId("more")).toBeTruthy();
});

it("opens the shared menu for several, with what cannot be taken back last", () => {
  const actions = [action("Remove", true), action("Edit"), action("Archive")];
  const { rerender } = render(<RowActions label="Actions" actions={actions} />);
  expect(h.groups).toEqual([[], ["Edit", "Archive"], ["Remove"]]);
  expect(screen.getByTestId("more")).toBeTruthy();
  expect(h.style).toMatchObject({ width: 44, minHeight: 44, alignItems: "flex-end" });
  rerender(<RowActions label="Actions" actions={actions} placement="header" />);
  expect(h.style).toMatchObject({ alignItems: "center", justifyContent: "center" });
  rerender(<RowActions label="Actions" actions={actions} chevron />);
  expect(screen.getByTestId("down")).toBeTruthy();
});

it("puts the actions with one-word names in a row of buttons once a menu is long", () => {
  const select = { ...action("Select messages"), short: "Select" };
  const filter = { ...action("Search filters"), short: "Filter" };
  const { rerender } = render(
    <RowActions label="Actions" actions={[select, action("Edit"), filter]} />,
  );
  expect(h.groups).toEqual([[], ["Select messages", "Edit", "Search filters"], []]);
  const actions = [select, action("Edit"), filter, action("Remove", true)];
  rerender(<RowActions label="Actions" actions={actions} />);
  expect(h.groups).toEqual([["Select", "Filter"], ["Edit"], ["Remove"]]);
  expect(h.spoken).toEqual(["Select messages", "Search filters"]);
  // One button alone would only look different.
  rerender(
    <RowActions
      label="Actions"
      actions={[...actions.slice(1), action("Copy"), action("Move")].filter((a) => a !== filter)}
    />,
  );
  expect(h.groups).toEqual([[], ["Edit", "Copy", "Move"], ["Remove"]]);
});
