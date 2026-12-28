// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type { FinanceOnboardingSnapshot } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FinanceSetupScreen, FinishFinanceSetup, resetFinanceSetupAutoOpen } from "./setup";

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
    getFinanceOnboarding: vi.fn(),
    saveFinanceOnboardingAnswers: vi.fn(),
    completeFinanceOnboarding: vi.fn(),
    setupFinances: vi.fn(),
    maintainFinances: vi.fn(),
    getFinanceMaintenanceHistory: vi.fn(),
    getFinanceBudget: vi.fn(),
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
vi.mock("./setup-flow", () => ({ FinanceSetupFlow: () => <p>Guided setup</p> }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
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

const RUN = "90000000-0000-4000-8000-000000000001";

const household = {
  questionId: "household",
  label: "Household",
  disposition: "unreviewed",
  answerSummary: "Two adults",
  allowsNone: false,
} as const;
const debts = {
  questionId: "debts",
  label: "Debts",
  disposition: "unreviewed",
  answerSummary: null,
  allowsNone: true,
} as const;
const snapshot: FinanceOnboardingSnapshot = {
  revision: 3,
  completedAt: null,
  existingAccess: false,
  source: { state: "usable", summary: "Two accounts are connected.", recoveryHref: null },
  contextReview: "needs_review",
  questions: [household, debts],
  displayPreferences: { reviewed: false, summary: ["Amounts are shown in USD."] },
  automationChoice: null,
  manualVisibility: "auto",
  automation: {
    registrationCount: 0,
    authorizedRegistrationWithCadence: false,
    chatVerification: "unavailable",
    canSendChat: false,
    historyAvailable: false,
  },
};
/** The server's snapshot once the draft below has been saved. */
const saved: FinanceOnboardingSnapshot = {
  ...snapshot,
  revision: 4,
  contextReview: "reviewed",
  questions: [
    { ...household, disposition: "answered" },
    { ...debts, disposition: "none" },
  ],
  displayPreferences: { ...snapshot.displayPreferences, reviewed: true },
  automationChoice: "later",
};
const result = <T,>(data: T, outcome = "completed", headline = "Done.") => ({
  outcome,
  data,
  communication: { headline, optionalDetails: [], requiredDisclosures: [] },
});
const maintenance = (status: string | null, reason: string | null = null) => ({
  run: status ? { id: RUN, status } : null,
  challengeId: null,
  nextAction: reason
    ? {
        tool: "maintain_finances",
        arguments: { operation: "resume", runId: RUN },
        reason,
      }
    : null,
  recovery: null,
});
const rejection = (status: number, message = "rejected") =>
  new ApiClientError({ code: "error", message, status });
let client: QueryClient;
function mount(node: ReactNode = <FinanceSetupScreen />) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
/** Finished setup: the screen keeps budget and record upkeep. */
const finished: FinanceOnboardingSnapshot = { ...saved, completedAt: "2026-11-18T15:00:00.000Z" };
async function loaded() {
  h.api.getFinanceOnboarding.mockResolvedValue(finished);
  mount();
  await screen.findByRole("button", { name: /Start initial maintenance|Check maintenance/ });
}
/** A success is never written on the page, and a problem at most once: in the form or its alert. */
function expectResultSaidOnce() {
  for (const [message] of h.success.mock.calls)
    expect(screen.queryByText(String(message))).toBeNull();
  for (const said of [h.error, h.info])
    for (const [message] of said.mock.calls)
      expect(screen.queryAllByText(String(message)).length).toBeLessThan(2);
}

beforeEach(() => {
  h.owner = "owner-a";
  h.api.getFinanceOnboarding.mockResolvedValue(snapshot);
  h.api.getFinanceBudget.mockResolvedValue(result(null));
  h.api.getFinanceMaintenanceHistory.mockResolvedValue({ items: [], nextCursor: null });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  for (const mock of Object.values(h.api)) mock.mockReset();
});

// Loading

it("offers a retry when setup cannot load", async () => {
  h.api.getFinanceOnboarding.mockRejectedValue(rejection(500));
  mount();
  await screen.findByRole("button", { name: /Retry loading/ });
  expect(h.error).toHaveBeenCalledWith("Couldn’t load finance data", expect.any(Object));
});

// Budget

it("prepares a budget draft and reads the plan again", async () => {
  await loaded();
  h.api.setupFinances.mockResolvedValue(result({}));
  press("Prepare budget");
  expect(h.loading).toHaveBeenCalledWith("Preparing budget…");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Budget draft prepared", expect.any(Object)),
  );
  expect(h.api.setupFinances).toHaveBeenCalledExactlyOnceWith({ operation: "prepare_budget" });
  await waitFor(() => expect(h.api.getFinanceBudget).toHaveBeenCalledTimes(2));
  expectResultSaidOnce();
});

it("offers the saved budget instead of preparing another", async () => {
  h.api.getFinanceBudget.mockResolvedValue(result({ id: "plan", status: "proposed" }));
  await loaded();
  press(await screen.findByRole("button", { name: /Open budget/ }).then(() => /Open budget/));
  expect(h.navigate).toHaveBeenCalledWith("/finances/plan");
  expect(screen.queryByRole("button", { name: "Prepare budget" })).toBeNull();
});

it("reports a budget that was not prepared or not confirmed", async () => {
  await loaded();
  h.api.setupFinances.mockResolvedValueOnce(result({}, "failed", "Record your income first."));
  press("Prepare budget");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Record your income first.", expect.any(Object)),
  );
  h.api.setupFinances.mockRejectedValueOnce(rejection(422, "Profile is incomplete."));
  press("Prepare budget");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Budget not prepared. Profile is incomplete.",
      expect.any(Object),
    ),
  );
  h.api.setupFinances.mockRejectedValueOnce(rejection(502));
  press("Prepare budget");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm the budget was prepared. Check Plan before trying again.",
      expect.any(Object),
    ),
  );
  expect(h.api.setupFinances).toHaveBeenCalledTimes(3);
  expectResultSaidOnce();
});

// Maintenance

it("starts maintenance and shows its stage, headline and next action", async () => {
  await loaded();
  h.api.maintainFinances.mockResolvedValue(
    result(
      maintenance("running", "Check again once the evidence is processed."),
      "work_remaining",
      "Processing 12 transactions.",
    ),
  );
  press("Start initial maintenance");
  expect(h.loading).toHaveBeenCalledWith("Checking maintenance…");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Maintenance status updated", expect.any(Object)),
  );
  expect(h.api.maintainFinances).toHaveBeenCalledExactlyOnceWith({
    operation: "start",
    scope: { type: "all_outstanding" },
  });
  expect(screen.getByText("Processing transaction evidence")).toBeTruthy();
  expect(screen.getByText("Processing 12 transactions.")).toBeTruthy();
  expect(screen.getByText("Check again once the evidence is processed.")).toBeTruthy();

  // The run it returned is resumed rather than started again.
  h.api.maintainFinances.mockResolvedValue(
    result(maintenance("completed_with_questions"), "user_input_required", "Two questions remain."),
  );
  press("Check maintenance progress");
  await waitFor(() => expect(h.api.maintainFinances).toHaveBeenCalledTimes(2));
  expect(h.api.maintainFinances).toHaveBeenLastCalledWith({ operation: "resume", runId: RUN });
  await screen.findByText("Maintenance complete with questions");
  press(/Answer in Review/);
  expect(h.navigate).toHaveBeenCalledWith("/finances/assistant?view=For+you");
  expectResultSaidOnce();
});

it("shows a run that closed unchecked without asking for answers", async () => {
  const closed = maintenance("completed_with_questions", "Start a new run.");
  h.api.getFinanceMaintenanceHistory.mockResolvedValue({
    items: [
      { ...closed, run: { ...closed.run, settledResult: { code: "finance_challenge_expired" } } },
    ],
    nextCursor: null,
  });
  await loaded();
  await screen.findByText("Maintenance closed without changes");
  expect(screen.queryByText(/Answer in Review/)).toBeNull();
  expect(screen.getByRole("button", { name: "Start initial maintenance" })).toBeTruthy();
});

it("resumes the latest unfinished run the server reports", async () => {
  h.api.getFinanceMaintenanceHistory.mockResolvedValue({
    items: [maintenance("awaiting_approval", "Approve the proposed action.")],
    nextCursor: null,
  });
  await loaded();
  await screen.findByText("Action approval required");
  expect(h.api.getFinanceMaintenanceHistory).toHaveBeenCalledWith({ limit: 1 });
  expect(screen.getByText("Approve the proposed action.")).toBeTruthy();
  h.api.maintainFinances.mockResolvedValue(
    result(maintenance("completed"), "completed", "All done."),
  );
  press("Check maintenance progress");
  await waitFor(() =>
    expect(h.api.maintainFinances).toHaveBeenCalledExactlyOnceWith({
      operation: "resume",
      runId: RUN,
    }),
  );
  // A finished run is not resumed; the next press starts a new one.
  await screen.findByText("Maintenance complete");
  expect(screen.getByRole("button", { name: "Start initial maintenance" })).toBeTruthy();
});

it("reports maintenance that failed, was refused or was not confirmed", async () => {
  await loaded();
  h.api.maintainFinances.mockResolvedValueOnce(
    result(maintenance(null), "failed", "No connected agent can run maintenance."),
  );
  press("Start initial maintenance");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "No connected agent can run maintenance.",
      expect.any(Object),
    ),
  );
  h.api.maintainFinances.mockRejectedValueOnce(rejection(403, "Maintenance is not authorized."));
  press("Start initial maintenance");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Maintenance didn’t run. Maintenance is not authorized.",
      expect.any(Object),
    ),
  );
  h.api.maintainFinances.mockRejectedValueOnce(new TypeError("Network request failed"));
  press("Start initial maintenance");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm maintenance ran. Check the latest run before starting again.",
      expect.any(Object),
    ),
  );
  // Never sent again on its own; the latest run is read again instead.
  expect(h.api.maintainFinances).toHaveBeenCalledTimes(3);
  await waitFor(() =>
    expect(h.api.getFinanceMaintenanceHistory.mock.calls.length).toBeGreaterThan(1),
  );
  expectResultSaidOnce();
});

it("re-reads the run after an unconfirmed start and resumes the one that landed", async () => {
  await loaded();
  h.api.maintainFinances.mockRejectedValueOnce(new TypeError("Network request failed"));
  const reread = Promise.withResolvers<unknown>();
  h.api.getFinanceMaintenanceHistory.mockReturnValue(reread.promise);
  press("Start initial maintenance");
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith(
      "Couldn’t confirm maintenance ran. Check the latest run before starting again.",
      expect.any(Object),
    ),
  );
  // Nothing can be started while the run that may exist has not been read.
  expect(button("Start initial maintenance").disabled).toBe(true);
  press("Start initial maintenance");
  await act(async () => reread.resolve({ items: [maintenance("running")], nextCursor: null }));
  await screen.findByText("Processing transaction evidence");
  expect(button("Check maintenance progress").disabled).toBe(false);
  expect(h.api.maintainFinances).toHaveBeenCalledTimes(1);
  expectResultSaidOnce();
});

it("keeps Start closed while the run cannot be read after an unconfirmed start", async () => {
  await loaded();
  h.api.maintainFinances.mockRejectedValueOnce(rejection(503));
  h.api.getFinanceMaintenanceHistory.mockRejectedValue(rejection(500));
  press("Start initial maintenance");
  const check = await screen.findByRole("button", { name: /Check the latest run/ });
  expect(button("Start initial maintenance").disabled).toBe(true);
  // A check that fails changes nothing.
  h.loading.mockClear();
  fireEvent.click(check);
  expect(h.loading).toHaveBeenCalledExactlyOnceWith("Checking the latest run…");
  await waitFor(() =>
    expect(h.error).toHaveBeenLastCalledWith(
      "Couldn’t read the latest run. Check again before starting.",
      expect.any(Object),
    ),
  );
  expect(button("Start initial maintenance").disabled).toBe(true);
  h.api.getFinanceMaintenanceHistory.mockResolvedValue({ items: [], nextCursor: null });
  press(/Check the latest run/);
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Latest run checked", expect.any(Object)),
  );
  expect(button("Start initial maintenance").disabled).toBe(false);
  expect(screen.queryByRole("button", { name: /Check the latest run/ })).toBeNull();
  expect(h.api.maintainFinances).toHaveBeenCalledTimes(1);
  expectResultSaidOnce();
});

it("shows whichever of the last response and the run read is newer", async () => {
  const stamped = (status: string, updatedAt: string, reason: string | null = null) => {
    const payload = maintenance(status, reason);
    return {
      ...payload,
      run: { ...payload.run, createdAt: "2026-11-18T14:00:00.000Z", updatedAt },
    };
  };
  await loaded();
  h.api.maintainFinances.mockResolvedValue(
    result(
      stamped("running", "2026-11-18T14:01:00.000Z"),
      "work_remaining",
      "Processing 12 transactions.",
    ),
  );
  // A read that is older than the response does not replace it.
  h.api.getFinanceMaintenanceHistory.mockResolvedValue({
    items: [stamped("queued", "2026-11-18T14:00:00.000Z")],
    nextCursor: null,
  });
  press("Start initial maintenance");
  await waitFor(() => expect(h.success).toHaveBeenCalled());
  await waitFor(() =>
    expect(h.api.getFinanceMaintenanceHistory.mock.calls.length).toBeGreaterThan(1),
  );
  await act(async () => {});
  expect(screen.getByText("Processing transaction evidence")).toBeTruthy();
  expect(screen.getByText("Processing 12 transactions.")).toBeTruthy();
  // The run then finishes elsewhere: the read is newer, and the old response's words go with it.
  h.api.getFinanceMaintenanceHistory.mockResolvedValue({
    items: [stamped("completed", "2026-11-18T14:05:00.000Z")],
    nextCursor: null,
  });
  await act(async () => {
    await client.refetchQueries({ queryKey: ["finances", "owner-a", "maintenance-latest"] });
  });
  await screen.findByText("Maintenance complete");
  expect(screen.queryByText("Processing 12 transactions.")).toBeNull();
  expect(button("Start initial maintenance").disabled).toBe(false);
});

it("names a recovery the server reports for maintenance", async () => {
  h.api.getFinanceMaintenanceHistory.mockResolvedValue({
    items: [
      {
        ...maintenance(null),
        recovery: { reason: "The last run stopped; start a new one to recover." },
      },
    ],
    nextCursor: null,
  });
  await loaded();
  await screen.findByText("Maintenance recovery");
  expect(screen.getByText("The last run stopped; start a new one to recover.")).toBeTruthy();
});

it("prefers a response about a newer run, or with no run, over an earlier read", async () => {
  const other = "90000000-0000-4000-8000-000000000002";
  h.api.getFinanceMaintenanceHistory.mockResolvedValue({
    items: [
      {
        ...maintenance("completed"),
        run: { id: RUN, status: "completed", createdAt: "not a date", updatedAt: undefined },
      },
    ],
    nextCursor: null,
  });
  await loaded();
  await screen.findByText("Maintenance complete");
  h.api.maintainFinances.mockResolvedValueOnce(
    result(
      {
        ...maintenance("running"),
        run: { id: other, status: "running", createdAt: "2026-11-18T14:00:00.000Z" },
      },
      "work_remaining",
      "A new run started.",
    ),
  );
  press("Start initial maintenance");
  await screen.findByText("A new run started.");
  expect(screen.getByText("Processing transaction evidence")).toBeTruthy();
  cleanup();

  h.api.getFinanceMaintenanceHistory.mockResolvedValue({
    items: [maintenance("completed")],
    nextCursor: null,
  });
  await loaded();
  h.api.maintainFinances.mockResolvedValueOnce(
    result(maintenance(null), "completed", "Nothing outstanding."),
  );
  // Hold the follow-up read so the response is compared with the read taken before it.
  h.api.getFinanceMaintenanceHistory.mockReturnValue(new Promise(() => {}));
  press("Start initial maintenance");
  await waitFor(() =>
    expect(h.success).toHaveBeenCalledWith("Maintenance status updated", expect.any(Object)),
  );
  // A response with no run is newer than the read taken before it was sent.
  expect(screen.getByText("Nothing outstanding.")).toBeTruthy();
  expect(screen.getByText("Maintain transaction evidence")).toBeTruthy();
});

it("only dismisses maintenance toasts that land after the screen closed", async () => {
  for (const settle of ["resolve", "reject"] as const) {
    const running = Promise.withResolvers<unknown>();
    h.api.maintainFinances.mockReturnValueOnce(running.promise);
    await loaded();
    press("Start initial maintenance");
    await waitFor(() => expect(h.api.maintainFinances).toHaveBeenCalled());
    cleanup();
    await act(async () =>
      settle === "resolve"
        ? running.resolve(result(maintenance("running")))
        : running.reject(rejection(403)),
    );
    expect(h.dismiss).toHaveBeenCalled();
    expect(h.success).not.toHaveBeenCalled();
    expect(h.error).not.toHaveBeenCalled();
    vi.clearAllMocks();
  }
  await loaded();
  h.api.maintainFinances.mockRejectedValueOnce(rejection(503));
  h.api.getFinanceMaintenanceHistory.mockRejectedValue(rejection(500));
  press("Start initial maintenance");
  const check = await screen.findByRole("button", { name: /Check the latest run/ });
  const reading = Promise.withResolvers<unknown>();
  h.api.getFinanceMaintenanceHistory.mockReturnValueOnce(reading.promise);
  h.dismiss.mockClear();
  fireEvent.click(check);
  cleanup();
  await act(async () => reading.resolve({ items: [], nextCursor: null }));
  expect(h.dismiss).toHaveBeenCalled();
  expect(h.success).not.toHaveBeenCalledWith("Latest run checked", expect.anything());
});

// Overview

it("shows Finish Finance setup on Overview only while the server has no completion", async () => {
  h.api.getFinanceOnboarding.mockResolvedValue({ ...snapshot, existingAccess: true });
  const view = mount(<FinishFinanceSetup />);
  press(
    await screen
      .findByRole("button", { name: /Finish Finance setup/ })
      .then(() => /Finish Finance setup/),
  );
  expect(h.push).toHaveBeenCalledWith("/finance-setup");
  view.unmount();

  h.api.getFinanceOnboarding.mockResolvedValue({
    ...saved,
    completedAt: "2026-11-18T15:00:00.000Z",
  });
  mount(<FinishFinanceSetup />);
  await waitFor(() => expect(h.api.getFinanceOnboarding).toHaveBeenCalledTimes(2));
  await act(async () => {});
  expect(screen.queryByRole("button", { name: /Finish Finance setup/ })).toBeNull();
});

it("does not claim setup is unfinished while the read is pending or has failed", async () => {
  h.api.getFinanceOnboarding.mockRejectedValue(rejection(500));
  mount(<FinishFinanceSetup />);
  await waitFor(() => expect(h.api.getFinanceOnboarding).toHaveBeenCalled());
  await act(async () => {});
  expect(screen.queryByRole("button", { name: /Finish Finance setup/ })).toBeNull();
  expect(h.error).not.toHaveBeenCalled();
});

it("opens setup on its own once per session when a bank is linked and setup is unfinished", async () => {
  resetFinanceSetupAutoOpen();
  const view = mount(<FinishFinanceSetup />);
  await waitFor(() => expect(h.push).toHaveBeenCalledWith("/finance-setup"));
  view.unmount();
  mount(<FinishFinanceSetup />);
  await screen.findByRole("button", { name: /Finish Finance setup/ });
  expect(h.push).toHaveBeenCalledTimes(1);
});

it("keeps Overview open after someone leaves setup entered directly", async () => {
  resetFinanceSetupAutoOpen();
  const visit = mount();
  await screen.findByText("Guided setup");
  visit.unmount();
  mount(<FinishFinanceSetup />);
  await screen.findByRole("button", { name: /Finish Finance setup/ });
  expect(h.push).not.toHaveBeenCalled();
});

it("does not open setup on its own without a linked bank or for existing users", async () => {
  for (const value of [
    { ...snapshot, source: { ...snapshot.source, state: "missing" as const } },
    { ...snapshot, existingAccess: true },
  ]) {
    resetFinanceSetupAutoOpen();
    h.api.getFinanceOnboarding.mockResolvedValue(value);
    const view = mount(<FinishFinanceSetup />);
    await screen.findByRole("button", { name: /Finish Finance setup/ });
    expect(h.push).not.toHaveBeenCalled();
    view.unmount();
  }
});

it("keeps finished setup on budget and upkeep without the guided flow", async () => {
  await loaded();
  expect(
    screen.getByText("Setup is finished. Your budget and record upkeep live here."),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Check these" })).toBeNull();
});

it("opens the guided flow while setup is unfinished", async () => {
  mount();
  await screen.findByText("Guided setup");
  expect(screen.queryByRole("button", { name: "Prepare budget" })).toBeNull();
});
