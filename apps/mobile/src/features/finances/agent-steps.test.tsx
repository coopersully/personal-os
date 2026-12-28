// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { FinanceAgentStepsScreen } from "./agent-steps";

vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  owner: "owner-a",
  timezone: "America/New_York" as string | undefined,
  params: {} as Record<string, string>,
  push: vi.fn(),
  navigate: vi.fn(),
  replace: vi.fn(),
  setParams: vi.fn(),
  back: vi.fn(),
  alert: vi.fn(),
  platform: "ios",
  screen: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
  dismiss: vi.fn(),
  info: vi.fn(),
  loading: vi.fn(() => "feedback"),
  api: {
    getFinanceAgentSteps: vi.fn(),
    updateFinanceAgentSteps: vi.fn(),
  },
}));
vi.mock("react-native", () => {
  const Box = ({
    children,
    testID,
    accessibilityLabel,
  }: PropsWithChildren<{ testID?: string; accessibilityLabel?: string }>) => (
    <div data-testid={testID} title={accessibilityLabel}>
      {children}
    </div>
  );
  return {
    StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
    AppState: { currentState: "active", addEventListener: () => ({ remove: vi.fn() }) },
    Keyboard: { addListener: () => ({ remove: vi.fn() }) },
    useWindowDimensions: () => ({ height: 852, width: 393 }),
    Image: () => null,
    View: Box,
    ScrollView: Box,
    Text: Box,
    Modal: ({ children, visible }: PropsWithChildren<{ visible?: boolean }>) =>
      visible ? <div role="dialog">{children}</div> : null,
    ActivityIndicator: ({ accessibilityLabel }: { accessibilityLabel?: string }) => (
      <span role="progressbar" aria-label={accessibilityLabel} />
    ),
    Alert: { alert: h.alert },
    Platform: {
      get OS() {
        return h.platform;
      },
    },
    useColorScheme: () => "light",
    Switch: ({
      accessibilityLabel,
      value,
      onValueChange,
      disabled,
    }: {
      accessibilityLabel?: string;
      value: boolean;
      onValueChange: (value: boolean) => void;
      disabled?: boolean;
    }) => (
      <input
        type="checkbox"
        aria-label={accessibilityLabel}
        checked={value}
        disabled={disabled}
        onChange={(event) => onValueChange(event.target.checked)}
      />
    ),
    Pressable: ({
      children,
      onPress,
      disabled,
      accessibilityLabel,
      accessibilityState,
    }: PropsWithChildren<{
      onPress?: () => void;
      disabled?: boolean;
      accessibilityLabel?: string;
      accessibilityState?: { selected?: boolean; checked?: boolean };
    }>) => (
      <button
        type="button"
        aria-label={accessibilityLabel}
        aria-pressed={accessibilityState?.selected ?? accessibilityState?.checked}
        disabled={disabled}
        onClick={onPress}
      >
        {typeof children === "function" ? null : children}
      </button>
    ),
    TextInput: ({
      accessibilityLabel,
      value,
      onChangeText,
      editable = true,
    }: {
      accessibilityLabel?: string;
      value: string;
      onChangeText: (value: string) => void;
      editable?: boolean;
    }) => (
      <input
        aria-label={accessibilityLabel}
        disabled={!editable}
        value={value}
        onChange={(event) => onChangeText(event.target.value)}
      />
    ),
  };
});
vi.mock("../../components/screen", () => ({
  Screen: ({
    children,
    refreshScope,
  }: PropsWithChildren<{ refreshScope?: readonly string[] | undefined }>) => (
    <main data-refresh={refreshScope?.join(" ") ?? "none"}>{children}</main>
  ),
}));
vi.mock("../../components/icons", () => ({
  Icon: ({ name }: { name: string }) => <span data-icon={name} />,
}));
vi.mock("../../components/glass-surface", () => ({
  GlassSurface: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
vi.mock("../auth/context", () => ({
  useOptionalAuth: () => null,
  useAuth: () => ({
    state: { user: { id: h.owner, planningTimezone: h.timezone } },
    session: { api: () => h.api, epoch: () => h.owner },
  }),
}));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("expo-router", () => ({
  router: h,
  useLocalSearchParams: () => h.params,
  useFocusEffect: () => undefined,
  Stack: {
    Screen: ({
      options,
    }: {
      options: { title?: string; headerLeft?: () => ReactNode; headerRight?: () => ReactNode };
    }) => {
      h.screen(options);
      return (
        <>
          {options.headerLeft?.() ?? null}
          {options.headerRight?.() ?? null}
        </>
      );
    },
  },
}));

const defaults = [
  ["chat", "Answer Finance chat first", true],
  ["connection", "Check in on the original connection", true],
  ["maintenance", "Continue or start maintenance", true],
  ["context", "Read the person's profile, goals and playbook", false],
  ["monthly", "Follow monthly work and review policy", false],
  ["budget", "Prepare budgets for approval", true],
  ["inbox", "Clear the review inbox with evidence", false],
  ["report", "Keep context in nohmi and report", false],
] as const;
const ADDED = "c0000000-0000-4000-8000-000000000001";
type Overlay = {
  defaults: { id: string; enabled: boolean; text: string | null }[];
  added: { id: string; title: string; text: string; enabled: boolean }[];
};
function steps(version: number, overlay: Overlay = { defaults: [], added: [] }) {
  return {
    version,
    instructionVersion: 5,
    overlay,
    updatedAt: null,
    authority: "person_steps_never_authorize",
    steps: [
      ...defaults.map(([id, title, locked]) => {
        const choice = overlay.defaults.find((entry) => entry.id === id);
        return {
          id,
          kind: "default",
          title,
          defaultText: `nohmi's ${id} wording`,
          text: choice?.text ?? `nohmi's ${id} wording`,
          reworded: Boolean(choice?.text),
          enabled: choice?.enabled ?? true,
          locked,
        };
      }),
      ...overlay.added.map((step) => ({
        ...step,
        kind: "added",
        defaultText: null,
        reworded: false,
        locked: false,
      })),
    ],
  };
}
function mount(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
async function open(initial = steps(0)) {
  h.api.getFinanceAgentSteps.mockResolvedValue(initial);
  mount(<FinanceAgentStepsScreen />);
  await screen.findByRole("button", { name: "Answer Finance chat first" });
}
const toggle = (title: string) => screen.getByLabelText(`${title} on`) as HTMLInputElement;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
function noToastsBut(...allowed: unknown[]) {
  for (const toast of [h.error, h.success, h.info, h.loading])
    if (!allowed.includes(toast)) expect(toast).not.toHaveBeenCalled();
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  for (const mock of Object.values(h.api)) mock.mockReset();
});

it("offers no pull to refresh while a step draft is open", async () => {
  await open();
  expect(screen.getByRole("main")).toHaveAttribute("data-refresh", "finances");
  press("Add a step");
  expect(screen.getByRole("main")).toHaveAttribute("data-refresh", "none");
  press("Cancel");
  expect(screen.getByRole("main")).toHaveAttribute("data-refresh", "finances");
});

it("lists every step in order with locked steps always on", async () => {
  await open(
    steps(2, {
      defaults: [{ id: "report", enabled: true, text: "Sundays only." }],
      added: [{ id: ADDED, title: "Watch the gym", text: "Ask first.", enabled: true }],
    }),
  );
  for (const [, title, locked] of defaults) {
    expect(toggle(title).checked).toBe(true);
    expect(toggle(title).disabled).toBe(locked);
  }
  expect(screen.getAllByText("Always on. nohmi keeps this step as written.")).toHaveLength(4);
  expect(screen.getByText("In your words")).toBeTruthy();
  expect(toggle("Watch the gym").disabled).toBe(false);
  expect(screen.getByText("Add a step")).toBeTruthy();
});

it("shows a locked step's wording without letting it change", async () => {
  await open();
  press("Continue or start maintenance");
  const wording = screen.getByLabelText(
    "Continue or start maintenance wording",
  ) as HTMLInputElement;
  expect(wording.value).toBe("nohmi's maintenance wording");
  expect(wording.disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
});

it("saves a switch silently at the version it read", async () => {
  await open(steps(3));
  h.api.updateFinanceAgentSteps.mockResolvedValue(
    steps(4, { defaults: [{ id: "monthly", enabled: false, text: null }], added: [] }),
  );
  fireEvent.click(toggle("Follow monthly work and review policy"));
  await waitFor(() =>
    expect(h.api.updateFinanceAgentSteps).toHaveBeenCalledWith({
      expectedVersion: 3,
      overlay: { defaults: [{ id: "monthly", enabled: false, text: null }], added: [] },
    }),
  );
  await waitFor(() => expect(toggle("Follow monthly work and review policy").checked).toBe(false));
  noToastsBut();
});

it("rewords a step, then returns it to nohmi's wording", async () => {
  await open(steps(0));
  h.api.updateFinanceAgentSteps.mockResolvedValueOnce(
    steps(1, { defaults: [{ id: "report", enabled: true, text: "Sundays only." }], added: [] }),
  );
  press("Keep context in nohmi and report");
  type("Keep context in nohmi and report wording", "  Sundays only.  ");
  press("Save");
  await waitFor(() =>
    expect(h.api.updateFinanceAgentSteps).toHaveBeenLastCalledWith({
      expectedVersion: 0,
      overlay: { defaults: [{ id: "report", enabled: true, text: "Sundays only." }], added: [] },
    }),
  );
  await screen.findByText("In your words");
  h.api.updateFinanceAgentSteps.mockResolvedValueOnce(steps(2));
  press("Keep context in nohmi and report");
  press("Use nohmi's wording");
  await waitFor(() =>
    expect(h.api.updateFinanceAgentSteps).toHaveBeenLastCalledWith({
      expectedVersion: 1,
      overlay: { defaults: [], added: [] },
    }),
  );
  noToastsBut();
});

it("adds and deletes the person's own step", async () => {
  await open(steps(0));
  const added = { title: "Watch the gym", text: "Ask before I renew.", enabled: true };
  h.api.updateFinanceAgentSteps.mockImplementationOnce(async (input: { overlay: Overlay }) =>
    steps(1, input.overlay),
  );
  press("Add a step");
  type("Title", " Watch the gym ");
  type("New step wording", "Ask before I renew.");
  press("Add");
  await waitFor(() =>
    expect(h.api.updateFinanceAgentSteps).toHaveBeenCalledWith({
      expectedVersion: 0,
      overlay: { defaults: [], added: [{ id: expect.any(String), ...added }] },
    }),
  );
  await screen.findByRole("button", { name: "Watch the gym" });
  h.api.updateFinanceAgentSteps.mockResolvedValueOnce(steps(2));
  press("Watch the gym");
  press("Delete");
  await waitFor(() =>
    expect(h.api.updateFinanceAgentSteps).toHaveBeenLastCalledWith({
      expectedVersion: 1,
      overlay: { defaults: [], added: [] },
    }),
  );
  await waitFor(() => expect(screen.queryByRole("button", { name: "Watch the gym" })).toBeNull());
  noToastsBut();
});

it("reports a failed save in one Sonner toast and never inline", async () => {
  await open(steps(5));
  h.api.updateFinanceAgentSteps.mockRejectedValue(
    new ApiClientError({ code: "conflict", message: "changed", status: 409 }),
  );
  h.api.getFinanceAgentSteps.mockResolvedValue(steps(6));
  fireEvent.click(toggle("Clear the review inbox with evidence"));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Steps not saved", {
      description: "They changed elsewhere. The latest steps are shown.",
    }),
  );
  expect(h.error).toHaveBeenCalledTimes(1);
  noToastsBut(h.error);
  expect(screen.queryByText(/Steps not saved/)).toBeNull();
  expect(screen.queryByText(/changed elsewhere/)).toBeNull();
  await waitFor(() => expect(h.api.getFinanceAgentSteps).toHaveBeenCalledTimes(2));
  expect(toggle("Clear the review inbox with evidence").checked).toBe(true);

  h.api.updateFinanceAgentSteps.mockRejectedValue(
    new ApiClientError({ code: "invalid_request", message: "Too long.", status: 400 }),
  );
  fireEvent.click(toggle("Clear the review inbox with evidence"));
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith("Steps not saved", {
      description: "Nothing changed. Too long.",
    }),
  );
  expect(screen.queryByText(/Nothing changed/)).toBeNull();
});

it("changes only the added step that was touched and says which ones are off", async () => {
  const other = "c0000000-0000-4000-8000-000000000002";
  const added = [
    { id: ADDED, title: "Watch the gym", text: "Ask first.", enabled: false },
    { id: other, title: "Check the rent", text: "Every month.", enabled: true },
  ];
  await open(steps(5, { defaults: [], added }));
  expect(screen.getByText("Your step · Off")).toBeTruthy();
  expect(screen.getByText("Your step")).toBeTruthy();
  h.api.updateFinanceAgentSteps.mockImplementation(async (input: { overlay: Overlay }) =>
    steps(6, input.overlay),
  );
  fireEvent.click(toggle("Watch the gym"));
  await waitFor(() => expect(toggle("Watch the gym").checked).toBe(true));
  expect(h.api.updateFinanceAgentSteps).toHaveBeenLastCalledWith({
    expectedVersion: 5,
    overlay: { defaults: [], added: [{ ...added[0], enabled: true }, added[1]] },
  });
  press("Check the rent");
  type("Title", "Check rent and power");
  press("Save");
  await screen.findByRole("button", { name: "Check rent and power" });
  expect(h.api.updateFinanceAgentSteps.mock.lastCall?.[0].overlay.added[0].title).toBe(
    "Watch the gym",
  );
});

it("closes an open step when it is pressed again and forgets wording typed back to nohmi's", async () => {
  await open(
    steps(2, { defaults: [{ id: "report", enabled: true, text: "Sundays only." }], added: [] }),
  );
  press("Keep context in nohmi and report");
  expect(screen.getByLabelText("Keep context in nohmi and report wording")).toBeTruthy();
  press("Keep context in nohmi and report");
  expect(screen.queryByLabelText("Keep context in nohmi and report wording")).toBeNull();
  h.api.updateFinanceAgentSteps.mockResolvedValue(steps(3));
  press("Keep context in nohmi and report");
  type("Keep context in nohmi and report wording", "nohmi's report wording");
  press("Save");
  await waitFor(() =>
    expect(h.api.updateFinanceAgentSteps).toHaveBeenCalledWith({
      expectedVersion: 2,
      overlay: { defaults: [], added: [] },
    }),
  );
});

it("drops a save that finishes after the screen closed", async () => {
  for (const settle of ["resolve", "reject"] as const) {
    await open(steps(3));
    let finish!: () => void;
    h.api.updateFinanceAgentSteps.mockReturnValue(
      new Promise((resolve, reject) => {
        finish = () => (settle === "resolve" ? resolve(steps(4)) : reject(new Error("offline")));
      }),
    );
    fireEvent.click(toggle("Follow monthly work and review policy"));
    cleanup();
    await act(async () => finish());
    noToastsBut();
  }
});
