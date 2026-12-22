// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import {
  AgentNote,
  CardOptions,
  CardsMenu,
  Collapsible,
  SecondaryItem,
  SpendingSegment,
} from "./dashboard-ui";

const h = vi.hoisted(() => ({
  timing: vi.fn(() => ({ start: vi.fn(), stop: vi.fn() })),
  initial: vi.fn<() => Promise<boolean>>(),
  interpolate: vi.fn((_config: { outputRange: number[] }) => 0),
  resize: (_width: number, _height: number) => {},
  change: (_value: boolean) => {},
  remove: vi.fn(),
  width: 390,
  platform: { OS: "ios" },
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("./icons", () => ({ Icon: () => null }));
vi.mock("./row-actions", () => ({ RowActions: () => null }));
vi.mock("react-native", async () => {
  const native = await import("../../test/native");
  return {
    ...native,
    Platform: h.platform,
    useWindowDimensions: () => ({ width: h.width, height: 844, fontScale: 1, scale: 3 }),
    Modal: native.View,
    ScrollView: ({
      onContentSizeChange,
      ...props
    }: Parameters<typeof native.View>[0] & { onContentSizeChange?: typeof h.resize }) => {
      if (onContentSizeChange) h.resize = onContentSizeChange;
      return <native.View {...props} />;
    },
    Animated: {
      View: native.View,
      Value: class {
        interpolate = h.interpolate;
      },
      timing: h.timing,
    },
    AccessibilityInfo: {
      isReduceMotionEnabled: h.initial,
      addEventListener: (_name: string, change: typeof h.change) => {
        h.change = change;
        return { remove: h.remove };
      },
    },
  };
});
afterEach(() => {
  cleanup();
  h.width = 390;
  h.platform.OS = "ios";
});
it("uses the live reduced motion setting even if the initial read arrives late", async () => {
  let resolve!: (value: boolean) => void;
  h.initial.mockReturnValueOnce(
    new Promise<boolean>((done) => {
      resolve = done;
    }),
  );
  const view = render(<Collapsible expanded={false} />);
  expect(h.timing).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ duration: 0 }),
  );
  act(() => h.change(true));
  await act(async () => resolve(false));
  view.rerender(<Collapsible expanded />);
  expect(h.timing).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ toValue: 1, duration: 0 }),
  );
  act(() => h.change(false));
  view.rerender(<Collapsible expanded={false} />);
  expect(h.timing).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.objectContaining({ toValue: 0, duration: 140 }),
  );
  view.unmount();
  expect(h.remove).toHaveBeenCalledOnce();
});
it("learns its open height from scroll content, so a region that starts closed can open", () => {
  h.initial.mockResolvedValue(false);
  render(<Collapsible expanded={false}>Move the dentist?</Collapsible>);
  expect(h.interpolate.mock.lastCall?.[0].outputRange).toEqual([0, 0]);
  act(() => h.resize(320, 180));
  expect(h.interpolate.mock.lastCall?.[0].outputRange).toEqual([0, 180]);
});
it("names the close action for the open sheet", () => {
  const close = vi.fn();
  render(<CardOptions title="Spending" close={close} />);
  fireEvent.click(screen.getByRole("button", { name: "Close Spending" }));
  expect(close).toHaveBeenCalledOnce();
});

it("presents a secondary item as a button only when it has an action", () => {
  const press = vi.fn();
  const view = render(
    <SecondaryItem attention onPress={press}>
      <span>Review spending</span>
    </SecondaryItem>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Review spending" }));
  expect(press).toHaveBeenCalledOnce();
  view.rerender(
    <SecondaryItem>
      <span>Read only</span>
    </SecondaryItem>,
  );
  expect(screen.getByText("Read only")).toBeVisible();
  expect(screen.queryByRole("button")).toBeNull();
});

it("opens and closes the dashboard cards sheet from its Cards button", () => {
  render(
    <CardsMenu
      rows={[]}
      hour={8}
      timezone="UTC"
      weekly={false}
      disabled={false}
      setHour={vi.fn()}
      setWeekly={vi.fn()}
    >
      <span>Spending card</span>
    </CardsMenu>,
  );
  expect(screen.queryByText("Spending card")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cards" }));
  expect(screen.getByRole("heading", { name: "Dashboard cards" })).toBeVisible();
  expect(screen.getByText("Spending card")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Close Dashboard cards" }));
  expect(screen.queryByText("Spending card")).toBeNull();
});

it("shows an agent note in a sheet opened from its comment button", () => {
  h.platform.OS = "android";
  render(<AgentNote title="Mail" text="Two threads need a reply." />);
  fireEvent.click(screen.getByRole("button", { name: "Mail agent note" }));
  expect(screen.getByText("Two threads need a reply.")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Close Mail agent note" }));
  expect(screen.queryByText("Two threads need a reply.")).toBeNull();
});

it("describes card options in a centered Android sheet on wide screens", () => {
  h.platform.OS = "android";
  h.width = 1024;
  render(
    <CardOptions title="Calendar" description="Choose what this card shows." close={vi.fn()}>
      <span>Show all-day events</span>
    </CardOptions>,
  );
  expect(screen.getByText("Choose what this card shows.")).toBeVisible();
  expect(screen.getByText("Show all-day events")).toBeVisible();
  // A closable sheet has no separate opener.
  expect(screen.queryByRole("button", { name: "Calendar" })).toBeNull();
});

it("labels each spending segment for assistive technology", () => {
  render(<SpendingSegment label="Groceries $120" amount={120} color="#22c55e" />);
  expect(screen.getByRole("group", { name: "Groceries $120" })).toBeInTheDocument();
});
