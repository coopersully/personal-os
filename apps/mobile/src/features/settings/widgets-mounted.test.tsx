// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { platformSettingsScreens } from "./platform-screens";
import { platformSettingsScreens as iosScreens } from "./platform-screens.ios";
import { briefingAutomations, WidgetsSettingsScreen } from "./widgets";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  full: true,
  shown: false,
  saves: true,
  set: vi.fn(),
  error: vi.fn(),
  setSteps: vi.fn(),
  setAmounts: vi.fn(),
  redraw: vi.fn(async () => true),
}));
// The other iPhone screens have tests of their own.
vi.mock("./activity-phone", () => ({ PhoneActivityScreen: () => null }));
vi.mock("./agents-overview", () => ({ AgentsOverviewScreen: () => null }));
vi.mock("./texting-chat", () => ({ PhoneTextingScreen: () => null }));
vi.mock("../widgets/finance-widget-settings", () => ({
  showAmountsWhenLocked: () => false,
  setShowAmountsWhenLocked: (value: boolean) => {
    h.setAmounts(value);
    return h.saves;
  },
}));
vi.mock("../../navigation/access", () => ({ useWorkspaceAccess: () => ({ full: h.full }) }));
vi.mock("../widgets/ritual-live-activity", () => ({ redrawRitualLiveActivity: h.redraw }));
vi.mock("../widgets/today-widget-settings", () => ({
  showTitlesOnLockScreen: () => h.shown,
  setShowTitlesOnLockScreen: (value: boolean) => {
    h.set(value);
    return h.saves;
  },
  showRitualStepsOnLockScreen: () => true,
  setShowRitualStepsOnLockScreen: (value: boolean) => {
    h.setSteps(value);
    return h.saves;
  },
}));
vi.mock("sonner-native", () => ({ toast: { error: h.error } }));
vi.mock("../../components/forms/section-content", () => ({
  SectionNote: ({ children }: PropsWithChildren) => <p>{children}</p>,
}));
vi.mock("../tasks/ui", () => ({
  FormBody: ({ children }: PropsWithChildren) => <main>{children}</main>,
  Section: ({ title, children }: PropsWithChildren<{ title?: string }>) => (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  ),
  ToggleRow: ({
    label,
    detail,
    value,
    onChange,
  }: {
    label: string;
    detail?: string;
    value: boolean;
    onChange: (value: boolean) => void;
  }) => (
    <label>
      {label}
      <input
        type="checkbox"
        role="switch"
        aria-checked={value}
        aria-label={label}
        checked={value}
        onChange={(event) => onChange(event.target.checked)}
      />
      <small>{detail}</small>
    </label>
  ),
}));

beforeEach(() => {
  h.full = true;
  h.shown = false;
  h.saves = true;
  h.set.mockClear();
  h.error.mockClear();
  h.setSteps.mockClear();
  h.setAmounts.mockClear();
  h.redraw.mockClear();
});
afterEach(cleanup);

it("is an iPhone-only settings screen", () => {
  expect(platformSettingsScreens).toEqual({});
  expect(iosScreens.widgets).toBe(WidgetsSettingsScreen);
});

it("keeps titles off a locked phone by default and saves the opt-in silently", () => {
  render(<WidgetsSettingsScreen />);
  const toggle = screen.getByRole("switch", { name: "Show titles on lock screen" });
  expect(toggle).not.toBeChecked();
  fireEvent.click(toggle);
  expect(h.set).toHaveBeenCalledWith(true);
  expect(toggle).toBeChecked();
  expect(h.error).not.toHaveBeenCalled();
});

it("reports a change that did not save with one Sonner error and no inline copy", () => {
  h.saves = false;
  render(<WidgetsSettingsScreen />);
  const toggle = screen.getByRole("switch", { name: "Show titles on lock screen" });
  fireEvent.click(toggle);
  expect(toggle).not.toBeChecked();
  expect(h.error).toHaveBeenCalledOnce();
  expect(h.error).toHaveBeenCalledWith("Couldn’t change lock screen titles", {
    description: "Open nohmi again after it finishes setting up widgets.",
  });
  expect(screen.queryByText(/Couldn’t change/)).toBeNull();
});

it("names ritual steps by default, and hiding them redraws the Live Activity", () => {
  render(<WidgetsSettingsScreen />);
  const toggle = screen.getByRole("switch", { name: "Show ritual steps on lock screen" });
  expect(toggle).toBeChecked();
  h.saves = false;
  fireEvent.click(toggle);
  expect(toggle).toBeChecked();
  expect(h.redraw).not.toHaveBeenCalled();
  expect(h.error).toHaveBeenCalledWith("Couldn’t change ritual steps", {
    description: "Open nohmi again after it finishes setting up widgets.",
  });
  expect(screen.queryByText(/Couldn’t change/)).toBeNull();
  h.saves = true;
  fireEvent.click(toggle);
  expect(h.setSteps).toHaveBeenLastCalledWith(false);
  expect(toggle).not.toBeChecked();
  expect(h.redraw).toHaveBeenCalledOnce();
});

it("says when hidden steps may still be on the Lock Screen", async () => {
  h.redraw.mockResolvedValueOnce(false);
  render(<WidgetsSettingsScreen />);
  fireEvent.click(screen.getByRole("switch", { name: "Show ritual steps on lock screen" }));
  await vi.waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Steps may still show on your lock screen", {
      description: "Swipe the ritual away there to hide them now.",
    }),
  );
  expect(screen.queryByText(/may still show/)).toBeNull();
});

it("explains both briefing automations with the nohmi shortcut instead of faking them", () => {
  render(<WidgetsSettingsScreen />);
  for (const automation of briefingAutomations) {
    expect(screen.getByRole("heading", { name: automation.title })).toBeInTheDocument();
    expect(automation.steps).toContain("Play my nohmi briefing");
  }
  expect(screen.getByText(/What needs me today in nohmi\?/)).toBeInTheDocument();
});

it("keeps amounts off a locked phone by default and reports a failed save through Sonner", () => {
  render(<WidgetsSettingsScreen />);
  const toggle = screen.getByRole("switch", { name: "Show amounts when locked" });
  expect(toggle).not.toBeChecked();
  h.saves = false;
  fireEvent.click(toggle);
  expect(h.error).toHaveBeenCalledWith(
    "Couldn’t change lock screen amounts",
    expect.objectContaining({
      description: "Open nohmi again after it finishes setting up widgets.",
    }),
  );
  expect(toggle).not.toBeChecked();
  expect(screen.queryByText(/Couldn’t change/)).toBeNull();
  h.saves = true;
  h.error.mockClear();
  fireEvent.click(toggle);
  expect(h.setAmounts).toHaveBeenLastCalledWith(true);
  expect(toggle).toBeChecked();
  expect(h.error).not.toHaveBeenCalled();
});

it("shows a Finances-only account just the money settings", () => {
  h.full = false;
  render(<WidgetsSettingsScreen />);
  expect(screen.getAllByRole("switch")).toEqual([
    screen.getByRole("switch", { name: "Show amounts when locked" }),
  ]);
  expect(screen.getByText(/Am I okay in nohmi\?/)).toBeInTheDocument();
  expect(screen.queryByText(/briefing/)).toBeNull();
});
