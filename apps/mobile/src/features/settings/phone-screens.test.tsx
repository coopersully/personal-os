// @vitest-environment jsdom
/** The iPhone's Settings home, Agents, one agent's steps, Activity and Texting pages. */
import { ApiClientError } from "@personal-os/api-client";
import type { AgentOverview, AgentOverviewAgent, ConnectedApp } from "@personal-os/domain";
import { workspaceAgentKeys } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type PropsWithChildren, type ReactElement, type ReactNode, useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RowTiles } from "../../components/forms/row-look";
import { WorkspaceIconsScreen } from "../appearance/workspace-icons";
import { failedRuns, PhoneActivityScreen } from "./activity-phone";
import { cadenceLine } from "./agent-cadence";
import { AgentUpkeepScreen, rebaseSteps } from "./agent-upkeep";
import { AgentsDeskScreen, AgentsOverviewScreen, deskWires } from "./agents-overview";
import { phoneWires } from "./agents-wires";
import { GuideScreen } from "./guide";
import {
  accountRows,
  accountsLine,
  bankCount,
  interruptionsLine,
  PhoneSettingsHome,
} from "./phone-home";
import { PhoneAccountScreen, PhoneBriefingScreen, PhoneLookScreen } from "./phone-pages";
import { messagesUrl, PhoneTextingScreen } from "./texting-chat";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
type Action = { id: string; label: string; onPress: () => void };
const h = vi.hoisted(() => ({
  api: {} as Record<string, ReturnType<typeof vi.fn>>,
  workspaces: undefined as string[] | undefined,
  workspaceApp: null as string | null,
  signedIn: true,
  params: {} as Record<string, string>,
  menu: [] as { id: string; label: string; onPress: () => void }[],
  title: "",
  dirty: false,
  focus: undefined as undefined | (() => void),
  router: { push: vi.fn(), back: vi.fn(), replace: vi.fn(), canGoBack: vi.fn(() => true) },
  toast: {
    loading: vi.fn(() => "toast"),
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
  },
  share: vi.fn(async (_content: { message: string }) => ({})),
  openURL: vi.fn(async (_url: string) => true),
  openSettings: vi.fn(async () => {}),
  confirm: vi.fn(),
  appState: undefined as undefined | ((state: string) => void),
  push: null as null | {
    enabled: boolean;
    mailEnabled: boolean;
    pending?: boolean;
    change?: (on: boolean, channel?: string) => void;
  },
  due: null as null | { enabled: boolean; pending: boolean; setEnabled: (on: boolean) => void },
  open: vi.fn(),
}));
vi.mock("../../navigation/workspace-app", () => ({
  get workspaceApp() {
    return h.workspaceApp;
  },
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Platform: { OS: "ios" },
  Share: { share: h.share },
  Linking: { openURL: h.openURL, openSettings: h.openSettings },
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      h.appState = listener;
      return { remove: () => {} };
    },
  },
}));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => null }));
vi.mock("expo-router", () => ({
  router: h.router,
  useFocusEffect: (effect: () => void) => {
    h.focus = effect;
    useEffect(effect, [effect]);
  },
  useLocalSearchParams: () => h.params,
  Redirect: ({ href }: { href: string }) => <a href={href}>Elsewhere</a>,
  Stack: {
    Screen: ({ options }: { options: { title?: string } }) => {
      if (options.title) h.title = options.title;
      return null;
    },
  },
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "00000000-0000-4000-8000-0000000000aa" }));
vi.mock("expo-constants", () => ({
  default: { nativeAppVersion: "2.4.1", nativeBuildVersion: "81" },
}));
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
          ? {
              id: "owner",
              displayName: "Sam Rivera",
              email: "sam@example.test",
              ...(h.workspaces && { workspaces: h.workspaces }),
            }
          : null,
      },
      session,
    }),
  };
});
vi.mock("../../components/icons", () => ({
  icons: {},
  Icon: ({ name }: { name: string }) => <i data-icon={name} />,
}));
vi.mock("../../components/header-backdrop", () => ({
  HeaderBackdrop: () => <i data-testid="header-blur" />,
}));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/keyboard-avoiding-page", () => ({
  KeyboardAvoidingPage: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("../../components/placeholder", () => ({
  Placeholder: ({ label }: { label: string }) => <p role="status">{label}</p>,
}));
vi.mock("../../components/workspace-chrome", () => ({
  WorkspaceChrome: ({ children }: PropsWithChildren) => <>{children}</>,
}));
vi.mock("../../components/header-page", () => ({
  useWorkspaceHeader: ({ menu }: { menu: Action[] }) => {
    h.menu = menu;
  },
}));
vi.mock("../../components/editor-header", () => ({
  editorActionsOptions: (_label: string, actions: Action[]) => {
    h.menu = actions;
    return {};
  },
}));
vi.mock("../../components/picture-screen", () => ({
  hasPictures: true,
  PictureScreen: ({
    picture,
    children,
  }: PropsWithChildren<{
    picture: { title: string; detail?: string; art?: ReactNode; artLabel?: string };
  }>) => (
    <main>
      <h1>{picture.title}</h1>
      <p>{picture.detail}</p>
      <div role="img" aria-label={picture.artLabel ?? "Empty"}>
        {picture.art}
      </div>
      {children}
    </main>
  ),
}));
vi.mock("../../components/forms/use-dirty-dismiss", () => ({
  useDirtyDismiss: (dirty: boolean) => {
    h.dirty = dirty;
  },
}));
vi.mock("../../components/forms/details-body", () => ({
  DetailsBody: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../appearance/app-icon-picker", () => ({ AppIconPicker: () => <p>App icons</p> }));
vi.mock("../briefing/morning-settings", () => ({
  MorningBriefingSettings: () => <p>When your morning starts</p>,
}));
vi.mock("../briefing/live-data", () => ({ openGlancePath: h.open }));
vi.mock("../briefing/handled", () => ({
  handledRows: (events: { status: string }[], items: { status: string }[]) => ({
    added: events.filter(({ status }) => status === "added"),
    closed: items.filter(({ status }) => status === "closed"),
  }),
}));
vi.mock("../mail/recap-sheet", () => ({
  RecapSheet: ({ close, open }: { close: () => void; open: (id: string) => void }) => (
    <div role="dialog">
      <button type="button" onClick={close}>
        Close recap
      </button>
      <button type="button" onClick={() => open("thread 1")}>
        Open email
      </button>
    </div>
  ),
}));
vi.mock("../notifications/finance-push-provider", () => ({ useFinancePush: () => h.push }));
vi.mock("../rituals/device", () => ({ ritualDeviceId: async () => "device" }));
vi.mock("../tasks/data", () => ({ errorMessage: (error: Error) => error.message }));
vi.mock("../tasks/ui", () => ({ confirm: h.confirm, Choice: () => null }));
vi.mock("./settings-screen", () => ({
  settingsScreens: new Proxy({}, { get: () => () => null }),
}));
vi.mock("./texting", () => ({ TextingSettingsScreen: () => <p>Connect a phone</p> }));

// Late morning, so "Today" and today's times read the same whenever the tests run.
const now = new Date(2026, 6, 14, 13, 10);
const at = (hour: number, minute = 0) => new Date(2026, 6, 14, hour, minute).toISOString();
const agent = (
  key: AgentOverviewAgent["agent"],
  change: Partial<AgentOverviewAgent> = {},
): AgentOverviewAgent => ({
  agent: key,
  state: "on",
  surface: "claude_code_routine",
  trigger: null,
  lastRunAt: at(13),
  nextRunAt: at(14),
  pending: null,
  lastRun: null,
  steps: [{ id: "inbox", title: "Sort the inbox", owner: "nohmi", enabled: true }],
  changes: [],
  ...change,
});
const overview = (change: Partial<AgentOverview> = {}): AgentOverview => ({
  since: at(0),
  asOf: now.toISOString(),
  agents: workspaceAgentKeys.map((key) => agent(key)),
  runs: [
    { id: "r1", agent: "mail", at: at(2), changes: 4, failed: false },
    { id: "r2", agent: "finances", at: at(3), changes: 0, failed: true },
    { id: "r3", agent: "finances", at: at(4), changes: 9, failed: false },
  ],
  ...change,
});
const claude: ConnectedApp = {
  id: "claude",
  kind: "app",
  name: "Claude",
  returnsTo: "claude.ai",
  account: null,
  access: { mail: "change", tasks: "change", calendar: "read", finances: "change" },
  actsAlone: [],
  allOrNothing: false,
  live: true,
  connectedAt: at(1),
  lastUsedAt: at(13),
  expiresAt: null,
  agents: ["mail", "tasks"],
};
const allOff = () =>
  overview({
    agents: workspaceAgentKeys.map((key) =>
      agent(key, { state: "off", surface: null, lastRunAt: null, nextRunAt: null }),
    ),
    runs: [],
  });
const financeSteps = {
  version: 3,
  overlay: { defaults: [], added: [] as object[] },
  steps: [
    { id: "chat", kind: "default", title: "Answer you", locked: false, enabled: true },
    { id: "budget", kind: "default", title: "Check the budget", locked: true, enabled: true },
    {
      id: "inbox",
      kind: "default",
      title: "Sort charges",
      locked: false,
      enabled: true,
      reworded: true,
    },
    { id: "report", kind: "default", title: "Send a report", locked: false, enabled: false },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"], now });
  Object.assign(h, {
    workspaces: undefined,
    workspaceApp: null,
    signedIn: true,
    params: {},
    menu: [],
    title: "",
    push: { enabled: true, mailEnabled: false },
  });
  h.router.canGoBack.mockReturnValue(true);
  h.api = {
    getAgentOverview: vi.fn(async () => overview()),
    listCustomAutomations: vi.fn(async () => ({
      asOf: at(8),
      automations: [],
      setups: [],
      steps: [],
    })),
    getTodayGlance: vi.fn(async () => ({ needsYou: [{}, {}] })),
    getTodaySetup: vi.fn(async () => ({
      morningBriefing: { enabled: true, minute: 450 },
      decisionAlerts: { enabled: false },
      agents: { mail: true, tasks: true, calendar: false, finances: true, coordinator: false },
    })),
    getKnowledgeOverview: vi.fn(async () => ({ total: 1240 })),
    listConnectors: vi.fn(async () => [{ mailEnabled: true, calendarEnabled: true }]),
    listFinanceAccounts: vi.fn(async () => ({
      accounts: [{ institution: "Harbor Bank", providerConnectionId: "p1", status: "active" }],
    })),
    turnOffAgent: vi.fn(async () => {}),
    getFinanceAgentSteps: vi.fn(async () => financeSteps),
    updateFinanceAgentSteps: vi.fn(async () => ({})),
    listConnectedApps: vi.fn(async () => [claude]),
    listAgentAccounts: vi.fn(async () => ({
      accounts: [{ id: "a1", platform: "claude" }],
      connections: [
        {
          id: "c1",
          active: true,
          agentAccountId: "a1",
          scopes: ["finances:read", "finances:write", "mail:read", "mail:write", "tasks:read"],
        },
      ],
    })),
    getAgentConnectionGuide: vi.fn(async () => ({
      mcpUrl: "https://nohmi.example.test/mcp",
      skill: { setupPrompt: "Set up nohmi" },
    })),
    listActivityPage: vi.fn(async () => ({ events: [] })),
    getActivityVolume: vi.fn(async () => ({ groups: [] })),
    listTasksAgentItems: vi.fn(async () => ({ items: [] })),
    listCalendarAgentEvents: vi.fn(async () => ({ events: [] })),
    getMailRecap: vi.fn(async () => ({
      counts: { filed: 0, archived: 0, snoozed: 0, drafted: 0 },
    })),
    undoTasksAgentItem: vi.fn(async () => ({})),
    undoCalendarAgentEvent: vi.fn(async () => ({})),
    getNotificationStatus: vi.fn(async () => ({ preferences: [] })),
    getTextingConnection: vi.fn(async () => ({ state: "none" })),
    getTextConversation: vi.fn(async () => ({ messages: [] })),
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const show = (page: ReactElement) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RowTiles.Provider value>{page}</RowTiles.Provider>
    </QueryClientProvider>,
  );
vi.mock("../notifications/provider", () => ({ useDueAlerts: () => h.due }));
const row = (name: string | RegExp) => screen.findByRole("button", { name });
const choose = (label: string) =>
  act(() => h.menu.find((action) => action.label === label)?.onPress());

describe("Settings home", () => {
  it("shows how each thing is set now, and opens it", async () => {
    show(<PhoneSettingsHome />);
    expect(screen.getByTestId("header-blur")).toBeVisible();
    const briefing = await row("Morning briefing");
    await within(briefing).findByText("7:30 AM");
    expect(within(await row("Agents")).getByText("3 on")).toBeVisible();
    await within(await row("Memory")).findByText("1,240");
    await within(await row("Connections")).findByText("1 mail, 1 calendar, 1 bank");
    // Nothing on the page searches: that is the header's job everywhere else.
    expect(screen.queryByRole("textbox")).toBeNull();
    for (const [name, path] of [
      ["Sam Rivera", "/settings/account"],
      ["Morning briefing", "/settings/briefing"],
      ["Work", "/settings/calendar/your-day"],
      ["Quiet", "/settings/notifications/global"],
      ["Notifications", "/settings/notifications"],
      ["Look", "/settings/look"],
      ["Agents", "/settings/agents"],
      ["Memory", "/memory"],
      ["Connections", "/settings/connections"],
      ["Mail", "/settings/mail"],
      ["Finances", "/settings/finances"],
    ] as const) {
      fireEvent.click(await row(name));
      expect(h.router.push).toHaveBeenLastCalledWith(path);
    }
  });

  it("switches each kind of alert with one tap, and has no tile for a workspace without settings", async () => {
    const change = vi.fn();
    const setEnabled = vi.fn();
    h.push = { enabled: true, mailEnabled: false, pending: false, change };
    h.due = { enabled: true, pending: false, setEnabled };
    show(<PhoneSettingsHome />);
    const mail = await screen.findByRole("switch", { name: "Mail alerts" });
    expect(mail).not.toBeChecked();
    fireEvent.click(mail);
    expect(change).toHaveBeenLastCalledWith(true, "mail");
    fireEvent.click(screen.getByRole("switch", { name: "Finances alerts" }));
    expect(change).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByRole("switch", { name: "Tasks alerts" }));
    expect(setEnabled).toHaveBeenCalledWith(false);
    expect(screen.queryByRole("button", { name: "Notes" })).toBeNull();
    h.due = null;
  });

  it.each([
    [0, [], "Add one", "Add one"],
    [2, [], "2 computers", "2 accounts"],
    [1, [{}], "1 question", "1 question"],
  ])(
    "counts linked computers and storage, or says one needs a look (%#)",
    async (count, asks, devices, storage) => {
      const linked = (length: number) =>
        Array.from({ length }, () => ({ actions: [], status: "active" }));
      Object.assign(h.api, {
        listComputers: vi.fn(async () => ({ computers: linked(count), question: asks[0] ?? null })),
        getCloudStorage: vi.fn(async () => ({
          accounts: linked(count),
          questions: asks,
          changes: [],
        })),
      });
      show(<PhoneSettingsHome />);
      await within(await row("Devices")).findByText(devices);
      await within(await row("Cloud storage")).findByText(storage);
    },
  );

  it("closes to where the person was, or to Today from a cold link", async () => {
    show(<PhoneSettingsHome />);
    fireEvent.click(await row("Close"));
    expect(h.router.back).toHaveBeenCalledOnce();
    h.router.canGoBack.mockReturnValue(false);
    fireEvent.click(await row("Close"));
    expect(h.router.replace).toHaveBeenCalledWith("/");
  });

  it("leaves the day and the other workspaces to nohmi in an app of its own", async () => {
    h.workspaceApp = "notes";
    show(<PhoneSettingsHome />);
    expect(await row("Agents")).toBeVisible();
    for (const name of ["Morning briefing", "Notifications", "Look", "Mail", "Finances"])
      expect(screen.queryByRole("button", { name })).toBeNull();
  });

  it("offers an account with one workspace only what it may open", async () => {
    h.workspaces = ["finances"];
    show(<PhoneSettingsHome />);
    expect(await row("Finances")).toBeVisible();
    expect(await row("Agents")).toBeVisible();
    for (const name of ["Memory", "Morning briefing", "Look", "Mail"])
      expect(screen.queryByRole("button", { name })).toBeNull();
    expect(h.api.getKnowledgeOverview).not.toHaveBeenCalled();
    expect(h.api.getTodaySetup).not.toHaveBeenCalled();
  });

  it("says what is off, and shows the mail accounts while the bank can’t be read", async () => {
    h.push = null;
    h.api.getTodaySetup?.mockResolvedValue({
      morningBriefing: { enabled: false, minute: 450 },
      decisionAlerts: { enabled: false },
      agents: { mail: false, tasks: false, calendar: false, finances: false, coordinator: false },
    });
    h.api.listFinanceAccounts?.mockRejectedValue(new Error("offline"));
    show(<PhoneSettingsHome />);
    await within(await row("Morning briefing")).findByText("Off");
    expect(within(await row("Agents")).getByText("Off")).toBeVisible();
    await within(await row("Connections")).findByText("1 mail, 1 calendar");
    // This phone hasn’t said yet what may alert, so nothing guesses.
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("says what may interrupt, what is connected and when, in a few words", () => {
    const alerts = { decisions: false, finance: false, mail: false };
    expect(interruptionsLine(alerts)).toBe("Off");
    expect(interruptionsLine({ ...alerts, decisions: true })).toBe("Decisions");
    expect(interruptionsLine({ ...alerts, mail: true })).toBe("Mail only");
    expect(interruptionsLine({ ...alerts, mail: true, finance: true })).toBe("Needs me");
    expect(accountsLine([], 0)).toBe("Nothing connected yet");
    expect(accountsLine([], 4)).toBe("4 banks");
    const account = { institution: "Harbor Bank", providerConnectionId: null, status: "active" };
    // Two accounts at one bank are one bank, and money typed in by hand is none.
    expect(bankCount([account, account, { ...account, status: "manual" }] as never)).toBe(1);
  });

  it("draws nothing once the person has signed out", () => {
    h.signedIn = false;
    for (const Page of [
      PhoneSettingsHome,
      AgentsOverviewScreen,
      PhoneActivityScreen,
      PhoneTextingScreen,
    ]) {
      const view = show(<Page />);
      expect(view.container).toBeEmptyDOMElement();
    }
  });
});

describe("The pages behind Settings", () => {
  it("keeps every setting without a home row under Account", () => {
    show(<PhoneAccountScreen />);
    expect(h.title).toBe("Account");
    expect(screen.getByText("sam@example.test")).toBeVisible();
    expect(screen.getByText(/Build/)).toHaveTextContent("nohmi 2.4.1 · Build 81");
    for (const { label } of accountRows)
      expect(screen.getByRole("button", { name: label })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Security & Access" }));
    expect(h.router.push).toHaveBeenCalledWith("/settings/security");
  });

  it("puts check-ins and interruptions beside the morning briefing", () => {
    show(<PhoneBriefingScreen />);
    expect(screen.getByText("When your morning starts")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Rituals" }));
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    expect(h.router.push.mock.calls).toEqual([["/settings/rituals"], ["/settings/notifications"]]);
  });

  it("points to the iPhone for light and dark, with one toast when that fails", async () => {
    show(<PhoneLookScreen />);
    expect(screen.getByText("App icons")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Widgets & Siri" }));
    expect(h.router.push).toHaveBeenCalledWith("/settings/widgets");
    h.openSettings.mockRejectedValueOnce(new Error("no"));
    fireEvent.click(screen.getByRole("button", { name: "iPhone settings for nohmi" }));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
    expect(screen.queryByText("Couldn’t open iPhone settings")).toBeNull();
  });

  it("sets up a workspace icon from its own page, with one toast when that fails", async () => {
    show(<PhoneLookScreen />);
    fireEvent.click(await row("Workspace icons"));
    expect(h.router.push).toHaveBeenCalledWith("/settings/workspace-icons");
    cleanup();
    show(<WorkspaceIconsScreen />);
    expect(h.title).toBe("Workspace icons");
    for (const [style, ending] of [
      ["Solid", ""],
      ["Sun", "-sun"],
    ] as const) {
      fireEvent.click(screen.getByRole("radio", { name: style }));
      expect(screen.getByRole("radio", { name: style })).toHaveAttribute("aria-checked", "true");
      for (const name of ["Today", "Mail", "Tasks", "Calendar", "Finances", "Notes"]) {
        fireEvent.click(await row(name));
        expect(h.openURL).toHaveBeenLastCalledWith(
          `https://nohmi.xyz/open/${name.toLowerCase()}${ending}/?add`,
        );
      }
    }
    for (const step of [
      "Tap Share",
      "Tap Add to Home Screen",
      "Leave Open as Web App on, then tap Add",
    ])
      expect(screen.getByText(step)).toBeVisible();
    h.openURL.mockRejectedValueOnce(new Error("no"));
    fireEvent.click(await row("Mail"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
  });
});

describe("Agents", () => {
  it("draws the apps, what they reach and the day, then lists it all", async () => {
    show(<AgentsOverviewScreen />);
    const coordinator = await row("Coordinator");
    expect(within(coordinator).getByText("Nothing needed changing")).toBeVisible();
    // Trouble comes before the count of apps.
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "One app is working for you",
    );
    await screen.findByText("Nothing changed yet today. 2 questions for you.");
    expect(
      screen.getByRole("img", {
        name: "Claude can change Mail, Tasks, and Finances and can read Calendar. Mail: 1 run. Finances: 2 runs, 1 failed",
      }),
    ).toBeVisible();
    fireEvent.click(await row("Mail"));
    expect(h.router.push).toHaveBeenCalledWith("/settings/agents/upkeep?agent=mail");
    for (const [label, path] of [
      ["Activity", "/settings/activity"],
      ["Connect an app", "/settings/agents/setup"],
    ] as const) {
      choose(label);
      expect(h.router.push).toHaveBeenLastCalledWith(path);
    }
    for (const [name, path] of [
      ["Claude", "/settings/agents/app?id=claude"],
      ["Connect another", "/settings/agents/setup"],
      ["Who can see what", "/settings/agents/access"],
      ["When they ask you", "/settings/agents/policy"],
      ["Waiting for your yes", "/settings/agents/reviews"],
      ["Make your own", "/settings/agents/automation-new"],
    ] as const) {
      fireEvent.click(await row(name));
      expect(h.router.push).toHaveBeenLastCalledWith(path);
    }
  });

  it("puts a signed-out app first, then trouble with an agent", async () => {
    h.api.getAgentOverview?.mockResolvedValue(
      overview({ runs: [{ id: "r", agent: "tasks", at: at(9), changes: 0, failed: true }] }),
    );
    const view = show(<AgentsOverviewScreen />);
    expect(await screen.findByText("Tasks didn’t finish its last run")).toBeVisible();
    view.unmount();
    h.api.listConnectedApps?.mockResolvedValue([{ ...claude, live: false }]);
    show(<AgentsOverviewScreen />);
    expect(await screen.findByText("Claude is signed out")).toBeVisible();
    expect(screen.getByText(/Its agents wait until you sign it in again/)).toBeVisible();
  });

  it("starts with connecting an app when there is none", async () => {
    h.api.listConnectedApps?.mockResolvedValue([]);
    h.api.getAgentOverview?.mockResolvedValue(allOff());
    show(<AgentsOverviewScreen />);
    expect(await screen.findByText("Connect the AI you already use")).toBeVisible();
    // Nothing can run them yet.
    expect(screen.queryByRole("button", { name: /^Turn on all/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Who can see what" })).toBeNull();
    fireEvent.click(await row("Connect an app"));
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/setup");
  });

  it("keeps keys apart, and counts what nobody uses", async () => {
    h.api.listConnectedApps?.mockResolvedValue([
      claude,
      {
        ...claude,
        id: "key",
        kind: "key",
        name: "Backup script",
        returnsTo: null,
        lastUsedAt: null,
        connectedAt: new Date(2026, 4, 1).toISOString(),
        expiresAt: new Date(2026, 6, 24, 13, 10).toISOString(),
        agents: [],
      },
    ]);
    show(<AgentsOverviewScreen />);
    const key = await row("Backup script");
    expect(within(key).getByText("Private key. Expires in 10 days.")).toBeVisible();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "One app is working for you",
    );
    expect(within(await row("Who can see what")).getByText("1 to check")).toBeVisible();
  });

  it("turns on one, or all but Finances at once, when they are off", async () => {
    h.api.getAgentOverview?.mockResolvedValue(allOff());
    show(<AgentsOverviewScreen />);
    fireEvent.click(await row("Turn on Tasks"));
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/turn-on?agents=tasks");
    fireEvent.click(await row("Turn on all 5"));
    expect(h.router.push).toHaveBeenLastCalledWith(
      "/settings/agents/turn-on?agents=coordinator,mail,tasks,calendar,notes",
    );
    // Money needs its own rules first, so Finances opens its page.
    expect(within(await row("Finances")).getByText("Turn on")).toBeVisible();
  });

  it("says which agent is waiting, what a run did, and what went wrong", async () => {
    const run = { startedAt: at(12), finishedAt: at(12, 3) };
    h.api.getAgentOverview?.mockResolvedValue(
      overview({
        agents: [
          agent("mail", {
            state: "off",
            pending: {
              surface: "claude_code_routine",
              requestedAt: at(13),
              trigger: { type: "scheduled", localTimes: ["07:05"], timeZone: "UTC" },
            },
          }),
          agent("tasks", { lastRun: { ...run, outcome: "changed", summary: "Closed Pay rent." } }),
          agent("calendar", { lastRun: { ...run, outcome: "failed", summary: "Mail was old." } }),
        ],
        runs: [],
      }),
    );
    show(<AgentsOverviewScreen />);
    expect(within(await row("Mail")).getByText("Waiting for Claude")).toBeVisible();
    expect(within(await row("Tasks")).getByText("Closed Pay rent.")).toBeVisible();
    expect(within(await row("Calendar")).getByText("The last run didn’t finish")).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Turn on/ })).toBeNull();
  });

  it("leaves out what it doesn’t know: its last run, one the server doesn’t list", async () => {
    h.api.getAgentOverview?.mockResolvedValue(
      overview({
        agents: [agent("coordinator"), agent("tasks", { lastRunAt: null })],
        runs: [],
      }),
    );
    show(<AgentsOverviewScreen />);
    expect(within(await row("Tasks")).getByText("No runs yet")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Mail" })).toBeNull();
  });

  it("says when the history didn’t load and reads it again", async () => {
    h.api.getAgentOverview?.mockRejectedValueOnce(new Error("offline"));
    show(<AgentsOverviewScreen />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading agents");
    fireEvent.click(await row("Try again"));
    expect(await row("Coordinator")).toBeVisible();
  });

  it("shows an account with one workspace that agent alone", async () => {
    h.workspaces = ["finances"];
    show(<AgentsOverviewScreen />);
    expect(await row("Finances")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Mail" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Coordinator" })).toBeNull();
    expect(h.menu.map(({ id }) => id)).not.toContain("activity");
  });
});

describe("How nohmi works", () => {
  it("lists the pages and opens one, without the notes meant for agents", async () => {
    show(<GuideScreen />);
    fireEvent.click(await row("Finances"));
    expect(h.router.push).toHaveBeenCalledWith("/settings/guide?topic=finances");
    cleanup();
    h.params = { topic: "finances" };
    show(<GuideScreen />);
    expect(screen.getByText("Where the numbers come from")).toBeVisible();
    expect(screen.queryByText(/get_finance_glance|For agents/)).toBeNull();
  });

  it("shows a limited account its own workspace", () => {
    h.workspaces = ["finances"];
    show(<GuideScreen />);
    expect(screen.getAllByRole("button").map((page) => page.getAttribute("aria-label"))).toEqual([
      "What nohmi is",
      "Finances",
      "What apps can do",
    ]);
  });
});

describe("Agents in the browser", () => {
  it("shows the same page beside the sidebar", async () => {
    show(<AgentsDeskScreen />);
    expect(
      await screen.findByRole("heading", { name: "One app is working for you" }),
    ).toBeVisible();
    fireEvent.click(await row("Activity"));
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/activity");
    fireEvent.click(await row("Connect an app"));
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/setup");
    expect(await row("Coordinator")).toBeVisible();
  });

  it("offers to sign a lost app in again", async () => {
    h.api.listConnectedApps?.mockResolvedValue([{ ...claude, live: false }]);
    show(<AgentsDeskScreen />);
    fireEvent.click(await row("Sign in again"));
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/setup?app=claude");
  });

  it("draws nothing once the person has signed out", () => {
    h.signedIn = false;
    show(<AgentsDeskScreen />);
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("gives the drawing the window’s extra width", () => {
    expect(deskWires(500).node).toEqual(phoneWires.node);
    expect(deskWires(500).lines).toEqual({ left: 112, right: 482 });
    expect(deskWires(1_000).lines).toEqual({ left: 340, right: 994 });
    expect(deskWires(2_000).lines.left).toBe(420);
  });
});

describe("One agent’s steps", () => {
  it("says how often it runs", () => {
    const every = (everyMinutes: number) =>
      cadenceLine({ type: "recurring", recurrence: { everyMinutes } } as never);
    const on = (weekdays: number[], ...localTimes: string[]) =>
      cadenceLine({ type: "scheduled", localTimes, weekdays } as never);
    const daily = (...localTimes: string[]) =>
      cadenceLine({ type: "scheduled", localTimes } as never);
    expect(cadenceLine(null)).toBe("On its own schedule");
    expect(cadenceLine({ type: "event" } as never)).toBe("When something happens");
    expect([every(60), every(1440), every(90), every(120)]).toEqual([
      "Every hour",
      "Every day",
      "Every 90 minutes",
      "Every 2 hours",
    ]);
    expect(daily("09:00", "17:30")).toBe("Every day at 9 AM and 5:30 PM");
    expect(daily(...Array.from({ length: 24 }, (_, hour) => `${hour}:00`))).toBe("Every hour");
    expect(on([5], "17:00")).toBe("Every Friday at 5 PM");
    expect(on([4, 1], "09:00")).toBe("Every Monday and Thursday at 9 AM");
    expect(on([1, 2, 3, 4, 5], "09:00")).toBe("Every weekday at 9 AM");
    expect(on([0, 1, 2, 3, 4, 5, 6], "09:00")).toBe("Every day at 9 AM");
    expect(on([1], ...Array.from({ length: 24 }, (_, hour) => `${hour}:00`))).toBe(
      "Every hour, every Monday",
    );
  });

  it("returns to Agents for an agent that doesn’t exist", () => {
    h.params = { agent: "chores" };
    show(<AgentUpkeepScreen />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "/settings/agents");
  });

  it("opens only the agents of the account’s own workspaces, and none signed out", async () => {
    h.workspaces = ["finances"];
    for (const other of ["mail", "coordinator"]) {
      h.params = { agent: other };
      show(<AgentUpkeepScreen />);
      expect(screen.getByRole("link")).toHaveAttribute("href", "/settings/agents");
      cleanup();
    }
    h.params = { agent: "finances" };
    show(<AgentUpkeepScreen />);
    expect(await row("Check the budget")).toBeVisible();
    expect(h.menu.map(({ id }) => id)).toEqual(["page"]);
    choose("Schedule");
    expect(h.router.push).toHaveBeenCalledOnce();
    cleanup();
    h.signedIn = false;
    expect(show(<AgentUpkeepScreen />).container).toBeEmptyDOMElement();
  });

  it("gives every step an icon, also one added after this version", async () => {
    h.params = { agent: "mail" };
    const step = (id: string) => ({ id, title: id, owner: "nohmi" as const, enabled: true });
    h.api.getAgentOverview?.mockResolvedValue(
      overview({
        agents: [
          agent("mail", { steps: [step("unknown")] }),
          agent("tasks", { steps: [step("newest")] }),
        ],
      }),
    );
    const icon = async (title: string) => {
      const found = (await screen.findByText(title)).closest("div")?.parentElement;
      return found?.parentElement?.querySelector("[data-icon]")?.getAttribute("data-icon");
    };
    show(<AgentUpkeepScreen />);
    expect(await icon("unknown")).toBe("comment");
    cleanup();
    h.params = { agent: "tasks" };
    show(<AgentUpkeepScreen />);
    expect(await icon("newest")).toBe("bolt");
  });

  it("says a coordinator is off, or runs in an app it can’t name", async () => {
    h.params = { agent: "coordinator" };
    h.api.getAgentOverview?.mockResolvedValue(allOff());
    show(<AgentUpkeepScreen />);
    expect(await screen.findByText("Not turned on yet")).toBeVisible();
    expect(screen.queryByText("Last run")).toBeNull();
    cleanup();
    h.api.getAgentOverview?.mockResolvedValue(
      overview({ agents: [agent("coordinator", { surface: null })] }),
    );
    show(<AgentUpkeepScreen />);
    expect(await screen.findByText("On its own schedule, on your agent")).toBeVisible();
  });

  it("turns Finances on from its own page, until a step waits to be saved", async () => {
    h.params = { agent: "finances" };
    h.api.getAgentOverview?.mockResolvedValue(allOff());
    show(<AgentUpkeepScreen />);
    expect(await screen.findByText("Not turned on yet")).toBeVisible();
    fireEvent.click(await row("Turn on"));
    expect(h.share).not.toHaveBeenCalled();
    expect(h.router.push).toHaveBeenCalledOnce();
    fireEvent.click(await row("Add step"));
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
    expect(await row("Save")).toBeDisabled();
  });

  it("changes one of two own steps and leaves the other as it is", async () => {
    h.params = { agent: "finances" };
    const own = (id: string, enabled = true) => ({ id, title: id, text: "Do it", enabled });
    h.api.getFinanceAgentSteps?.mockResolvedValue({
      ...financeSteps,
      overlay: { defaults: [], added: [own("First"), own("Second", false)] },
      steps: [{ id: "later", kind: "default", title: "A new step", locked: false, enabled: true }],
    });
    show(<AgentUpkeepScreen />);
    expect(within(await row("Second")).getByText("Your step · Off")).toBeVisible();
    fireEvent.click(await row("First"));
    fireEvent.change(screen.getByRole("textbox", { name: "What to do" }), {
      target: { value: "Do it twice" },
    });
    // A second tap closes the step, and its change stays.
    fireEvent.click(await row("First"));
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(await row("Save"));
    await waitFor(() =>
      expect(h.api.updateFinanceAgentSteps).toHaveBeenCalledWith({
        expectedVersion: 3,
        overlay: {
          defaults: [],
          added: [{ ...own("First"), text: "Do it twice" }, own("Second", false)],
        },
      }),
    );
  });

  it("lists what a workspace agent does and turns it off after asking", async () => {
    h.params = { agent: "mail" };
    show(<AgentUpkeepScreen />);
    expect(await screen.findByText("Sort the inbox")).toBeVisible();
    expect(h.title).toBe("Mail upkeep");
    await waitFor(() => expect(h.menu.map(({ id }) => id)).toContain("off"));
    choose("Its questions and results");
    expect(h.router.push).toHaveBeenLastCalledWith("/mail/managed");
    choose("Activity");
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/activity");
    choose("Change how often");
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/turn-on?agents=mail");
    choose("Turn off");
    expect(h.api.turnOffAgent).not.toHaveBeenCalled();
    expect(h.confirm.mock.calls[0]?.[1]).toContain("“nohmi Mail” stays in Claude");
    await act(async () => h.confirm.mock.calls[0]?.[2]());
    expect(h.api.turnOffAgent).toHaveBeenCalledWith("mail");
    expect(h.toast.success).toHaveBeenCalledWith("Mail upkeep is off", { id: "toast" });
  });

  it("opens the turn-on page for an agent that is off, unless it came from there", async () => {
    h.params = { agent: "tasks" };
    h.api.getAgentOverview?.mockResolvedValue(allOff());
    show(<AgentUpkeepScreen />);
    fireEvent.click(await row("Turn on"));
    expect(h.router.push).toHaveBeenCalledWith("/settings/agents/turn-on?agents=tasks");
    cleanup();
    h.params = { agent: "tasks", from: "setup" };
    show(<AgentUpkeepScreen />);
    expect(await screen.findByText("Not turned on yet")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
  });

  it("shows what the last run said it did, also when it couldn’t finish", async () => {
    h.params = { agent: "tasks" };
    h.api.getAgentOverview?.mockResolvedValue(
      overview({
        agents: [
          agent("tasks", {
            lastRun: {
              startedAt: at(12),
              finishedAt: at(12, 3),
              outcome: "failed",
              summary: "Mail was out of date.",
            },
          }),
        ],
      }),
    );
    show(<AgentUpkeepScreen />);
    expect(within(await row("Ran at 12:00")).getByText("Mail was out of date.")).toBeVisible();
  });

  it("gives the coordinator its card and its last run", async () => {
    h.params = { agent: "coordinator" };
    show(<AgentUpkeepScreen />);
    expect(await screen.findByText("On its own schedule, on Claude")).toBeVisible();
    fireEvent.click(await row("Ran at 1:00"));
    expect(h.router.push).toHaveBeenCalledWith("/settings/activity");
    cleanup();
    h.api.getAgentOverview?.mockResolvedValue(
      overview({ agents: [agent("coordinator", { lastRunAt: "2026-07-02T09:00:00Z" })] }),
    );
    show(<AgentUpkeepScreen />);
    expect(await row(/^Ran on /)).toBeVisible();
  });

  it("asks again when the steps don’t load", async () => {
    h.params = { agent: "finances" };
    h.api.getFinanceAgentSteps?.mockRejectedValueOnce(new Error("offline"));
    show(<AgentUpkeepScreen />);
    fireEvent.click(await row("Try again"));
    expect(await row("Check the budget")).toBeVisible();
  });

  it("adds, edits, turns off and saves a money step", async () => {
    h.params = { agent: "finances" };
    show(<AgentUpkeepScreen />);
    // A reworded step is one of the person's own rules.
    expect(await screen.findByText("On its own schedule, by your rules")).toBeVisible();
    expect(within(await row("Check the budget")).getByText("Checked by nohmi")).toBeVisible();
    expect(within(await row("Sort charges")).getByText("In your words")).toBeVisible();
    expect(within(await row("Send a report")).getByText("Off")).toBeVisible();
    fireEvent.click(await row("Answer you"));
    expect(h.router.push).toHaveBeenCalledWith("/finance-agent-steps");
    expect(await row("Save")).toBeDisabled();

    fireEvent.click(await row("Add step"));
    // An unfinished step can be neither saved nor followed by another.
    expect(await row("Save")).toBeDisabled();
    expect(await row("Add step")).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
      target: { value: "Log big purchases " },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "What to do" }), {
      target: { value: "Note anything over $200" },
    });
    fireEvent.click(await row("Turn off"));
    fireEvent.click(await row("Save"));
    await waitFor(() =>
      expect(h.toast.success).toHaveBeenCalledWith("Steps saved", { id: "toast" }),
    );
    expect(h.api.updateFinanceAgentSteps).toHaveBeenCalledWith({
      expectedVersion: 3,
      overlay: {
        defaults: [],
        added: [
          {
            id: "00000000-0000-4000-8000-0000000000aa",
            title: "Log big purchases",
            text: "Note anything over $200",
            enabled: false,
          },
        ],
      },
    });
    fireEvent.click(await row("Remove"));
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("keeps an unsaved step when a built-in one is saved on its own page", async () => {
    h.params = { agent: "finances" };
    show(<AgentUpkeepScreen />);
    fireEvent.click(await row("Add step"));
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), {
      target: { value: "Log big purchases" },
    });
    // Leaving now asks first.
    expect(h.dirty).toBe(true);
    h.api.getFinanceAgentSteps?.mockResolvedValue({
      ...financeSteps,
      version: 4,
      steps: financeSteps.steps.map((step) =>
        step.id === "chat" ? { ...step, title: "Reply to you" } : step,
      ),
    });
    act(() => h.focus?.());
    expect(await row("Reply to you")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Log big purchases");
    fireEvent.change(screen.getByRole("textbox", { name: "What to do" }), {
      target: { value: "Over $200" },
    });
    fireEvent.click(await row("Save"));
    await waitFor(() =>
      expect(h.api.updateFinanceAgentSteps).toHaveBeenCalledWith(
        expect.objectContaining({ expectedVersion: 4 }),
      ),
    );
  });

  it("saves on the second try after the steps changed elsewhere", async () => {
    h.params = { agent: "finances" };
    h.api.updateFinanceAgentSteps?.mockImplementationOnce(async () => {
      h.api.getFinanceAgentSteps?.mockResolvedValue({ ...financeSteps, version: 4 });
      throw new ApiClientError({ code: "conflict", message: "Changed", status: 409 });
    });
    show(<AgentUpkeepScreen />);
    fireEvent.click(await row("Add step"));
    for (const [name, value] of [
      ["Name", "Log big purchases"],
      ["What to do", "Over $200"],
    ] as const)
      fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
    fireEvent.click(await row("Save"));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(
        "Not saved: the steps changed elsewhere. Your edits are still here, so save again.",
        { id: "toast" },
      ),
    );
    expect(screen.getAllByText(/^Not saved/)).toHaveLength(1);
    expect(await row("Log big purchases")).toBeVisible();
    fireEvent.click(await row("Save"));
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledOnce());
    expect(h.api.updateFinanceAgentSteps).toHaveBeenLastCalledWith({
      expectedVersion: 4,
      overlay: { defaults: [], added: [expect.objectContaining({ title: "Log big purchases" })] },
    });
  });

  it("says why when a save fails for another reason", async () => {
    h.params = { agent: "finances" };
    h.api.updateFinanceAgentSteps?.mockRejectedValueOnce(new Error("Too long"));
    show(<AgentUpkeepScreen />);
    fireEvent.click(await row("Add step"));
    for (const name of ["Name", "What to do"])
      fireEvent.change(screen.getByRole("textbox", { name }), { target: { value: "Note it" } });
    fireEvent.click(await row("Save"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledWith("Too long", { id: "toast" }));
  });

  it("has nothing unsaved after a save", async () => {
    h.params = { agent: "finances" };
    h.api.updateFinanceAgentSteps?.mockImplementation(async ({ overlay }) => {
      h.api.getFinanceAgentSteps?.mockResolvedValue({ ...financeSteps, version: 4, overlay });
      return {};
    });
    show(<AgentUpkeepScreen />);
    fireEvent.click(await row("Add step"));
    for (const [name, value] of [
      ["Name", "Log big purchases "],
      ["What to do", "Over $200"],
    ] as const)
      fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
    fireEvent.click(await row("Save"));
    await waitFor(() => expect(h.dirty).toBe(false));
    expect(await row("Log big purchases")).toBeVisible();
  });

  it("puts a draft on top of what was saved elsewhere", () => {
    const step = (id: string, title = id) => ({ id, title, text: "Do it", enabled: true });
    const base = [step("a"), step("b"), step("c"), step("d")];
    // Here: a renamed, b removed, one added. Elsewhere: b and c renamed, d removed, one added.
    const draft = [step("a", "A"), step("c"), step("d"), step("mine")];
    const saved = [step("a"), step("b", "B"), step("c", "C"), step("theirs")];
    expect(rebaseSteps(base, draft, saved).map(({ title }) => title)).toEqual([
      "A",
      "C",
      "theirs",
      "mine",
    ]);
  });

  it("opens no agent of a workspace the account doesn’t have", () => {
    h.workspaces = ["finances"];
    for (const agent of ["mail", "coordinator"]) {
      h.params = { agent };
      show(<AgentUpkeepScreen />);
      expect(screen.getByRole("link")).toHaveAttribute("href", "/settings/agents");
      cleanup();
    }
  });

  it("sends Finances to its own page to turn on", async () => {
    h.params = { agent: "finances" };
    h.api.getAgentOverview?.mockResolvedValue(allOff());
    show(<AgentUpkeepScreen />);
    fireEvent.click(await row("Turn on"));
    expect(h.router.push).toHaveBeenCalledWith("/finance-automations");
  });
});

describe("Activity", () => {
  const event = (id: string, action: string, actorType: string, hour: number) => ({
    id,
    action,
    actorType,
    entityType: "task",
    entityId: `entity-${id}`,
    createdAt: at(hour),
  });
  const busy = () => {
    h.api.listActivityPage?.mockResolvedValue({
      events: [
        event("e1", "task.completed", "user", 12),
        event("e2", "finance.transaction_categorized", "agent", 11),
        event("e3", "finance.transaction_categorized", "agent", 11),
        { ...event("e4", "task.completed", "agent", 10), entityId: "t1" },
      ],
    });
    h.api.listTasksAgentItems?.mockResolvedValue({
      items: [
        {
          id: "i1",
          status: "closed",
          taskId: "t1",
          title: "Return the library book",
          reason: "The library says it is back",
          createdAt: at(10),
        },
      ],
    });
    h.api.listCalendarAgentEvents?.mockResolvedValue({
      events: [
        {
          id: "v1",
          status: "added",
          eventId: "ev1",
          title: "Dentist",
          startsAt: at(16),
          createdAt: at(9),
        },
      ],
    });
    h.api.getMailRecap?.mockResolvedValue({
      counts: { filed: 6, archived: 2, snoozed: 0, drafted: 0 },
    });
    h.api.getActivityVolume?.mockResolvedValue({
      groups: [
        { action: "calendar.synced", count: 41 },
        { action: "task.completed", count: 2 },
      ],
    });
  };

  it("folds the same work together and keeps routine syncs to one row", async () => {
    busy();
    show(<PhoneActivityScreen />);
    expect(await row("2 charges sorted")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Today" })).toBeVisible();
    expect(await row("You closed a task")).toBeVisible();
    // The agent's own record of the task is replaced by the row with Undo.
    expect(screen.queryByRole("button", { name: "1 task closed" })).toBeNull();
    expect(await row("Finances didn’t finish a run")).toBeVisible();
    fireEvent.click(await row("Finances didn’t finish a run"));
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents/upkeep?agent=finances");
    expect(await screen.findByText("41 routine syncs")).toBeVisible();
    for (const press of ["Show routine syncs", "2 charges sorted"]) {
      fireEvent.click(await row(press));
      expect(h.router.push).toHaveBeenLastCalledWith("/settings/activity-log");
    }
    choose("Agents");
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/agents");
    choose("Full log");
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/activity-log");
    expect(h.api.listActivityPage).toHaveBeenCalledWith({ changes: true, limit: 100 });
  });

  it("gives a change its workspace's icon, a charge filed by hand an initial, and older rows a time", async () => {
    const yesterday = (id: string, action: string, hour: number) => ({
      ...event(id, action, "user", hour),
      createdAt: new Date(2026, 6, 13, hour, 5).toISOString(),
    });
    h.api.listActivityPage?.mockResolvedValue({
      events: [
        yesterday("y1", "finance.account_updated", 9),
        yesterday("y2", "finance.transaction_categorized", 8),
        yesterday("y3", "finance.budget_baseline_qualified", 7),
      ],
    });
    show(<PhoneActivityScreen />);
    const changed = await row("You updated an account");
    expect(screen.getByRole("heading", { name: "Yesterday" })).toBeVisible();
    expect(changed.textContent).toContain("Finances · 9:05 AM");
    const initial = (state: HTMLElement) => /^[A-Z?]You/.test(state.textContent ?? "");
    expect(initial(changed)).toBe(false);
    expect(initial(await row("You sorted a charge"))).toBe(true);
    expect(screen.queryByText(/baseline|change in Finances/)).toBeNull();
  });

  it("shows one side at a time", async () => {
    busy();
    show(<PhoneActivityScreen />);
    await row("2 charges sorted");
    fireEvent.click(await row("You"));
    // The server looks for the person's own changes, however many an agent made since.
    expect(h.api.listActivityPage).toHaveBeenLastCalledWith({
      actor: "user",
      changes: true,
      limit: 100,
    });
    expect(screen.queryByRole("button", { name: "2 charges sorted" })).toBeNull();
    expect(await row("You closed a task")).toBeVisible();
    expect(screen.queryByText("41 routine syncs")).toBeNull();
    fireEvent.click(await row("Agents"));
    expect(screen.queryByRole("button", { name: "You closed a task" })).toBeNull();
  });

  it("takes an agent’s work back once, and says so in a toast", async () => {
    busy();
    let finish: (value: unknown) => void = () => {};
    h.api.undoTasksAgentItem?.mockReturnValueOnce(new Promise((done) => (finish = done)));
    show(<PhoneActivityScreen />);
    const undo = await row("Undo closing Return the library book");
    fireEvent.click(undo);
    fireEvent.click(undo);
    await waitFor(() => expect(undo).toBeDisabled());
    await act(async () => finish({}));
    expect(h.api.undoTasksAgentItem).toHaveBeenCalledExactlyOnceWith("i1");
    expect(h.toast.success).toHaveBeenCalledWith("Reopened Return the library book", {
      id: "toast",
    });
    expect(screen.queryByText("Reopened Return the library book")).toBeNull();
  });

  it("says when Undo didn’t work", async () => {
    busy();
    h.api.undoCalendarAgentEvent?.mockRejectedValueOnce(new Error("changed"));
    show(<PhoneActivityScreen />);
    fireEvent.click(await row("Undo adding Dentist"));
    await waitFor(() =>
      expect(h.toast.error).toHaveBeenCalledWith(
        "Couldn’t undo",
        expect.objectContaining({ id: "toast" }),
      ),
    );
    expect(screen.queryByText("Couldn’t undo")).toBeNull();
  });

  it("opens the task, the event and the sorted emails themselves", async () => {
    busy();
    show(<PhoneActivityScreen />);
    fireEvent.click(await row("Closed “Return the library book”"));
    expect(h.open).toHaveBeenLastCalledWith("/tasks?task=t1");
    fireEvent.click(await row("Added “Dentist”"));
    expect(h.open).toHaveBeenLastCalledWith("/calendar?event=ev1");
    expect(await screen.findByText("8 emails sorted")).toBeVisible();
    fireEvent.click(await row("See sorted emails"));
    fireEvent.click(await row("Close recap"));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(await row("See sorted emails"));
    fireEvent.click(await row("Open email"));
    expect(h.open).toHaveBeenLastCalledWith("/mail?thread=thread%201");
  });

  it("says when nothing changed, for each side", async () => {
    h.api.getAgentOverview?.mockResolvedValue(overview({ runs: [] }));
    show(<PhoneActivityScreen />);
    expect(await screen.findByText("Nothing has changed lately.")).toBeVisible();
    fireEvent.click(await row("You"));
    expect(await screen.findByText("You haven’t changed anything lately.")).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Today" })).toBeNull();
  });

  it("follows a failed run to the one after it", () => {
    expect(failedRuns(undefined, now)).toEqual([]);
    const run = { id: "x", agent: "coordinator" as const, at: at(2), changes: 0, failed: true };
    expect(failedRuns(overview({ runs: [run] }), now)[0]?.detail).toBe("It tries again next time");
    expect(
      failedRuns(overview({ runs: [run, { ...run, id: "y", at: at(3) }] }), now)[0]?.detail,
    ).toBe("Ran again at 3:00");
  });
});

describe("Texting", () => {
  const texts = {
    messages: [
      { id: "m1", senderKind: "agent", text: "Rent went out today.", occurredAt: at(8) },
      { id: "m2", senderKind: "human", text: "Thanks", occurredAt: at(9) },
    ],
  };
  const connected = () =>
    h.api.getTextingConnection?.mockResolvedValue({
      state: "active",
      senderPhoneNumber: "+15550100",
    });

  it("starts with setup until a phone is connected", async () => {
    show(<PhoneTextingScreen />);
    expect(await screen.findByText("Connect a phone")).toBeVisible();
    expect(h.api.getTextConversation).not.toHaveBeenCalled();
  });

  it("shows the conversation and hands a reply to Messages", async () => {
    connected();
    h.api.getTextConversation?.mockResolvedValue(texts);
    show(<PhoneTextingScreen />);
    expect(await screen.findByText("Rent went out today.")).toBeVisible();
    const field = screen.getByRole("textbox", { name: "Text message" });
    fireEvent.change(field, { target: { value: "Move it & tell me" } });
    fireEvent.click(await row("Open in Messages"));
    expect(h.openURL).toHaveBeenCalledWith("sms:+15550100&body=Move%20it%20%26%20tell%20me");
    await waitFor(() => expect(field).toHaveValue(""));
    choose("Phone and consent");
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/texting-setup");
    choose("When nohmi may text");
    expect(h.router.push).toHaveBeenLastCalledWith("/settings/notifications/global");
    // Coming back from Messages reads the conversation again.
    await act(async () => h.appState?.("background"));
    expect(h.api.getTextConversation).toHaveBeenCalledOnce();
    await act(async () => h.appState?.("active"));
    expect(h.api.getTextConversation).toHaveBeenCalledTimes(2);
  });

  it("keeps the words when Messages can’t open", async () => {
    connected();
    h.openURL.mockRejectedValueOnce(new Error("no"));
    show(<PhoneTextingScreen />);
    expect(await screen.findByText(/No texts yet/)).toBeVisible();
    const field = screen.getByRole("textbox", { name: "Text message" });
    fireEvent.change(field, { target: { value: "Hello" } });
    fireEvent.click(await row("Open in Messages"));
    await waitFor(() => expect(h.toast.error).toHaveBeenCalledOnce());
    expect(field).toHaveValue("Hello");
  });

  it("reads the texts again after a failure", async () => {
    connected();
    h.api.getTextConversation?.mockRejectedValueOnce(new Error("offline"));
    show(<PhoneTextingScreen />);
    fireEvent.click(await row("Try again"));
    expect(await screen.findByText(/No texts yet/)).toBeVisible();
  });

  it("opens an empty message when nothing is written", () => {
    expect(messagesUrl("+15550100", "  ")).toBe("sms:+15550100");
  });
});
