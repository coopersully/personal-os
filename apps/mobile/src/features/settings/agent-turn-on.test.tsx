// @vitest-environment jsdom
/** Turning agents on: choosing, waiting for the app, being stuck, and the first run. */
import type {
  AgentOverview,
  AgentOverviewAgent,
  AgentSetupPending,
  HostedAgentKey,
} from "@personal-os/domain";
import { agentCadenceTrigger, agentSetupRequest, workspaceAgentKeys } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type PropsWithChildren, useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cadenceOf } from "./agent-cadence";
import { AgentTurnOnScreen, connectedSurfaces } from "./agent-turn-on";
import { AgentUpkeepScreen } from "./agent-upkeep";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  workspaces: undefined as string[] | undefined,
  signedIn: true,
  params: {} as Record<string, string>,
  router: { push: vi.fn(), back: vi.fn(), replace: vi.fn(), canGoBack: vi.fn(() => true) },
  toast: { loading: vi.fn(() => "toast"), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
  share: vi.fn(async (_content: { message: string }) => ({})),
  openURL: vi.fn(async (_url: string) => true),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "ios" },
  Share: { share: h.share },
  Linking: { openURL: h.openURL },
}));
vi.mock("expo-router", () => ({
  router: h.router,
  useFocusEffect: (effect: () => undefined | (() => void)) => useEffect(effect, [effect]),
  useLocalSearchParams: () => h.params,
  Redirect: ({ href }: { href: string }) => <a href={href}>Elsewhere</a>,
  Stack: { Screen: () => null },
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "id" }));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
}));
vi.mock("sonner-native", () => ({ toast: h.toast }));
vi.mock("../auth/context", () => {
  const session = { epoch: () => 1, api: () => h.api };
  return {
    useOptionalAuth: () => null,
    useAuth: () => ({
      state: {
        user: h.signedIn
          ? { id: "owner", ...(h.workspaces && { workspaces: h.workspaces }) }
          : null,
      },
      session,
    }),
  };
});
vi.mock("../../components/icons", () => ({ icons: {}, Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/keyboard-avoiding-page", () => ({
  KeyboardAvoidingPage: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/picture-screen", () => ({
  hasPictures: true,
  PictureScreen: ({
    picture,
    children,
  }: PropsWithChildren<{ picture: { title: string; detail?: string; art?: React.ReactNode } }>) => (
    <main>
      <h1>{picture.title}</h1>
      <p>{picture.detail}</p>
      {picture.art}
      {children}
    </main>
  ),
}));
vi.mock("../../components/editor-header", () => ({ editorActionsOptions: () => ({}) }));
vi.mock("../tasks/data", () => ({ errorMessage: (error: Error) => error.message }));
vi.mock("../tasks/ui", () => ({
  confirm: vi.fn(),
  Choice: ({
    label,
    value,
    options,
    onChange,
  }: {
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
  }) => (
    <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));

const at = (hour: number, minute = 0) => new Date(2026, 6, 14, hour, minute).toISOString();
const claude = "claude_code_routine" as const;
const pending = (key: HostedAgentKey, change: Partial<AgentSetupPending> = {}) => ({
  surface: claude,
  trigger: agentCadenceTrigger(key, "hourly", change.surface ?? claude, "UTC"),
  requestedAt: at(13),
  ...change,
});
let agents: Partial<Record<string, Partial<AgentOverviewAgent>>> = {};
let asOf = at(13, 1);
const overview = (): AgentOverview => ({
  since: at(0),
  asOf,
  runs: [],
  agents: workspaceAgentKeys.map((agent) => ({
    agent,
    state: "off",
    surface: null,
    trigger: null,
    lastRunAt: null,
    nextRunAt: null,
    pending: null,
    lastRun: null,
    steps: [],
    changes: [],
    ...agents[agent],
  })),
});
const accounts = (...platforms: string[]) => ({
  accounts: platforms.map((platform) => ({ id: platform, platform })),
  connections: platforms.map((id) => ({ id, label: "nohmi", active: true, agentAccountId: id })),
});

beforeEach(() => {
  vi.clearAllMocks();
  agents = {};
  asOf = at(13, 1);
  Object.assign(h, { workspaces: undefined, signedIn: true, params: { agents: "mail" } });
  h.router.canGoBack.mockReturnValue(true);
  h.api = {
    getAgentOverview: vi.fn(async () => overview()),
    listAgentAccounts: vi.fn(async () => accounts("claude")),
    requestAgentSetup: vi.fn(
      async (input: { agents: HostedAgentKey[]; hostSurface: typeof claude }) => {
        for (const key of input.agents)
          agents[key] = { ...agents[key], pending: pending(key, { surface: input.hostSurface }) };
        return { request: agentSetupRequest(input.agents) };
      },
    ),
    cancelAgentSetup: vi.fn(async (key: string) => {
      agents[key] = { ...agents[key], pending: null };
    }),
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const show = (page = <AgentTurnOnScreen />) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {page}
    </QueryClientProvider>,
  );
const press = async (name: string) => {
  const button = await screen.findByRole("button", { name });
  await waitFor(() => expect(button).toBeEnabled());
  await act(async () => fireEvent.click(button));
};
const heading = (name: string | RegExp) => screen.findByRole("heading", { name });
/** The page looks again by itself every few seconds. */
const look = () => act(async () => vi.advanceTimersByTimeAsync(5_000));

it("tidies Notes once a night, and says what it may see", async () => {
  h.params = { agents: "notes" };
  show();
  expect(await heading("Notes, looked after every night")).toBeVisible();
  expect(screen.queryByLabelText("How often")).toBeNull();
  expect(
    screen.getByText(
      "Turning on Notes lets Claude read and tidy your pages, except the private ones.",
    ),
  ).toBeVisible();
  await press("Set up in Claude");
  expect(h.api.requestAgentSetup).toHaveBeenCalledWith({
    agents: ["notes"],
    hostSurface: claude,
    cadence: "daily",
  });
});

it("asks Claude with the request typed in, waits, then shows the first run", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  show();
  expect(await heading("Mail, looked after every hour")).toBeVisible();
  expect(screen.getByText("It never sends one")).toBeVisible();
  await press("Set up in Claude");
  expect(h.api.requestAgentSetup).toHaveBeenCalledWith({
    agents: ["mail"],
    hostSurface: claude,
    cadence: "hourly",
  });
  const typed = `https://claude.ai/new?q=${encodeURIComponent(agentSetupRequest(["mail"]))}`;
  expect(h.openURL).toHaveBeenCalledWith(typed);
  expect(await heading("Waiting for Claude")).toBeVisible();
  expect(screen.getByText("Press send")).toBeVisible();
  await press("Open Claude");
  expect(h.openURL).toHaveBeenCalledTimes(2);

  // Tapping never counts as on. Claude having set it up does.
  agents.mail = { state: "on", surface: claude, nextRunAt: at(14, 5) };
  await look();
  expect(await heading("Mail is on")).toBeVisible();
  expect(screen.getByText("Claude is doing the first run now")).toBeVisible();
  expect(screen.getByText("Set up. The first run comes next.")).toBeVisible();
  const run = { startedAt: at(13, 2), finishedAt: null, outcome: null, summary: null };
  agents.mail = { ...agents.mail, lastRun: run };
  await look();
  expect(await screen.findByText("Running now")).toBeVisible();
  agents.mail = {
    ...agents.mail,
    lastRun: { ...run, finishedAt: at(13, 4), outcome: "changed", summary: "23 emails sorted." },
  };
  await look();
  expect(await screen.findByText("23 emails sorted.")).toBeVisible();
  expect(screen.getByText(/^Next run at 2:05/)).toBeVisible();
  await press("Turn on Tasks");
  expect(h.router.replace).toHaveBeenCalledWith("/settings/agents/turn-on?agents=tasks");
  await press("Done");
  expect(h.router.back).toHaveBeenCalledOnce();
  // Nothing is left to wait for, so it stops looking.
  const reads = h.api.getAgentOverview?.mock.calls.length;
  await look();
  expect(h.api.getAgentOverview).toHaveBeenCalledTimes(reads ?? 0);
});

it("says when the first run couldn’t finish", async () => {
  h.params = { agent: "mail" };
  agents.mail = { pending: pending("mail") };
  vi.useFakeTimers({ shouldAdvanceTime: true });
  show(<AgentUpkeepScreen />);
  expect(await heading("Waiting for Claude")).toBeVisible();
  agents.mail = {
    state: "on",
    surface: claude,
    lastRun: {
      startedAt: at(13, 2),
      finishedAt: at(13, 4),
      outcome: "failed",
      summary: "Gmail was out of date.",
    },
  };
  await look();
  expect(
    await screen.findByText("The first run didn’t finish. The next one covers it again."),
  ).toBeVisible();
  expect(screen.getByText("Gmail was out of date.")).toBeVisible();
});

it("never says on for a setup that ended without one", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  h.params = { agent: "mail" };
  agents.mail = { pending: pending("mail") };
  show(<AgentUpkeepScreen />);
  expect(await heading("Waiting for Claude")).toBeVisible();
  // Canceled on another device, or a week went by.
  agents.mail = {};
  await look();
  expect(await heading("Mail isn’t on")).toBeVisible();
  expect(screen.getByText("Not set up yet")).toBeVisible();
  await press("Start again");
  expect(h.router.replace).toHaveBeenCalledWith("/settings/agents/turn-on?agents=mail");
});

it("doesn’t say on when nohmi couldn’t be read right after asking", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  show();
  expect(await heading("Mail, looked after every hour")).toBeVisible();
  h.api.getAgentOverview?.mockRejectedValueOnce(new Error("offline"));
  await press("Set up in Claude");
  expect(await heading("One moment")).toBeVisible();
  await look();
  expect(await heading("Waiting for Claude")).toBeVisible();
});

it("says when a first run never starts, or stops without a word", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  h.params = { agent: "mail" };
  agents.mail = { pending: pending("mail") };
  show(<AgentUpkeepScreen />);
  expect(await heading("Waiting for Claude")).toBeVisible();
  agents.mail = { state: "on", surface: claude };
  asOf = at(13, 20);
  await look();
  expect(await screen.findByText("Mail hasn’t started a first run yet")).toBeVisible();
  expect(screen.getByText(/Choose Always allow for nohmi/)).toBeVisible();
  const lastRun = { startedAt: at(13, 21), finishedAt: null, outcome: null, summary: null };
  agents.mail = { ...agents.mail, lastRun };
  asOf = at(15);
  await act(async () => vi.advanceTimersByTimeAsync(30_000));
  expect(await screen.findByText("It didn’t finish")).toBeVisible();
  cleanup();
  show(<AgentUpkeepScreen />);
  expect(await screen.findByText("The last run didn’t finish")).toBeVisible();
  cleanup();
  asOf = at(13, 40);
  show(<AgentUpkeepScreen />);
  expect(await screen.findByText("Running now")).toBeVisible();
});

it("turns on the ones left checked together, and follows each", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  h.params = { agents: "coordinator,mail,tasks,mail,nobody" };
  show();
  expect(await heading("Turn on 3 at once")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: "Turn on Mail" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Turn on Mail" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Turn on Tasks" }));
  fireEvent.change(screen.getByLabelText("How often"), { target: { value: "three_daily" } });
  expect(screen.getByText(/Each one is a scheduled task in your own Claude/)).toBeVisible();
  await press("Set up in Claude");
  expect(h.api.requestAgentSetup).toHaveBeenCalledWith({
    agents: ["coordinator", "mail"],
    hostSurface: claude,
    cadence: "three_daily",
  });
  expect(await screen.findByText("Say yes to the schedules")).toBeVisible();
  agents.mail = { state: "on", surface: claude };
  await look();
  expect(await screen.findByText("Not set up yet")).toBeVisible();
  expect(screen.getByText("Set up. The first run comes next.")).toBeVisible();
  agents.coordinator = { state: "on", surface: claude };
  await look();
  expect(await heading("Coordinator and Mail are on")).toBeVisible();
});

it("gives Codex the request to paste, since it can’t open with it", async () => {
  h.api.listAgentAccounts?.mockResolvedValue(accounts("codex"));
  show();
  await waitFor(() => expect(screen.getByLabelText("Runs in")).toHaveValue("codex_desktop"));
  expect(screen.getByText(/only while your computer and the Codex app are on/)).toBeVisible();
  await press("Set up in Codex");
  expect(await heading("Paste this into Codex")).toBeVisible();
  expect(h.share).not.toHaveBeenCalled();
  expect(screen.getByText(agentSetupRequest(["mail"]))).toBeVisible();
  h.share.mockRejectedValueOnce(new Error("no"));
  await press("Share request");
  expect(h.share).toHaveBeenCalledWith({ message: agentSetupRequest(["mail"]) });
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
});

it("connects the app first when it isn’t yet", async () => {
  h.api.listAgentAccounts?.mockResolvedValue(accounts());
  show();
  await press("Connect Claude");
  expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/setup");
  expect(screen.getByText(/You do that once, and every agent uses it/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Every step it follows" }));
  expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/upkeep?agent=mail&from=setup");
});

it("says what to check after ten minutes, and cancels without turning anything on", async () => {
  h.params = { agent: "mail" };
  agents.mail = { pending: pending("mail") };
  asOf = at(13, 11);
  show(<AgentUpkeepScreen />);
  expect(await heading("Claude hasn’t set up Mail yet")).toBeVisible();
  expect(screen.getByText("Nothing is running, and nothing changed")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Is nohmi connected in Claude?" }));
  expect(h.router.push).toHaveBeenCalledWith("/settings/agents/setup");
  h.openURL.mockRejectedValueOnce(new Error("no"));
  await press("Try again");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  h.api.cancelAgentSetup?.mockRejectedValueOnce(new Error("offline"));
  await press("Cancel");
  expect(h.router.back).not.toHaveBeenCalled();
  h.router.canGoBack.mockReturnValue(false);
  await press("Cancel");
  expect(h.api.cancelAgentSetup).toHaveBeenLastCalledWith("mail");
  await waitFor(() => expect(h.router.replace).toHaveBeenCalledWith("/settings/agents"));
});

it("changes how often one runs, which keeps its old schedule until then", async () => {
  agents.mail = {
    state: "on",
    surface: claude,
    trigger: agentCadenceTrigger("mail", "daily", claude, "UTC"),
  };
  show();
  expect(await heading("Change how often Mail runs")).toBeVisible();
  expect(screen.getByLabelText("How often")).toHaveValue("daily");
  fireEvent.change(screen.getByLabelText("How often"), { target: { value: "hourly" } });
  await press("Change in Claude");
  expect(await screen.findByText("Mail keeps the old schedule until then")).toBeVisible();
});

it("stays on the choice when nohmi can’t save it", async () => {
  h.api.requestAgentSetup?.mockRejectedValueOnce(new Error("offline"));
  show();
  await press("Set up in Claude");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  expect(h.openURL).not.toHaveBeenCalled();
  expect(await heading("Mail, looked after every hour")).toBeVisible();
  await press("Not now");
  expect(h.router.back).toHaveBeenCalledOnce();
});

it("only opens for the account’s own agents, and reads again when it didn’t load", async () => {
  h.workspaces = ["finances"];
  h.params = { agents: "mail,coordinator" };
  show();
  expect(screen.getByRole("link")).toHaveAttribute("href", "/settings/agents");
  cleanup();
  h.workspaces = undefined;
  h.params = {};
  show();
  expect(screen.getByRole("link")).toBeVisible();
  cleanup();
  h.params = { agents: "coordinator" };
  h.api.getAgentOverview?.mockRejectedValueOnce(new Error("offline"));
  show();
  await press("Try again");
  expect(await heading("Today, put in order every hour")).toBeVisible();
  cleanup();
  h.signedIn = false;
  expect(show().container).toBeEmptyDOMElement();
});

it("knows an app by its account or its name, and a cadence by its runs", () => {
  const link = (label: string, active = true) => ({ label, active, agentAccountId: null });
  const found = connectedSurfaces({
    accounts: [],
    connections: [link("Claude"), link("Codex", false), link("Notes")],
  } as never);
  expect([...found]).toEqual([claude]);
  expect(cadenceOf(null)).toBe("hourly");
  const codex = (cadence: "hourly" | "three_daily" | "daily") =>
    cadenceOf(agentCadenceTrigger("mail", cadence, "codex_desktop", "UTC"));
  expect([codex("hourly"), codex("three_daily"), codex("daily")]).toEqual([
    "hourly",
    "three_daily",
    "daily",
  ]);
});
