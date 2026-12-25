// @vitest-environment jsdom
import { taskRowColors } from "@personal-os/design-tokens/native";
import type { TaskWorkspaceItem } from "@personal-os/domain";
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { TaskRow } from "./task-row";

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ scheme: "light" as "light" | "dark" }));
type Style = Record<string, unknown> | false | undefined | Style[];
const flat = (style: Style): Record<string, unknown> =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : style || {};
// Exposes the colors each element receives so the row's token use is observable.
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  useColorScheme: () => h.scheme,
  View: ({ children, style }: PropsWithChildren<{ style?: Style }>) => (
    <div
      data-background={String(flat(style).backgroundColor ?? "")}
      data-border={String(flat(style).borderColor ?? "")}
    >
      {children}
    </div>
  ),
  Text: ({ children, style }: PropsWithChildren<{ style?: Style }>) => (
    <span data-color={String(flat(style).color ?? "")}>{children}</span>
  ),
  Pressable: ({
    children,
    accessibilityLabel,
    accessibilityRole,
    accessibilityState,
    accessibilityValue,
  }: PropsWithChildren<{
    accessibilityLabel?: string;
    accessibilityRole?: string;
    accessibilityState?: { checked?: boolean };
    accessibilityValue?: { text?: string };
  }>) => {
    // Like the shared adapter, a checkbox exposes its checked state; a button its summary.
    const semantics =
      accessibilityRole === "checkbox"
        ? { role: "checkbox", "aria-checked": !!accessibilityState?.checked }
        : { "aria-description": accessibilityValue?.text };
    return (
      <button type="button" aria-label={accessibilityLabel} {...semantics}>
        {children}
      </button>
    );
  },
}));
vi.mock("../auth/context", () => {
  const auth = () => ({ state: { user: { planningTimezone: "UTC", theme: h.scheme } } });
  return { useAuth: auth, useOptionalAuth: auth };
});
vi.mock("../../components/icons", () => ({ Icon: () => <span aria-hidden="true" /> }));
afterEach(() => {
  cleanup();
  h.scheme = "light";
});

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
      notes: null,
      completedAt: null,
      dueAt: null,
      scheduledAt: null,
      tags: [],
      priority: "medium",
      estimateMinutes: null,
      lifecycle: "open",
      ...record,
    },
  }) as unknown as TaskWorkspaceItem;
const show = (value: TaskWorkspaceItem, compact = false) =>
  render(
    <TaskRow
      item={value}
      details={["notes"]}
      compact={compact}
      marked={false}
      selecting={false}
      pending={false}
      first
      last
      onSelect={() => {}}
      onComplete={() => {}}
      onOpen={() => {}}
    />,
  );
const indicator = () => screen.getByRole("checkbox").firstElementChild as HTMLElement;

it.each(["light", "dark"] as const)(
  "colors the %s row from the generated task-row roles",
  (scheme) => {
    h.scheme = scheme;
    const roles = taskRowColors[scheme];
    show(item("task", { dueAt: "2020-01-01T12:00:00Z", notes: "Landlord portal" }));
    expect(indicator().dataset.border).toBe(roles.statusOpen);
    // A missed deadline is stated, never colored: it takes the row's own secondary color.
    expect(screen.getByText(/^Was due /).dataset.color).toBeFalsy();
    expect(screen.getByText("Landlord portal").dataset.color).toBe(roles.labelSecondary);
    cleanup();
    show(item("task", { lifecycle: "completed", completedAt: "2026-11-01T12:00:00Z" }));
    expect(indicator().dataset.background).toBe(roles.statusCompleted);
  },
);

it("names every status in text or accessibility state, never by color alone", () => {
  show(item("task"));
  expect(screen.getByRole("checkbox", { name: "Complete Pay rent" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  cleanup();
  show(item("task", { lifecycle: "completed", completedAt: "2026-11-01T12:00:00Z" }));
  expect(screen.getByRole("checkbox", { name: "Reopen Pay rent" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  cleanup();
  show(item("task", { dueAt: "2020-01-01T12:00:00Z" }));
  expect(screen.getByText(/^Was due /)).toBeVisible();
  cleanup();
  // Compact Today rows hide metadata, so the accessible summary names the missed deadline.
  show(item("reminder", { dueAt: "2020-01-01T12:00:00Z" }), true);
  const open = screen.getByRole("button", { name: "Open reminder: Pay rent" });
  expect(open.getAttribute("aria-description")).toMatch(/^Reminder, Was due /);
});
