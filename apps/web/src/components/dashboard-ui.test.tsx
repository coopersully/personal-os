// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  AgentNote,
  CardActionsDropdown,
  CardOptions,
  CardsMenu,
  Collapsible,
  SecondaryItem,
  SpendingSegment,
} from "./dashboard-ui";
import { TooltipProvider } from "./ui/tooltip";

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("labels card settings and sends hour, weekly and per-card changes", async () => {
  const user = userEvent.setup();
  const choose = vi.fn(),
    setHour = vi.fn(),
    setWeekly = vi.fn();
  render(
    <CardsMenu
      rows={[
        {
          label: "Tasks & reminders",
          status: "Shown",
          options: [
            { value: "hide", label: "Hide today", disabled: false },
            { value: "pin", label: "Pin", disabled: true },
          ],
          choose,
        },
      ]}
      hour={9}
      timezone="America/New_York"
      weekly
      disabled={false}
      setHour={setHour}
      setWeekly={setWeekly}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Cards" }));
  expect(screen.getByRole("dialog", { name: "Dashboard cards" })).toBeVisible();
  await user.selectOptions(screen.getByLabelText("Morning brief"), "17");
  expect(setHour).toHaveBeenCalledWith(17);
  await user.click(screen.getByRole("switch", { name: "Sunday check-in" }));
  expect(setWeekly).toHaveBeenCalledWith(false);
  expect(screen.getByRole("option", { name: "Pin" })).toBeDisabled();
  await user.selectOptions(screen.getByRole("combobox", { name: "Tasks & reminders" }), "hide");
  expect(choose).toHaveBeenCalledWith("hide");
});
it("opens an agent note and closes the controlled budget dialog", async () => {
  const user = userEvent.setup();
  const view = render(<AgentNote title="Spending" text="A yearly renewal is due." />);
  await user.click(screen.getByRole("button", { name: "Spending agent note" }));
  expect(screen.getByRole("dialog", { name: "Spending agent note" })).toHaveAccessibleDescription(
    "A yearly renewal is due.",
  );
  const close = vi.fn();
  view.rerender(
    <CardOptions title="Budget calculation" close={close}>
      $25 of $100
    </CardOptions>,
  );
  expect(screen.getByRole("dialog", { name: "Budget calculation" })).toHaveTextContent(
    "$25 of $100",
  );
  await user.keyboard("{Escape}");
  expect(close).toHaveBeenCalledOnce();
});
it("exposes available secondary actions through a keyboard-operable dropdown", async () => {
  const user = userEvent.setup(),
    next = vi.fn();
  render(
    <CardActionsDropdown
      label="Decision actions"
      actions={[
        { id: "later", icon: "clock", label: "Tomorrow", disabled: true, onPress: vi.fn() },
        { id: "next", icon: "chevron", label: "Next", onPress: next },
      ]}
    />,
  );
  await user.tab();
  await user.keyboard("{Enter}");
  expect(await screen.findByRole("menuitem", { name: "Tomorrow" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await user.click(screen.getByRole("menuitem", { name: "Next" }));
  expect(next).toHaveBeenCalledOnce();
});
it("keeps collapsed controls out of the accessibility tree and activates the entire expanded row", () => {
  const open = vi.fn();
  const content = (
    <>
      <SecondaryItem onPress={open} attention>
        Open activity
      </SecondaryItem>
      <SecondaryItem>Confirmed today</SecondaryItem>
    </>
  );
  const view = render(<Collapsible expanded={false}>{content}</Collapsible>);
  expect(screen.queryByRole("button")).toBeNull();
  view.rerender(<Collapsible expanded>{content}</Collapsible>);
  fireEvent.click(screen.getByRole("button", { name: "Open activity" }));
  expect(open).toHaveBeenCalledOnce();
  expect(screen.queryByRole("button", { name: "Confirmed today" })).toBeNull();
});
it("exposes each spending segment's category and amount to keyboard users", async () => {
  const user = userEvent.setup();
  render(
    <TooltipProvider>
      <SpendingSegment amount={2500} color="#ff4455" label="Dining · $25.00" />
    </TooltipProvider>,
  );
  await user.tab();
  expect(screen.getByRole("button", { name: "Dining · $25.00" })).toHaveFocus();
  expect(await screen.findByRole("tooltip")).toHaveTextContent("Dining · $25.00");
});
