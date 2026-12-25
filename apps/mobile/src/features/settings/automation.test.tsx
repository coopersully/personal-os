// @vitest-environment jsdom
/** The person's own automations: making one, waiting for its app, its page and changing it. */
import { ApiClientError } from "@personal-os/api-client";
import {
  adoptAutomationRequest,
  type CreateCustomAutomationInput,
  type CustomAutomation,
  customAutomationRequest,
  type UpdateCustomAutomationInput,
} from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { type PropsWithChildren, useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AutomationScreen } from "./automation";
import { EditAutomationScreen } from "./automation-edit";
import { accessIn, accessLine, automationLine, triggerOf, whenIn, whenOf } from "./automation-look";
import { NewAutomationScreen } from "./automation-new";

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
  menu: [] as { id: string; label: string; onPress: () => void }[],
  confirm: vi.fn((_title: string, _message: string, accept: () => void) => accept()),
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
let ids = 0;
vi.mock("expo-crypto", () => ({ randomUUID: () => `id-${++ids}` }));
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
vi.mock("../../components/editor-header", () => ({
  editorActionsOptions: (_label: string, actions: typeof h.menu) => {
    h.menu = actions;
    return {};
  },
}));
vi.mock("../../components/forms/use-dirty-dismiss", () => ({ useDirtyDismiss: () => vi.fn() }));
vi.mock("../../components/forms/planning-picker", () => ({
  PlanningPicker: ({
    label,
    value,
    onChange,
  }: {
    label: string;
    value: string;
    onChange: (value: string) => void;
  }) => (
    <input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
  ),
}));
vi.mock("../tasks/data", () => ({ errorMessage: (error: Error) => error.message }));
vi.mock("../tasks/ui", () => ({
  confirm: h.confirm,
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

const id = "00000000-0000-4000-8000-000000000001";
const claude = "claude_code_routine" as const;
const now = "2026-07-17T22:00:00.000Z";
const fridays = {
  type: "scheduled" as const,
  localTimes: ["17:00"],
  weekdays: [5],
  timeZone: "UTC",
};
const journal: CustomAutomation = {
  id,
  version: 3,
  name: "Friday journal",
  icon: "note",
  request: "Write a short journal entry about my week.",
  steps: [
    // The database gives the keys back in its own order.
    { text: "Read the tasks finished this week.", title: "See what you finished" },
    { text: "Add a page to Journal in Notion.", title: "Write it down" },
  ],
  stepsOutdated: false,
  needs: [],
  taskName: "nohmi: Friday journal",
  access: { tasks: "read", calendar: "off", mail: "off", finances: "off" },
  surface: claude,
  trigger: fridays,
  state: "on",
  waitingSince: null,
  connected: true,
  nextRunAt: "2026-07-24T17:00:00.000Z",
  lastRun: {
    startedAt: "2026-07-17T17:00:00.000Z",
    finishedAt: "2026-07-17T17:03:00.000Z",
    outcome: "changed",
    summary: "One page added to Notion.",
  },
};
let saved: CustomAutomation[] = [];
let asOf = now;
const waiting = {
  ...journal,
  name: "Write a short journal…",
  steps: [],
  taskName: null,
  state: "setup",
  waitingSince: now,
  nextRunAt: null,
  lastRun: null,
} as const satisfies CustomAutomation;
const reply = (automation: CustomAutomation, request: string | null = null) => ({
  automation,
  request,
  setup: null,
  steps: [],
});
beforeEach(() => {
  vi.clearAllMocks();
  saved = [journal];
  asOf = now;
  h.menu = [];
  Object.assign(h, { signedIn: true, params: { id } });
  h.router.canGoBack.mockReturnValue(true);
  h.api = {
    listCustomAutomations: vi.fn(async () => ({ asOf, automations: saved, setups: [], steps: [] })),
    listAgentAccounts: vi.fn(async () => ({
      accounts: [{ id: "claude", platform: "claude" }],
      connections: [{ id: "claude", label: "nohmi", active: true, agentAccountId: "claude" }],
    })),
    createCustomAutomation: vi.fn(async (_input: CreateCustomAutomationInput) => {
      saved = [waiting];
      return reply(waiting, customAutomationRequest(waiting.name));
    }),
    updateCustomAutomation: vi.fn(async (_id: string, _input: UpdateCustomAutomationInput) =>
      reply(journal),
    ),
    removeCustomAutomation: vi.fn(async () => {
      saved = [];
    }),
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const show = (page: React.ReactElement) =>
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
const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const heading = (name: string) => screen.findByRole("heading", { name });
const menu = (key: string) => act(async () => h.menu.find((item) => item.id === key)?.onPress());

it("makes one from an idea the person can reword, and hands it to Claude", async () => {
  show(<NewAutomationScreen />);
  expect(await heading("What should it do?")).toBeVisible();
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  await press("Make a grocery list on Sundays");
  const box = screen.getByLabelText("In your own words");
  expect((box as HTMLTextAreaElement).value).toContain("Groceries list");
  fireEvent.change(box, { target: { value: " Plan dinners and list what to buy. " } });
  await press("Next");
  expect(await heading("When, and with what?")).toBeVisible();
  expect(screen.getByLabelText("Repeats")).toHaveValue("day-0");
  expect(screen.getByLabelText("At")).toHaveValue("10:00");
  expect(screen.getByLabelText("Tasks")).toHaveValue("write");
  expect(screen.getByLabelText("Mail")).toHaveValue("off");
  choose("Tasks", "read");
  await press("Back");
  await press("Next");
  await press("Set up in Claude");
  expect(h.api.createCustomAutomation).toHaveBeenCalledWith({
    request: "Plan dinners and list what to buy.",
    icon: "cart",
    hostSurface: claude,
    trigger: { type: "scheduled", localTimes: ["10:00"], weekdays: [0], timeZone: "UTC" },
    access: { tasks: "read", calendar: "read", mail: "off", finances: "off" },
  });
  expect(h.router.replace).toHaveBeenCalledWith(`/settings/agents/automation?id=${id}`);
  expect(h.openURL).toHaveBeenCalledWith(
    `https://claude.ai/new?q=${encodeURIComponent(customAutomationRequest(waiting.name))}`,
  );
});

it("brings in one that already runs, and connects the app first when it has to", async () => {
  h.api.listAgentAccounts?.mockResolvedValue({ accounts: [], connections: [] });
  show(<NewAutomationScreen />);
  expect(await screen.findByText("Connect Claude first")).toBeVisible();
  await press("Add one I already run");
  expect(h.openURL).not.toHaveBeenCalled();
  expect(h.router.push).toHaveBeenCalledWith("/settings/agents/setup");
  fireEvent.change(screen.getByLabelText("In your own words"), { target: { value: "Do it" } });
  await press("Next");
  await press("Connect Claude");
  expect(h.router.push).toHaveBeenCalledWith("/settings/agents/setup");
  choose("Runs in", "codex_desktop");
  expect(await screen.findByRole("button", { name: "Connect Codex" })).toBeVisible();
  cleanup();
  h.api.listAgentAccounts?.mockResolvedValue({
    accounts: [{ id: "claude", platform: "claude" }],
    connections: [{ id: "claude", label: "nohmi", active: true, agentAccountId: "claude" }],
  });
  show(<NewAutomationScreen />);
  expect(await screen.findByText("Claude asks which, then lists it here")).toBeVisible();
  await press("Add one I already run");
  expect(h.openURL).toHaveBeenCalledWith(
    `https://claude.ai/new?q=${encodeURIComponent(adoptAutomationRequest)}`,
  );
});

it("stays on the page when nohmi can’t save it", async () => {
  h.api.listAgentAccounts?.mockResolvedValue({
    accounts: [],
    connections: [{ id: "codex", label: "Codex", active: true, agentAccountId: null }],
  });
  h.api.createCustomAutomation?.mockRejectedValueOnce(new Error("offline"));
  show(<NewAutomationScreen />);
  await press("Sum up my month in money");
  await press("Next");
  expect(screen.getByLabelText("On")).toHaveValue("1");
  choose("On", "15");
  expect(screen.getByText(/only while your computer and the Codex app are on/)).toBeVisible();
  await press("Set up in Codex");
  await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  expect(h.router.replace).not.toHaveBeenCalled();
  await press("Set up in Codex");
  expect(h.api.createCustomAutomation).toHaveBeenLastCalledWith(
    expect.objectContaining({ trigger: expect.objectContaining({ monthDay: 15 }) }),
  );
  // Codex can’t open with the request, so the next page has it to share.
  expect(h.openURL).not.toHaveBeenCalled();
});

it("waits for the app, then shows the first run by itself", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  saved = [waiting];
  show(<AutomationScreen />);
  expect(await heading("Waiting for Claude")).toBeVisible();
  expect(screen.getByText("Say yes to the schedule")).toBeVisible();
  expect(screen.getByText(waiting.request)).toBeVisible();
  await press("Open Claude");
  expect(h.openURL).toHaveBeenCalledOnce();
  saved = [{ ...journal, lastRun: null }];
  await act(async () => vi.advanceTimersByTimeAsync(5_000));
  expect(await heading("Every Friday at 5 PM")).toBeVisible();
  expect(screen.getByText("No runs yet")).toBeVisible();
  saved = [journal];
  await act(async () => vi.advanceTimersByTimeAsync(5_000));
  expect(await screen.findByText("One page added to Notion.")).toBeVisible();
  expect(screen.getByText(/^Next on Friday, Jul 24, 5:00\sPM$/)).toBeVisible();
  expect(screen.getByText("Reads Tasks")).toBeVisible();
  const reads = h.api.listCustomAutomations?.mock.calls.length;
  await act(async () => vi.advanceTimersByTimeAsync(60_000));
  expect(h.api.listCustomAutomations).toHaveBeenCalledTimes(reads ?? 0);
});

it("says what to check when the app never answered, and gives Codex the request", async () => {
  saved = [{ ...waiting, surface: "codex_desktop" }];
  show(<AutomationScreen />);
  expect(await heading("Paste this into Codex")).toBeVisible();
  await press("Share request");
  expect(h.share).toHaveBeenCalledWith({ message: customAutomationRequest(waiting.name) });
  cleanup();
  asOf = "2026-07-17T22:11:00.000Z";
  saved = [{ ...journal, waitingSince: now }];
  show(<AutomationScreen />);
  expect(await heading("Claude hasn’t changed it yet")).toBeVisible();
  expect(screen.getByText("It keeps its old schedule until Claude changes it.")).toBeVisible();
  await press("Is nohmi connected in Claude?");
  await press("Change");
  expect(h.router.push).toHaveBeenLastCalledWith(`/settings/agents/automation-edit?id=${id}`);
});

it("pauses, turns back on and deletes", async () => {
  show(<AutomationScreen />);
  expect(await heading("Every Friday at 5 PM")).toBeVisible();
  await menu("pause");
  expect(h.api.updateCustomAutomation).toHaveBeenCalledWith(id, {
    expectedVersion: 3,
    paused: true,
  });
  expect(h.toast.success).toHaveBeenCalledOnce();
  cleanup();
  saved = [{ ...journal, state: "paused", nextRunAt: null }];
  show(<AutomationScreen />);
  expect(await heading("Paused")).toBeVisible();
  await press("Turn back on");
  expect(h.api.updateCustomAutomation).toHaveBeenLastCalledWith(id, {
    expectedVersion: 3,
    paused: false,
  });
  h.api.removeCustomAutomation?.mockRejectedValueOnce(new Error("offline"));
  await menu("delete");
  expect(h.confirm.mock.calls[0]?.[1]).toContain("nohmi: Friday journal");
  expect(h.router.back).not.toHaveBeenCalled();
  await menu("resume");
  await menu("delete");
  await waitFor(() => expect(h.router.back).toHaveBeenCalledOnce());
});

it("says when its app is disconnected, a run broke, or the next one is late", async () => {
  const at = new Date(now);
  const line = (change: Partial<CustomAutomation>) => automationLine({ ...journal, ...change }, at);
  const lastRun = { startedAt: now, finishedAt: null, outcome: null, summary: null };
  expect(line({})).toBe("One page added to Notion.");
  expect(line({ state: "setup" })).toBe("Waiting for Claude");
  expect(line({ state: "paused" })).toBe("Paused");
  expect(line({ connected: false })).toBe("Claude isn’t connected");
  expect(line({ needs: ["mail", "finances"] })).toBe(
    "Claude needs permission for Mail and Finances",
  );
  expect(line({ waitingSince: now })).toBe("Waiting for Claude to change it");
  expect(line({ lastRun })).toBe("Running now");
  expect(line({ lastRun: { ...lastRun, startedAt: "2026-07-17T17:00:00Z" } })).toBe(
    "The last run didn’t finish",
  );
  expect(line({ nextRunAt: "2026-07-17T17:00:00Z" })).toBe("Hasn’t run on time");
  expect(line({ lastRun: null })).toBe("Every Friday at 5 PM");
  saved = [
    {
      ...journal,
      connected: false,
      lastRun: { ...lastRun, startedAt: "2026-07-10T17:00:00Z" },
      nextRunAt: "2026-07-17T17:00:00Z",
    },
  ];
  show(<AutomationScreen />);
  expect(await screen.findByText("It didn’t finish")).toBeVisible();
  // Connecting comes first, so it doesn't also blame the scheduled task.
  expect(screen.queryByText(/The next one is late/)).toBeNull();
  await press("Claude isn’t connected to nohmi");
  expect(h.router.push).toHaveBeenCalledWith("/settings/agents/setup");
  cleanup();
  saved = [{ ...journal, needs: ["finances"], nextRunAt: "2026-07-17T17:00:00Z" }];
  show(<AutomationScreen />);
  await press("Claude needs permission for Finances");
  expect(h.router.push).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(/The next one is late/)).toBeNull();
});

it("sets a lost scheduled task up again, and shows paused before anything else", async () => {
  const request = customAutomationRequest(journal.name, true);
  h.api.updateCustomAutomation?.mockResolvedValue(reply(journal, request));
  saved = [{ ...journal, stepsOutdated: true, nextRunAt: "2026-07-17T17:00:00Z" }];
  show(<AutomationScreen />);
  expect(await screen.findByText(/The next one is late/)).toBeVisible();
  expect(screen.getByText(/the next run updates these steps/)).toBeVisible();
  await press("Set up again in Claude");
  expect(h.api.updateCustomAutomation).toHaveBeenCalledWith(id, {
    expectedVersion: 3,
    setUpAgain: true,
  });
  await waitFor(() =>
    expect(h.openURL).toHaveBeenCalledWith(
      `https://claude.ai/new?q=${encodeURIComponent(request)}`,
    ),
  );
  cleanup();
  h.openURL.mockClear();
  saved = [{ ...journal, surface: "codex_desktop" }];
  show(<AutomationScreen />);
  await heading("Every Friday at 5 PM");
  await menu("again");
  expect(h.api.updateCustomAutomation).toHaveBeenCalledTimes(2);
  // Codex can't open with the request. The page shows it instead.
  expect(h.openURL).not.toHaveBeenCalled();
  cleanup();
  saved = [{ ...journal, state: "paused", waitingSince: now }];
  show(<AutomationScreen />);
  expect(await heading("Paused")).toBeVisible();
  expect(screen.queryByText(/keeps its old schedule/)).toBeNull();
  expect(screen.getByRole("button", { name: "Turn back on" })).toBeEnabled();
});

it("takes what its agent changed meanwhile, and keeps what the person changed", async () => {
  // Opened while Claude was still setting it up, before it had a name or steps.
  saved = [waiting];
  show(<EditAutomationScreen />);
  const words = await screen.findByLabelText("What it’s for");
  fireEvent.change(words, { target: { value: "Three lines about my week." } });
  choose("Runs in", "codex_desktop");
  saved = [{ ...journal, version: 4, access: { ...journal.access, mail: "read" } }];
  h.api.updateCustomAutomation?.mockRejectedValueOnce(
    new ApiClientError({ code: "conflict", message: "Changed", status: 409 }),
  );
  await press("Save");
  expect(await screen.findByText("See what you finished")).toBeVisible();
  expect(screen.getByLabelText("Name")).toHaveValue("Friday journal");
  expect(screen.getByLabelText("Mail")).toHaveValue("read");
  expect(screen.getByText(/The next run updates the steps to match/)).toBeVisible();
  expect(screen.getByText(/delete the scheduled task “nohmi: Friday journal”/)).toBeVisible();
  await press("Save");
  expect(h.api.updateCustomAutomation).toHaveBeenLastCalledWith(id, {
    expectedVersion: 4,
    request: "Three lines about my week.",
    hostSurface: "codex_desktop",
  });
});

it("changes its words and steps without asking anything of the app", async () => {
  show(<EditAutomationScreen />);
  const name = await screen.findByLabelText("Name");
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  fireEvent.change(name, { target: { value: "Weekly journal" } });
  await press("Write it down");
  await press("Move up");
  fireEvent.change(screen.getByLabelText("Step"), { target: { value: "Write" } });
  fireEvent.change(screen.getByLabelText("What to do"), { target: { value: "Three lines." } });
  await press("See what you finished");
  await press("Remove");
  await press("Add step");
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Step"), { target: { value: "File it" } });
  fireEvent.change(screen.getByLabelText("What to do"), { target: { value: "In Notion." } });
  fireEvent.change(screen.getByLabelText("What it’s for"), { target: { value: "My week." } });
  choose("Calendar", "read");
  await press("Save");
  expect(h.api.updateCustomAutomation).toHaveBeenCalledWith(id, {
    expectedVersion: 3,
    name: "Weekly journal",
    request: "My week.",
    steps: [
      { title: "Write", text: "Three lines." },
      { title: "File it", text: "In Notion." },
    ],
    access: { ...journal.access, calendar: "read" },
  });
  expect(h.router.back).toHaveBeenCalledOnce();
  expect(h.openURL).not.toHaveBeenCalled();
});

it("asks Claude to move it for new times, and keeps the draft when it changed elsewhere", async () => {
  h.router.canGoBack.mockReturnValue(false);
  const several = { ...fridays, weekdays: [1, 4] };
  saved = [{ ...journal, trigger: several }];
  show(<EditAutomationScreen />);
  expect(await screen.findByLabelText("Repeats")).toHaveValue("custom");
  expect(screen.getByRole("option", { name: "Every Monday and Thursday at 5 PM" })).toBeVisible();
  choose("Repeats", "weekdays");
  choose("At", "08:30");
  saved = [{ ...journal, trigger: several, version: 4 }];
  h.api.updateCustomAutomation?.mockRejectedValueOnce(
    new ApiClientError({ code: "conflict", message: "Changed", status: 409 }),
  );
  await press("Save");
  await waitFor(() =>
    expect(h.toast.error.mock.calls[0]?.[0]).toContain("it changed somewhere else"),
  );
  const request = customAutomationRequest(journal.name, true);
  h.api.updateCustomAutomation?.mockResolvedValueOnce(reply(journal, request));
  await press("Save");
  expect(h.api.updateCustomAutomation).toHaveBeenLastCalledWith(id, {
    expectedVersion: 4,
    trigger: {
      type: "scheduled",
      localTimes: ["08:30"],
      weekdays: [1, 2, 3, 4, 5],
      timeZone: "UTC",
    },
  });
  expect(h.router.replace).toHaveBeenCalledWith(`/settings/agents/automation?id=${id}`);
  await waitFor(() =>
    expect(h.openURL).toHaveBeenCalledWith(
      `https://claude.ai/new?q=${encodeURIComponent(request)}`,
    ),
  );
});

it("leaves for Agents when it is gone, and reads again when it didn’t load", async () => {
  for (const Page of [AutomationScreen, EditAutomationScreen]) {
    saved = [];
    show(<Page />);
    expect(await screen.findByRole("link")).toHaveAttribute("href", "/settings/agents");
    cleanup();
    saved = [journal];
    h.api.listCustomAutomations?.mockRejectedValueOnce(new Error("offline"));
    show(<Page />);
    await press("Try again");
    expect((await screen.findAllByText("See what you finished"))[0]).toBeVisible();
    cleanup();
    h.signedIn = false;
    expect(show(<Page />).container).toBeEmptyDOMElement();
    h.signedIn = true;
    cleanup();
  }
  h.signedIn = false;
  expect(show(<NewAutomationScreen />).container).toBeEmptyDOMElement();
});

it("finds one made after the list was last read, instead of leaving", async () => {
  // The first answer is from before it was made.
  h.api.listCustomAutomations?.mockResolvedValueOnce({ asOf: now, automations: [], setups: [] });
  saved = [journal];
  show(<AutomationScreen />);
  expect((await screen.findAllByText("See what you finished"))[0]).toBeVisible();
  expect(screen.queryByRole("link")).toBeNull();
});

it("fills in the next page from the person's words until they pick for themselves", async () => {
  expect(whenIn("Every Friday, write a journal entry")).toEqual({ repeat: "day-5" });
  expect(whenIn("Plan dinners on Sundays")).toEqual({ repeat: "day-0" });
  expect(whenIn("Every weekday, check my inbox")).toEqual({ repeat: "weekdays" });
  expect(whenIn("Each month, sum up spending")).toEqual({ repeat: "month" });
  expect(whenIn("Every hour, look for news")).toEqual({ repeat: "hour" });
  for (const unclear of ["Every Monday and every Friday", "What I did since Friday"])
    expect(whenIn(unclear)).toEqual({});
  expect(accessIn("Compare my inbox with my calendar and to-dos")).toEqual({
    calendar: "read",
    mail: "read",
    tasks: "read",
  });
  expect(accessIn("Look up the weather")).toEqual({});
  show(<NewAutomationScreen />);
  const words = () => screen.getByLabelText("In your own words");
  await heading("What should it do?");
  fireEvent.change(words(), { target: { value: "Every Friday, sum up my tasks" } });
  await press("Next");
  expect(screen.getByLabelText("Repeats")).toHaveValue("day-5");
  expect(screen.getByLabelText("Tasks")).toHaveValue("read");
  choose("Repeats", "day-1");
  choose("Tasks", "off");
  await press("Back");
  await press("Next");
  expect(screen.getByLabelText("Repeats")).toHaveValue("day-1");
  expect(screen.getByLabelText("Tasks")).toHaveValue("off");
});

it("turns every choice into a schedule and back", () => {
  for (const repeat of ["day", "weekdays", "day-0", "day-5", "month"]) {
    const when = { repeat, time: "08:30", monthDay: repeat === "month" ? 15 : 1 };
    expect(whenOf(triggerOf(when, "UTC"))).toEqual(when);
  }
  const hourly = triggerOf({ repeat: "hour", time: "09:00", monthDay: 1 }, "UTC");
  expect(hourly.localTimes).toHaveLength(24);
  expect(whenOf(hourly).repeat).toBe("hour");
  expect(whenOf({ ...fridays, localTimes: ["08:00", "20:00"] }).repeat).toBe("custom");
  expect(accessLine({ tasks: "write", calendar: "read", mail: "read", finances: "off" })).toBe(
    "Reads Calendar and Mail, changes Tasks",
  );
  expect(accessLine({ tasks: "off", calendar: "off", mail: "off", finances: "off" })).toBe(
    "Nothing in nohmi",
  );
});
