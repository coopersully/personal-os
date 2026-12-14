// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { SetupAgent } from "./setup-agent";

const h = vi.hoisted(() => ({ chatReady: false, enabled: true, alert: vi.fn(), check: vi.fn() }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Alert: { alert: h.alert },
}));
vi.mock("expo-router", () => ({ router: { push: vi.fn() }, useFocusEffect: vi.fn() }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/copy-button", () => ({
  CopyButton: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));
vi.mock("./setup-illustration", () => ({ SetupIllustration: () => null }));
vi.mock("./setup-routine", () => ({ SetupRoutine: () => null }));
vi.mock("./context", () => ({ mobileAppOrigin: "https://example.test" }));
vi.mock("../../theme", () => ({ useTheme: () => ({}) }));
vi.mock("../settings/data", () => ({
  useSettingsAction: () => ({ pending: false, run: vi.fn() }),
  useSettingsResource: (name: string) => ({
    refetch: h.check,
    data:
      name === "texting"
        ? { state: null }
        : {
            chatReady: h.chatReady,
            readiness: "ready",
            enabled: h.enabled,
            routines: [{ id: "routine", label: "Claude" }],
            instructions: "Routine instructions",
          },
  }),
}));
vi.mock("../../components/forms/section-content", () => ({
  SectionNote: ({ children }: PropsWithChildren) => <p>{children}</p>,
}));
vi.mock("../settings/provider-mark", () => ({ ProviderMark: () => null }));
vi.mock("../settings/settings-row", () => ({
  SettingsActionRow: ({ label, disabled }: { label: string; disabled?: boolean }) => (
    <button type="button" disabled={disabled}>
      {label}
    </button>
  ),
  SettingsDetailRow: ({ value }: { value: string }) => <span>{value}</span>,
}));
vi.mock("../tasks/ui", () => ({
  Action: ({
    label,
    disabled,
    onPress,
  }: {
    label: string;
    disabled?: boolean;
    onPress: () => void;
  }) => (
    <button type="button" disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
  ToggleRow: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: boolean;
    onChange: (value: boolean) => void;
  }) => (
    <button type="button" onClick={() => onChange(!value)}>
      {label}
    </button>
  ),
  Section: ({ children }: PropsWithChildren) => <section>{children}</section>,
}));
afterEach(() => {
  cleanup();
  h.chatReady = false;
  h.enabled = true;
  vi.clearAllMocks();
});
it("shows Claude instructions on request", () => {
  const view = render(<SetupAgent step={0} />);
  expect(screen.queryByText("View verified texting number")).toBeNull();
  view.rerender(<SetupAgent step={1} />);
  expect(screen.queryByText("Routine instructions")).toBeNull();
  expect(screen.getByText("Copy reply instructions")).toBeInTheDocument();
  expect(screen.getByText("Open Claude routines")).toBeInTheDocument();
  expect(screen.queryByText("View verified texting number")).toBeNull();
  view.rerender(<SetupAgent step={5} />);
  expect(screen.getByText("Review reply settings")).toBeInTheDocument();
});
it("allows enabling a registered routine before connecting a phone", () => {
  h.enabled = false;
  render(<SetupAgent step={5} registeredId="routine" />);
  const enable = screen.getByRole("button", { name: "Enable replies with Claude" });
  expect(enable).toBeDisabled();
  fireEvent.click(screen.getByText("I added the instructions and turned off paid extra usage"));
  expect(enable).toBeEnabled();
});
it("offers the first in-app greeting when the routine is ready without a phone", () => {
  h.chatReady = true;
  render(<SetupAgent step={3} />);
  expect(screen.getByText("your agent is ready")).toBeInTheDocument();
  expect(screen.getByText(/open Agent Chat and say hello/)).toBeInTheDocument();
  expect(screen.queryByText("Open Claude routines")).toBeNull();
});

it("shows progress and only the current step", () => {
  render(<SetupAgent step={2} />);
  expect(screen.getByRole("heading", { name: "Connect Agent Chat" })).toBeInTheDocument();
  expect(screen.getByText("Claude setup · Step 2 of 4")).toBeInTheDocument();
  expect(screen.queryByText("Connect nohmi")).toBeNull();
  expect(screen.queryByText("Enable replies")).toBeNull();
});
