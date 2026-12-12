import { toast } from "sonner";
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { readFileSync } from "node:fs";
import { ApiClientError } from "@personal-os/api-client";
import {
  type CalendarStatus,
  type ConnectorSyncResult,
  type FinanceBudgetVersion,
  getDefaultWorkspacePreferences,
  getFinanceBudgetApprovalReadiness,
  type UpdateAccountSetupInput,
  type User,
} from "@personal-os/domain";
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import {
  App,
  airQualityDescription,
  formatTimelineTimeRange,
  formatWeatherFreshness,
  overlapOrbitPoint,
  overlapPinOffset,
  positionTimelineEvents,
  todayTimelineDensity,
  todayTimelineItemRange,
  todayTimelineStartMinute,
} from "./app.js";
import { type ExpoWorkspace, ExpoWorkspaceContext } from "./components/expo-workspace.js";
import { type Icon, StarIcon } from "./components/icons.js";
import { MotionProvider } from "./components/motion-provider.js";
import { loadAllTaskContainerPages } from "./features/tasks/page.js";

async function openTaskCreation(
  browser: ReturnType<typeof userEvent.setup>,
  kind: "List" | "Project",
) {
  await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
  await browser.click(
    screen.getByRole("button", {
      name:
        kind === "List"
          ? "List A place to organize tasks and projects"
          : "Project A goal with related tasks",
    }),
  );
  if (kind === "Project") {
    await browser.selectOptions(screen.getByLabelText("List", { exact: true }), secondId);
    await browser.click(screen.getByRole("button", { name: "Continue" }));
  }
}

async function openTaskContainer(browser: ReturnType<typeof userEvent.setup>, name: string) {
  const sidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
  if (name !== "Work") {
    await browser.click(within(sidebar).getByRole("button", { name: `Edit ${name}` }));
    return;
  }
  await browser.click(within(sidebar).getByRole("button", { name: `${name} options` }));
  await browser.click(screen.getByRole("menuitem", { name: "Edit list" }));
}

const now = "2026-07-13T12:00:00.000Z";

describe("todayTimelineStartMinute", () => {
  it.each([
    [11 * 60, 11 * 60],
    [11 * 60 + 14, 11 * 60],
    [11 * 60 + 15, 11 * 60 + 15],
    [11 * 60 + 30, 11 * 60 + 30],
    [11 * 60 + 44, 11 * 60 + 30],
    [11 * 60 + 55, 11 * 60 + 45],
  ])("anchors minute %i at %i", (currentMinute, expected) => {
    expect(todayTimelineStartMinute(currentMinute)).toBe(expected);
  });
});

describe("todayTimelineItemRange", () => {
  it.each([
    [11 * 60, 12 * 60, { end: 12 * 60, start: 11 * 60 }],
    [11 * 60 + 5, 11 * 60 + 20, { end: 11 * 60 + 30, start: 11 * 60 }],
    [11 * 60 + 30, 11 * 60 + 30, { end: 11 * 60 + 45, start: 11 * 60 + 30 }],
  ])("snaps %i–%i outward to the quarter-hour grid", (start, end, expected) => {
    expect(todayTimelineItemRange(start, end)).toEqual(expected);
  });
});

describe("todayTimelineDensity", () => {
  it.each([
    [15, "compact"],
    [30, "short"],
    [45, "full"],
  ])("uses %s minutes of height as %s density", (duration, density) => {
    expect(todayTimelineDensity(duration)).toBe(density);
  });
});

describe("airQualityDescription", () => {
  it.each([
    [null, "Unavailable"],
    [42, "Good"],
    [59, "Moderate"],
    [125, "Sensitive groups"],
    [175, "Unhealthy"],
    [250, "Very unhealthy"],
    [350, "Hazardous"],
  ])("describes AQI %s as %s", (aqi, expected) => {
    expect(airQualityDescription(aqi)).toBe(expected);
  });
});

describe("formatWeatherFreshness", () => {
  it("uses compact elapsed-time copy", () => {
    const reference = new Date("2026-07-13T12:00:00.000Z").getTime();
    expect(formatWeatherFreshness("2026-07-13T11:57:00.000Z", reference)).toBe("3min ago");
    expect(formatWeatherFreshness("2026-07-13T10:30:00.000Z", reference)).toBe("1hr ago");
    expect(formatWeatherFreshness("2026-07-12T10:30:00.000Z", reference)).toBe("1d ago");
  });
});
const capacity = {
  availableMinutes: 240,
  busyMinutes: 0,
  flexibleTaskMinutes: 30,
  overcommitted: false,
  scheduledTaskMinutes: 0,
  workdayEndsAt: "2026-07-13T17:00:00.000Z",
  workdayStartsAt: "2026-07-13T09:00:00.000Z",
};
const id = "11111111-1111-4111-8111-111111111111";
const secondId = "22222222-2222-4222-8222-222222222222";
const thirdId = "33333333-3333-4333-8333-333333333333";
const fakeAppleAppPassword = ["xxxx", "xxxx", "xxxx", "xxxx"].join("-");

it("bounds Tasks container pagination", async () => {
  let pageNumber = 0;
  const loadPage = vi.fn(async () => {
    pageNumber += 1;
    return { items: [], nextCursor: `cursor-${pageNumber}` };
  });

  await expect(loadAllTaskContainerPages(loadPage)).rejects.toThrow(
    "Task container pagination exceeded 100 pages.",
  );
  expect(loadPage).toHaveBeenCalledTimes(100);
});

function iconMarkup(Icon: Icon, weight: "Filled" | "Outline") {
  const view = render(<Icon weight={weight} />);
  const markup = view.container.querySelector("svg")?.innerHTML;
  view.unmount();
  return markup;
}
const user: User = {
  accentColor: "#c7d23c",
  emailVerified: true,
  id,
  setup: {
    completedAt: now,
    currentStep: "ready" as const,
    dismissedAt: null,
    selectedWorkspaces: ["calendar", "tasks", "mail", "finances"],
    startedAt: now,
    status: "complete" as const,
  },
  displayName: "Test User",
  email: "test@example.com",
  theme: "system" as const,
  planningTimezone: "UTC",
  homeLocation: null,
  workdayStartMinute: 9 * 60,
  workdayEndMinute: 17 * 60,
  createdAt: now,
  updatedAt: now,
};
const calendarStatus: CalendarStatus = {
  asOf: now,
  authority: {
    approvedRule: [],
    automatic: ["inspect", "assess"],
    individualApproval: ["create_event", "move_event"],
    unavailable: ["book_travel", "send_correspondence"],
  },
  backlog: {
    actionable: null,
    ambiguousEffects: 0,
    awaitingApproval: 0,
    awaitingInput: 0,
    blocked: 0,
    failed: 0,
    openFindings: null,
  },
  health: [],
  latestReview: null,
  lifecycle: "never_maintained",
  readiness: "ready",
  setupBlockers: [],
  sources: [],
  validNextOperations: ["assess_calendar"],
};
const calendar = {
  id,
  accountId: secondId,
  provider: "local" as const,
  name: "Personal",
  color: "#5b6cff",
  timezone: "UTC",
  isPrimary: true,
  isSelected: true,
  isWritable: true,
  lastSyncedAt: null,
};
const googleCalendar = {
  ...calendar,
  id: secondId,
  accountId: thirdId,
  provider: "google" as const,
  name: "Readonly Google",
  color: null,
  isPrimary: false,
  isSelected: false,
  isWritable: false,
  lastSyncedAt: now,
};
const event = {
  id,
  calendarId: id,
  provider: "local" as const,
  remoteEventId: null,
  blockSourceEventId: null,
  blockMode: null,
  blocks: [],
  conferenceStatus: null,
  conferenceUrl: null,
  title: "Focus block",
  notes: null,
  location: "Studio",
  url: null,
  startsAt: "2026-07-13T13:00:00.000Z",
  endsAt: "2026-07-13T14:00:00.000Z",
  timezone: "UTC",
  allDay: false,
  status: "confirmed" as const,
  recurrence: [],
  createdAt: now,
  updatedAt: now,
};
const allDayEvent = {
  ...event,
  id: secondId,
  title: "Quiet day",
  location: null,
  startsAt: "2026-07-13T00:00:00.000Z",
  endsAt: "2026-07-14T00:00:00.000Z",
  allDay: true,
};
const reminder = {
  id,
  title: "Test reminder",
  notes: "A note",
  dueAt: "2026-07-13T15:00:00.000Z",
  timezone: "UTC",
  priority: "high" as const,
  completedAt: null,
  createdAt: now,
  updatedAt: now,
};
const completedReminder = {
  ...reminder,
  id: secondId,
  title: "Finished reminder",
  notes: null,
  dueAt: null,
  completedAt: now,
  priority: "low" as const,
};
const overdueReminder = {
  ...reminder,
  id: thirdId,
  title: "Overdue reminder",
  dueAt: "2026-07-12T15:00:00.000Z",
};
const task = {
  cancelledAt: null,
  completedAt: null,
  createdAt: now,
  deletedAt: null,
  dueAt: "2026-07-13T16:00:00.000Z",
  estimateMinutes: 30,
  id: "88888888-8888-4888-8888-888888888888",
  legacyStatus: "next" as const,
  lifecycle: "open" as const,
  listId: id,
  notes: "Keep it concise",
  priority: "high" as const,
  projectId: null,
  revision: 3,
  scheduledAt: null,
  source: {
    accountId: null,
    provider: "local" as const,
    remoteId: "88888888-8888-4888-8888-888888888888",
    revision: "3",
    sourceType: "task" as const,
  },
  tags: ["planning"],
  timezone: "UTC",
  title: "Draft brief",
  updatedAt: now,
  why: "Ship a clear decision",
};
const inboxTaskList = {
  archivedAt: null,
  availability: "active" as const,
  color: null,
  createdAt: now,
  deletedAt: null,
  description: null,
  id,
  kind: "inbox" as const,
  name: "Inbox",
  revision: 2,
  source: {
    accountId: null,
    provider: "local" as const,
    remoteId: id,
    revision: "2",
    sourceType: "task_list" as const,
  },
  updatedAt: now,
};
const workTaskList = {
  ...inboxTaskList,
  description: "Work commitments",
  id: secondId,
  kind: "standard" as const,
  name: "Work",
  revision: 4,
  source: {
    ...inboxTaskList.source,
    remoteId: secondId,
    revision: "4",
  },
};
const launchTaskProject = {
  archivedAt: null,
  availability: "active" as const,
  cancelledAt: null,
  completedAt: null,
  createdAt: now,
  deletedAt: null,
  id: thirdId,
  lifecycle: "open" as const,
  listId: secondId,
  name: "Launch",
  notes: null,
  revision: 5,
  source: {
    accountId: null,
    provider: "local" as const,
    remoteId: thirdId,
    revision: "5",
    sourceType: "task_project" as const,
  },
  targetDate: "2026-08-01",
  updatedAt: now,
  why: "Release the new workspace",
};
const nullColorCalendar = {
  ...googleCalendar,
  id: "44444444-4444-4444-8444-444444444444",
  name: "Selected Google",
  isSelected: true,
  isWritable: true,
};
const mailbox = {
  accountId: secondId,
  id: "55555555-5555-4555-8555-555555555555",
  name: "Inbox",
  provider: "google" as const,
  role: "inbox" as const,
  totalCount: 2,
  unreadCount: 1,
};
const mailThread = {
  accountId: secondId,
  bodyText: "Hello Example User. This is the full message.",
  from: { address: "ada@example.com", name: "Ada" },
  id: "66666666-6666-4666-8666-666666666666",
  mailboxIds: [mailbox.id],
  messageCount: 2,
  provider: "google" as const,
  receivedAt: now,
  remoteThreadId: "remote-thread",
  snippet: "Hello Example User",
  starred: true,
  subject: "Project update",
  to: [{ address: "test@example.com", name: null }],
  unread: true,
};
const secondMailThread = {
  ...mailThread,
  bodyText: "",
  from: { address: "", name: null },
  id: "77777777-7777-4777-8777-777777777777",
  messageCount: 1,
  snippet: "",
  starred: false,
  subject: "No body",
  unread: false,
};
function personalOsSetupFixture() {
  return {
    access: { canRead: false, canWrite: false },
    connection: { lastObservedAt: null, observed: false },
    currentStepId: "connect_agent",
    domain: "mail" as const,
    nextAction: "Connect an MCP-compatible host to nohmi.",
    profile: {
      approvedStatus: null,
      approvedVersion: null,
      pendingDraftVersion: null,
      status: null,
      version: null,
    },
    progress: { completed: 0, total: 4 },
    protocolVersion: "1.0",
    selectedStepId: "connect_agent",
    status: "needs_connection" as const,
    steps: [
      {
        completionEvidence: [],
        description: "Authorize one MCP host.",
        id: "connect_agent",
        instructions: [],
        order: 1,
        owner: "person" as const,
        requiredTools: [],
        state: "current" as const,
        title: "Connect an agent",
        userAction: "Connect an MCP-compatible agent host to nohmi.",
      },
    ],
  };
}

const mocks = vi.hoisted(() => ({
  searchWorkspace: vi.fn(),
  getWorkspaceSettings: vi.fn(),
  updateWorkspaceSettings: vi.fn(),
  listAgentAccessWorkItems: vi.fn(),
  getDesktopRelease: vi.fn(),
  completeReminder: vi.fn(),
  completeTask: vi.fn(),
  completeTaskProject: vi.fn(),
  confirmEmailVerification: vi.fn(),
  connectICloud: vi.fn(),
  createAccessToken: vi.fn(),
  createInvitation: vi.fn(),
  createCalendar: vi.fn(),
  createCalendarReview: vi.fn(),
  createEvent: vi.fn(),
  createEventBlock: vi.fn(),
  createGoal: vi.fn(),
  createMotive: vi.fn(),
  createMailDraft: vi.fn(),
  createFinanceAccount: vi.fn(),
  createFinanceBudget: vi.fn(),
  createFinanceTransaction: vi.fn(),
  exchangePlaidToken: vi.fn(),
  createReminder: vi.fn(),
  createTask: vi.fn(),
  createTaskList: vi.fn(),
  createTaskProject: vi.fn(),
  deleteAccessToken: vi.fn(),
  deleteCalendar: vi.fn(),
  deleteConnector: vi.fn(),
  deleteXBookmarkAccount: vi.fn(),
  deleteEvent: vi.fn(),
  deleteEventBlock: vi.fn(),
  deleteReminder: vi.fn(),
  archiveTaskList: vi.fn(),
  archiveTaskProject: vi.fn(),
  cancelTask: vi.fn(),
  cancelTaskProject: vi.fn(),
  deleteGoal: vi.fn(),
  deleteMotive: vi.fn(),
  deleteMailDraft: vi.fn(),
  disconnectTexting: vi.fn(),
  getDailyBrief: vi.fn(),
  getCalendarStatus: vi.fn(),
  getAgentConnectionGuide: vi.fn(),
  getAssistantSetupStatus: vi.fn(),
  getPersonalOsSetup: vi.fn(),
  getDomainProfile: vi.fn(),
  getConnectorAuthorizationAttempt: vi.fn(),
  getWeather: vi.fn(),
  searchWeatherLocations: vi.fn(),
  getGoogleAuthorizationUrl: vi.fn(),
  getXBookmarkAccount: vi.fn(),
  getXBookmarkAuthorizationUrl: vi.fn(),
  getPinterestWallpaperSettings: vi.fn(),
  getTextingConnection: vi.fn(),
  getTextingAgentStatus: vi.fn(),
  getMailSetupContext: vi.fn(),
  getMailThread: vi.fn(),
  getMe: vi.fn(),
  getCurrentRitual: vi.fn(),
  isTauri: vi.fn(),
  listAccessTokens: vi.fn(),
  listActivity: vi.fn(),
  listCalendars: vi.fn(),
  listConnectors: vi.fn(),
  listXBookmarkFolders: vi.fn(),
  listXBookmarks: vi.fn(),
  listEvents: vi.fn(),
  listMailboxes: vi.fn(),
  listMailDrafts: vi.fn(),
  listMailMessages: vi.fn(),
  listMailRules: vi.fn(),
  listMailThreads: vi.fn(),
  getMailNavigationCounts: vi.fn(async () => ({
    all: 4,
    unread: 2,
    starred: 1,
    snoozed: 0,
    sent: 1,
    drafts: 0,
  })),
  listInvitations: vi.fn(),
  listOAuthClients: vi.fn(),
  listAgentAccounts: vi.fn(),
  listAutomationHostSchedules: vi.fn(),
  listAutomationHostConnections: vi.fn(),
  listFinanceAnswerContinuations: vi.fn(),
  listFinanceHostRuns: vi.fn(),
  snoozeMailThread: vi.fn(),
  listGoals: vi.fn(),
  listMotives: vi.fn(),
  listPinterestPins: vi.fn(),
  getFinancialProfile: vi.fn(),
  updateFinancialProfile: vi.fn(),
  getFinanceSnapshot: vi.fn(),
  getFinanceSpending: vi.fn(),
  getFinanceBudget: vi.fn(),
  getCanonicalFinanceBudgetStatus: vi.fn(),
  getFinanceInbox: vi.fn(),
  getFinanceConfiguration: vi.fn(),
  getFinanceConversationReadiness: vi.fn(),
  getFinanceConversationUnread: vi.fn(),
  getManagerConversation: vi.fn(),
  getManagedMailState: vi.fn(),
  getManagedMailHostSetup: vi.fn(),
  listFinanceRecurringOccurrences: vi.fn(),
  listFinanceRecurringItems: vi.fn(),
  listFinanceMerchants: vi.fn(),
  getNotificationStatus: vi.fn(),
  listFinanceReviewHistory: vi.fn(),
  getFinanceReviewHistoryItem: vi.fn(),
  answerFinanceReview: vi.fn(),
  getFinanceTransaction: vi.fn(),
  listFinanceAccounts: vi.fn(),
  listFinanceGoals: vi.fn(),
  getFinanceMaintenanceHistory: vi.fn(),
  listFinanceBudgetBuckets: vi.fn(),
  approveFinanceBudget: vi.fn(),
  reviseFinanceBudget: vi.fn(),
  setupFinances: vi.fn(),
  maintainFinances: vi.fn(),
  manageFinanceGoal: vi.fn(),
  manageFinanceRecurringItem: vi.fn(),
  updateFinanceAccount: vi.fn(),
  getFinanceOverview: vi.fn(),
  getFinanceOverviewForMonth: vi.fn(),
  getFinancePlaybook: vi.fn(),
  getExecutionPolicySettings: vi.fn(),
  getFinanceBudgetPace: vi.fn(),
  getFinanceLedgerHealth: vi.fn(),
  getFinanceOnboarding: vi.fn(),
  getFinanceGuidedSetup: vi.fn(),
  getFinanceStatus: vi.fn(),
  getFinanceProfile: vi.fn(),
  listFinanceIncomeStreams: vi.fn(),
  listFinanceRecurringObligations: vi.fn(),
  listFinanceAlerts: vi.fn(),
  getFinanceForecast: vi.fn(),
  getFinanceWealthSummary: vi.fn(),
  exportFinanceData: vi.fn(),
  getFinanceCategories: vi.fn(),
  getFinanceReviewQueue: vi.fn(),
  listFinanceActionReviews: vi.fn(),
  listFinanceQuestions: vi.fn(),
  listFinanceReimbursements: vi.fn(),
  listFinanceTransactions: vi.fn(),
  importFinanceCsv: vi.fn(),
  getPlaidLinkToken: vi.fn(),
  getPlaidStatus: vi.fn(),
  invoke: vi.fn(),
  updateFinanceTransaction: vi.fn(),
  updateExecutionPolicySettings: vi.fn(),
  setFinanceTransactionBreakdown: vi.fn(),
  answerFinanceQuestion: vi.fn(),
  approveFinanceActionReview: vi.fn(),
  dismissFinanceActionReview: vi.fn(),
  updateGoal: vi.fn(),
  updateMotive: vi.fn(),
  updatePinterestWallpaperSettings: vi.fn(),
  listReminders: vi.fn(),
  listTasks: vi.fn(),
  listTaskWorkspace: vi.fn(),
  listKnowledgeTags: vi.fn(),
  searchKnowledge: vi.fn(),
  listTaskLists: vi.fn(),
  listTaskProjects: vi.fn(),
  moveTask: vi.fn(),
  moveTaskProject: vi.fn(),
  previewTaskMove: vi.fn(),
  previewTaskProjectMove: vi.fn(),
  reopenTask: vi.fn(),
  restoreTask: vi.fn(),
  trashTask: vi.fn(),
  trashReminder: vi.fn(),
  listSessions: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  openUrl: vi.fn(),
  plaidLink: {
    onSuccess: null as ((publicToken: string | null) => void) | null,
    open: vi.fn(),
    ready: false,
  },
  register: vi.fn(),
  recordPinterestWallpaperApplied: vi.fn(),
  requestPasswordReset: vi.fn(),
  resendEmailVerification: vi.fn(),
  resetPassword: vi.fn(),
  reconcileMailDraft: vi.fn(),
  resolveFinanceReview: vi.fn(),
  restoreEvent: vi.fn(),
  restoreReminder: vi.fn(),
  revokeSession: vi.fn(),
  revokeOAuthClient: vi.fn(),
  setCalendarSelected: vi.fn(),
  setAlwaysOnTop: vi.fn(),
  listen: vi.fn(),
  sendMailDraft: vi.fn(),
  syncConnector: vi.fn(),
  syncXBookmarks: vi.fn(),
  selectXBookmarkFolder: vi.fn(),
  syncFinanceAccount: vi.fn(),
  startTextingVerification: vi.fn(),
  updateCalendar: vi.fn(),
  updateMailThread: vi.fn(),
  updateMailDraft: vi.fn(),
  updateEvent: vi.fn(),
  updateEventBlock: vi.fn(),
  updateAccountSetup: vi.fn(),
  updateReminder: vi.fn(),
  updateTask: vi.fn(),
  updateTaskList: vi.fn(),
  updateTaskProject: vi.fn(),
  upsertDomainProfile: vi.fn(),
  updateUser: vi.fn(),
  validateInvitation: vi.fn(),
  checkTextingVerification: vi.fn(),
}));

vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listen }));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ setAlwaysOnTop: mocks.setAlwaysOnTop }),
}));

vi.mock("@tauri-apps/api/core", () => ({
  isTauri: mocks.isTauri,
  invoke: mocks.invoke,
}));

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: mocks.openUrl,
}));

vi.mock("react-plaid-link", () => ({
  usePlaidLink: ({ onSuccess }: { onSuccess: (publicToken: string | null) => void }) => {
    mocks.plaidLink.onSuccess = onSuccess;
    return { open: mocks.plaidLink.open, ready: mocks.plaidLink.ready };
  },
}));

vi.mock("./api.js", () => ({
  api: mocks,
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : "Fallback error"),
  isUnauthorized: (error: unknown) => error instanceof Error && error.message === "unauthorized",
}));

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
}

function setup(path = "/today", expo: ExpoWorkspace | null = null) {
  // Page fixtures begin after acknowledging their deliberately broken default connector.
  // Restore that precondition for each renderer; dedicated recovery tests cover recurrence.
  const key = `nohmi:connection-snooze:${window.location.origin}:${user.id}`;
  sessionStorage.setItem(
    key,
    JSON.stringify({
      ...JSON.parse(sessionStorage.getItem(key) ?? "{}"),
      [`connector:${thirdId}:service_attention`]: Date.now() + 15 * 60_000,
    }),
  );
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false, gcTime: 0 } },
  });
  const location = { value: path };
  const view = render(
    <MotionProvider>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[path]}>
          <TestLocationObserver current={location} />
          <ExpoWorkspaceContext.Provider value={expo}>
            <App />
          </ExpoWorkspaceContext.Provider>
        </MemoryRouter>
      </QueryClientProvider>
    </MotionProvider>,
  );
  return { ...view, location, queryClient };
}

/** Finds an action result delivered as a Sonner toast. */
async function findToast(text: string | RegExp) {
  const toast = await screen.findByText(text);
  expect(toast.closest("[data-sonner-toast]")).not.toBeNull();
  return toast;
}

/** Action results never appear as inline copy: every match must sit inside a Sonner toast. */
function expectNoInlineResult(text: string | RegExp) {
  for (const match of screen.queryAllByText(text))
    expect(match.closest("[data-sonner-toast]")).not.toBeNull();
  for (const status of screen.queryAllByRole("status"))
    if (!status.closest("[data-sonner-toaster]")) expect(status).not.toHaveTextContent(text);
}

function TestLocationObserver({ current }: { current: { value: string } }) {
  const location = useLocation();
  current.value = `${location.pathname}${location.search}${location.hash}`;
  return null;
}

// Navigation counts use limit1 without page sorting/grouping. Exclude only that role,
// so a newer page read with wrong filters (or limit) still fails exact equality.
function latestTaskPageRequest() {
  return mocks.listTaskWorkspace.mock.calls
    .filter(([query]) => query.limit !== 1 || query.sort !== undefined || query.group !== undefined)
    .at(-1)?.[0];
}

async function findSettingsLink(name: string) {
  return within(
    await screen.findByRole("complementary", { name: "Account utility navigation" }),
  ).findByRole("link", { name });
}

async function readRecovery() {
  return screen.findByRole("dialog", { name: "Let’s reconnect" });
}
async function recoverRead() {
  const dialog = await readRecovery();
  await userEvent.setup().click(within(dialog).getByRole("button", { name: "Try again" }));
  await waitFor(() =>
    expect(screen.queryByRole("dialog", { name: "Let’s reconnect" })).not.toBeInTheDocument(),
  );
}

function defaults() {
  // These auxiliary Finance capabilities are outside this legacy page fixture. Give them an
  // explicit unavailable endpoint response instead of throwing a missing-mock TypeError.
  const unavailableCapability = new ApiClientError({
    status: 404,
    code: "not_found",
    message: "Capability is outside this fixture",
  });
  mocks.getFinanceConfiguration.mockRejectedValue(unavailableCapability);
  mocks.getFinanceConversationReadiness.mockRejectedValue(unavailableCapability);
  mocks.getManagerConversation.mockResolvedValue({ messages: [], before: null });
  mocks.getManagedMailState.mockResolvedValue({
    profile: { setupComplete: false },
    decisions: [],
    lists: [],
  });
  mocks.getManagedMailHostSetup.mockResolvedValue({ schedules: [], bootstrap: "" });
  mocks.getFinanceConversationUnread.mockRejectedValue(unavailableCapability);
  mocks.listFinanceRecurringOccurrences.mockRejectedValue(unavailableCapability);
  mocks.getFinanceSpending.mockRejectedValue(unavailableCapability);
  mocks.listFinanceRecurringItems.mockRejectedValue(unavailableCapability);
  mocks.listFinanceMerchants.mockRejectedValue(unavailableCapability);
  mocks.getNotificationStatus.mockRejectedValue(unavailableCapability);
  mocks.searchWorkspace.mockResolvedValue({ items: [], nextOffset: null, coverage: "synced" });
  mocks.getWorkspaceSettings.mockImplementation(async (workspace) => ({
    workspace,
    revision: 0,
    preferences: {
      ...getDefaultWorkspacePreferences(workspace),
      ...(workspace === "tasks" ? { pinnedListIds: [secondId], pinnedProjectIds: [thirdId] } : {}),
    },
  }));
  mocks.updateWorkspaceSettings.mockImplementation(async (workspace, input) => ({
    workspace,
    revision: input.expectedRevision + 1,
    preferences: {
      ...(await mocks.getWorkspaceSettings(workspace)).preferences,
      ...input.preferences,
    },
  }));
  mocks.plaidLink.onSuccess = null;
  mocks.plaidLink.ready = false;
  mocks.getMe.mockResolvedValue(user);
  mocks.getCalendarStatus.mockResolvedValue(calendarStatus);
  mocks.listCalendars.mockResolvedValue([calendar, googleCalendar, nullColorCalendar]);
  mocks.listEvents.mockResolvedValue([event, allDayEvent]);
  mocks.listReminders.mockResolvedValue({
    items: [reminder, completedReminder, overdueReminder],
    nextCursor: null,
  });
  mocks.listTasks.mockResolvedValue({ items: [task], nextCursor: null });
  mocks.listTaskWorkspace.mockImplementation(async (query) => {
    const kind = query.kind === "reminder" ? "reminder" : "task";
    const page =
      kind === "reminder" ? await mocks.listReminders(query) : await mocks.listTasks(query);
    return {
      items: page.items.map((record: typeof task | typeof reminder) => ({
        kind,
        record,
        deletedAt: "deletedAt" in record ? record.deletedAt : null,
        readOnly: false,
        relevantAt: record.dueAt,
        groupKey: "none",
      })),
      nextCursor: page.nextCursor,
      total: page.items.length,
    };
  });
  mocks.listTaskLists.mockResolvedValue({
    items: [inboxTaskList, workTaskList],
    nextCursor: null,
  });
  mocks.listTaskProjects.mockResolvedValue({ items: [launchTaskProject], nextCursor: null });
  mocks.getDailyBrief.mockResolvedValue({
    allDay: [allDayEvent],
    anytime: [
      {
        ...reminder,
        dueAt: null,
        id: "88888888-8888-4888-8888-888888888888",
        title: "Anytime reminder",
      },
    ],
    capacity,
    generatedAt: now,
    laterToday: [
      { ...event, id: "99999999-9999-4999-8999-999999999999", title: "Later focus" },
      event,
    ],
    next: event,
    now: [
      {
        ...event,
        endsAt: "2026-07-13T13:00:00.000Z",
        id: "77777777-7777-4777-8777-777777777777",
        startsAt: "2026-07-13T11:00:00.000Z",
        title: "Live focus",
      },
    ],
    overdue: [overdueReminder],
    timeZone: "UTC",
    tasks: [task],
    completedTasks: [],
    today: [reminder, completedReminder],
    tomorrow: [],
  });
  mocks.getWeather.mockResolvedValue({
    alerts: [],
    condition: "Clear",
    location: {
      city: "New York",
      coordinates: { latitude: 40.7, longitude: -74 },
      country: "United States",
      label: "New York, New York, United States",
      mapUrl: "https://www.openstreetmap.org/?mlat=40.7&mlon=-74#map=12/40.7/-74",
      region: "New York",
      shortLabel: "NYC",
      source: "device",
    },
    observedAt: now,
    temperatureF: 72,
    usAqi: 42,
  });
  mocks.searchWeatherLocations.mockResolvedValue([
    {
      coordinates: { latitude: 40.7128, longitude: -74.006 },
      label: "New York, New York, United States",
      timezone: "America/New_York",
    },
  ]);
  mocks.listGoals.mockResolvedValue([]);
  mocks.listMotives.mockResolvedValue([]);
  mocks.getFinanceSnapshot.mockResolvedValue(
    financeEnvelope({
      asOf: now,
      cash: null,
      debt: null,
      investments: null,
      netWorth: null,
      accounts: { current: 0, needingAttention: 0 },
      budget: { activeVersionId: null, allocated: null, remaining: null, spent: null },
      inbox: { awaitingInput: 0, open: 0 },
      ledger: { trustworthy: false, reconciledThrough: null },
    }),
  );
  mocks.getFinancialProfile.mockResolvedValue(financeEnvelope(null));
  mocks.getFinanceBudget.mockResolvedValue(financeEnvelope(null));
  mocks.getCanonicalFinanceBudgetStatus.mockResolvedValue(financeEnvelope(null));
  mocks.getFinanceInbox.mockResolvedValue(financeEnvelope([]));
  mocks.listFinanceAccounts.mockResolvedValue({
    accounts: [],
    accountSemantics: {
      trustworthy: true,
      possibleDuplicateGroups: [],
      excludedAccountIds: [],
      unresolvedOwnershipAccountIds: [],
    },
    totals: { cash: 0, debt: 0, investments: 0, netWorth: 0, otherAssets: 0 },
  });
  mocks.listFinanceGoals.mockResolvedValue(financeEnvelope([]));
  mocks.getFinanceMaintenanceHistory.mockResolvedValue({ items: [], nextCursor: null });
  mocks.listFinanceBudgetBuckets.mockResolvedValue({
    taxonomy: { buckets: [], categoryMappings: [] },
  });
  mocks.getFinanceOverview.mockResolvedValue({
    accounts: [],
    budgets: [],
    pendingSpendThisMonth: 0,
    refundCreditsThisMonth: 0,
    reviewCount: 0,
    spendingThisMonth: 0,
    transactions: [],
  });
  mocks.getFinanceOverviewForMonth.mockResolvedValue({
    accounts: [],
    budgets: [],
    pendingSpendThisMonth: 0,
    refundCreditsThisMonth: 0,
    reviewCount: 0,
    spendingThisMonth: 0,
    transactions: [],
  });
  mocks.getFinancePlaybook.mockResolvedValue({
    assessment: { blockers: [], nextActions: [], readiness: "on_track", uncertainty: [] },
    playbook: { steps: [], version: "1.0.0" },
  });
  mocks.getExecutionPolicySettings.mockResolvedValue({ reviewBypassEnabled: false, version: 1 });
  mocks.updateExecutionPolicySettings.mockResolvedValue({
    reviewBypassEnabled: false,
    version: 1,
  });
  mocks.listFinanceActionReviews.mockResolvedValue([]);
  mocks.listFinanceQuestions.mockResolvedValue([]);
  mocks.listFinanceReimbursements.mockResolvedValue({ reimbursements: [], unmatchedCredits: [] });
  mocks.getFinanceStatus.mockResolvedValue({
    details: {
      cashFlow: { projectedLowestBalance: 0, projectedLowestBalanceDate: null },
      evidence: { current: true },
      latestReview: null,
      month: { spending: 0 },
      reimbursements: { open: 0, outstanding: 0 },
    },
  });
  mocks.getFinanceWealthSummary.mockResolvedValue({
    annualIncome: 0,
    cash: 0,
    debt: 0,
    incomeBasis: "none",
    investments: 0,
    monthlyIncome: 0,
    monthlyPlanRemaining: null,
    netWorth: 0,
    observedAnnualIncome: 0,
    otherAssets: 0,
    plannedThisMonth: 0,
    statedAnnualIncome: null,
  });
  mocks.getFinanceBudgetPace.mockResolvedValue({
    asOf: "2026-07-13",
    cells: [
      {
        date: "2026-07-13",
        planned: 50,
        spent: 42.5,
        status: "ahead",
      },
    ],
    period: "week",
  });
  mocks.getFinanceLedgerHealth.mockResolvedValue({
    asOf: now,
    balanceOnlyAccounts: 0,
    candidateTransfers: 0,
    missingProvenance: 0,
    pendingTransactions: 0,
    possibleDuplicates: 0,
    staleAccounts: 0,
    unresolvedReviews: 0,
  });
  mocks.getFinanceOnboarding.mockResolvedValue({
    revision: 0,
    completedAt: null,
    existingAccess: true,
    source: { state: "usable", summary: "Existing source", recoveryHref: "/finances/accounts" },
    contextReview: "needs_review",
    questions: [],
    displayPreferences: { reviewed: false, summary: [] },
    automationChoice: null,
    manualVisibility: "auto",
    automation: {
      registrationCount: 0,
      authorizedRegistrationWithCadence: false,
      chatVerification: "pending",
      canSendChat: false,
      historyAvailable: false,
    },
  });
  mocks.getFinanceGuidedSetup.mockResolvedValue({
    accountSources: [],
    alertSummary: { open: 0, warnings: 0 },
    asOf: now,
    budgetSummary: { count: 0, month: "2026-07", planned: 0 },
    cashflowSummary: {
      financialProfileConfigured: false,
      incomeStreams: 0,
      recurringNeedsReview: 0,
      recurringObligations: 0,
    },
    guidance: {
      approvedProfile: null,
      draftNotice: null,
      draftProposal: null,
    },
    humanOnlyActions: [
      "connect_or_disconnect_source",
      "import_transactions",
      "manage_accounts",
      "manage_budgets",
      "manage_financial_profile",
      "refresh_provider_data",
      "confirm_ambiguous_transfer",
      "create_merchant_rule",
      "apply_categorization",
      "review_recurring_obligation",
      "resolve_alert",
      "manage_merchants",
      "add_manual_transaction",
    ],
    ledgerHealth: {
      asOf: now,
      balanceOnlyAccounts: 0,
      candidateTransfers: 0,
      missingProvenance: 0,
      pendingTransactions: 0,
      possibleDuplicates: 0,
      staleAccounts: 0,
      unresolvedReviews: 0,
    },
    reviewSummary: {
      count: 0,
      reasons: {
        ambiguous_merchant: 0,
        low_confidence: 0,
        one_time: 0,
        possible_duplicate: 0,
        possible_transfer: 0,
        refund_or_reversal: 0,
        unknown_merchant: 0,
      },
    },
    suggestedWorkflows: [
      {
        available: true,
        key: "capture_preferences",
        policy: "preview",
        summary: "Capture durable preferences.",
        unavailableReason: null,
      },
    ],
  });
  mocks.getDomainProfile.mockResolvedValue(null);
  mocks.getFinanceProfile.mockResolvedValue(null);
  mocks.listFinanceIncomeStreams.mockResolvedValue([]);
  mocks.listFinanceRecurringObligations.mockResolvedValue([]);
  mocks.listFinanceAlerts.mockResolvedValue([]);
  mocks.getFinanceForecast.mockResolvedValue({
    asOf: now,
    lowestProjectedBalance: 0,
    lowestProjectedDate: null,
    projectedBalanceAtNextPayday: null,
    safeToSpend: 0,
    upcomingIncome: 0,
    upcomingObligations: 0,
  });
  mocks.exportFinanceData.mockResolvedValue({
    accounts: [],
    asOf: now,
    budgets: [],
    categories: [],
    transactions: [],
  });
  mocks.getFinanceCategories.mockResolvedValue([]);
  mocks.getFinanceReviewQueue.mockResolvedValue([]);
  mocks.listFinanceTransactions.mockResolvedValue({ items: [], nextCursor: null });
  mocks.getPlaidStatus.mockResolvedValue({ available: false });
  mocks.listActivity.mockResolvedValue([
    {
      id: "1",
      action: "reminder.created",
      actorId: id,
      actorType: "agent",
      before: null,
      after: {},
      createdAt: new Date(Date.now() - 30_000).toISOString(),
      entityId: id,
      entityType: "reminder",
      requestId: "r",
    },
    {
      id: "2",
      action: "calendar_event.updated",
      actorId: id,
      actorType: "connector",
      before: {},
      after: {},
      createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
      entityId: id,
      entityType: "event",
      requestId: "r",
    },
    {
      id: "3",
      action: "calendar.created",
      actorId: id,
      actorType: "system",
      before: null,
      after: {},
      createdAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
      entityId: id,
      entityType: "calendar",
      requestId: "r",
    },
    {
      id: "4",
      action: "reminder.completed",
      actorId: id,
      actorType: "user",
      before: {},
      after: {},
      createdAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      entityId: id,
      entityType: "reminder",
      requestId: "r",
    },
  ]);
  mocks.listConnectors.mockResolvedValue([
    {
      id: secondId,
      calendarEnabled: true,
      provider: "google",
      label: "Google",
      email: "test@example.com",
      syncStatus: "idle",
      syncError: null,
      lastSyncedAt: now,
      mailEnabled: true,
    },
    {
      id: thirdId,
      calendarEnabled: true,
      provider: "google",
      label: "Broken Google",
      email: null,
      syncStatus: "error",
      syncError: "Authorization expired",
      lastSyncedAt: null,
      mailEnabled: false,
    },
    {
      id: "44444444-4444-4444-8444-444444444444",
      calendarEnabled: true,
      provider: "google",
      label: "Ready Google",
      email: "ready@example.com",
      syncStatus: "idle",
      syncError: null,
      lastSyncedAt: null,
      mailEnabled: false,
    },
  ]);
  mocks.getXBookmarkAccount.mockResolvedValue(null);
  mocks.getTextingAgentStatus.mockResolvedValue({
    enabled: false,
    scheduleId: null,
    readiness: "disabled",
    chatReady: false,
    verifiedAt: null,
    pendingCount: 0,
    routines: [],
    runs: [],
    nextRunCursor: null,
    instructions: "",
  });
  mocks.getTextingConnection.mockResolvedValue({
    consentEpoch: 0,
    country: null,
    id: null,
    maskedPhoneNumber: null,
    providerReady: true,
    senderPhoneNumber: "+18885550100",
    state: null,
    verifiedAt: null,
  });
  mocks.startTextingVerification.mockResolvedValue({
    expiresAt: "2026-07-13T12:10:00.000Z",
    id,
    maskedPhoneNumber: "••• ••• 0123",
    status: "pending",
  });
  mocks.checkTextingVerification.mockResolvedValue({
    consentEpoch: 1,
    country: "US",
    id,
    maskedPhoneNumber: "••• ••• 0123",
    providerReady: true,
    senderPhoneNumber: "+18885550100",
    state: "active",
    verifiedAt: now,
  });
  mocks.disconnectTexting.mockResolvedValue(undefined);
  mocks.getAgentConnectionGuide.mockResolvedValue({
    domains: [
      {
        domain: "mail",
        readScope: "mail:read",
        support: "executable_rules",
        writeScope: "mail:write",
      },
      {
        domain: "calendar",
        readScope: "calendar:read",
        support: "profile_and_attention",
        writeScope: "calendar:write",
      },
    ],
    mcpUrl: "https://mcp.example.com/mcp",
    skill: {
      displayName: "nohmi Guided Setup",
      installPrompt: "Install nohmi Guided Setup from https://example.com/nohmi-setup.",
      invocation: "$nohmi-setup",
      name: "nohmi-setup",
      revision: "release-0.1.0",
      setupPrompt: "Use $nohmi-setup to set up nohmi.",
      sourceUrl: "https://example.com/nohmi-setup",
      version: "0.1.0",
    },
  });
  mocks.getAssistantSetupStatus.mockResolvedValue({
    domains: [
      {
        approvedProfileStatus: null,
        approvedProfileVersion: null,
        canRead: true,
        canWrite: true,
        domain: "mail",
        pendingDraftVersion: null,
        profileStatus: null,
        profileVersion: null,
      },
    ],
  });
  mocks.getPersonalOsSetup.mockImplementation(async () => personalOsSetupFixture());
  mocks.listXBookmarkFolders.mockResolvedValue([]);
  mocks.listMailboxes.mockResolvedValue([mailbox]);
  mocks.getMailSetupContext.mockResolvedValue({
    accounts: [
      {
        accountId: secondId,
        automation: {
          failedCount: 0,
          inProgressCount: 0,
          lastCompletedAt: null,
          pendingCount: 0,
          reconciliationCount: 0,
        },
        automaticRuleExecution: true,
        email: "test@example.com",
        health: { message: null, nextSyncAt: null, recovery: null, state: "ready" },
        label: "Google",
        lastSyncAttemptAt: now,
        lastSyncedAt: now,
        mailboxes: [mailbox],
        nextSyncAt: null,
        provider: "google",
        sendCapability: "available",
        syncError: null,
        syncStatus: "idle",
      },
    ],
    automation: {
      executionLimitPerRun: 6,
      failedCount: 0,
      inProgressCount: 0,
      lastCompletedAt: null,
      oldestDueAt: null,
      pendingCount: 0,
      reconciliationCount: 0,
    },
    commitmentIntake: {
      automaticCreationEnabled: false,
      previewOnlyCount: 0,
      serverVerifiedCount: 0,
    },
    safety: {
      delayedRetentionAutomation: true,
      permanentDeletion: false,
      providerFilterCreation: false,
      spamClassification: false,
      unsubscribeAutomation: false,
    },
  });
  mocks.getMailNavigationCounts.mockResolvedValue({
    all: 4,
    unread: 2,
    starred: 1,
    snoozed: 0,
    sent: 1,
    drafts: 0,
  });
  mocks.listMailDrafts.mockResolvedValue([]);
  mocks.deleteMailDraft.mockResolvedValue(undefined);
  mocks.sendMailDraft.mockResolvedValue(undefined);
  mocks.listMailThreads.mockResolvedValue([mailThread, secondMailThread]);
  mocks.listMailMessages.mockResolvedValue([]);
  mocks.listMailRules.mockResolvedValue([]);
  mocks.getMailThread.mockResolvedValue(mailThread);
  mocks.snoozeMailThread.mockResolvedValue(undefined);
  mocks.updateMailThread.mockResolvedValue(mailThread);
  mocks.listAccessTokens.mockResolvedValue([
    {
      id,
      name: "Active agent",
      scopes: ["audit:read"],
      createdAt: now,
      expiresAt: null,
      lastUsedAt: now,
      revokedAt: null,
    },
    {
      id: secondId,
      name: "Old agent",
      scopes: ["audit:read"],
      createdAt: now,
      expiresAt: null,
      lastUsedAt: null,
      revokedAt: now,
    },
  ]);
  mocks.listInvitations.mockResolvedValue([]);
  mocks.listOAuthClients.mockResolvedValue([]);
  mocks.listAgentAccounts.mockResolvedValue({ accounts: [], connections: [] });
  mocks.listAutomationHostSchedules.mockResolvedValue([]);
  mocks.listAutomationHostConnections.mockResolvedValue([]);
  mocks.listFinanceAnswerContinuations.mockResolvedValue([]);
  mocks.listFinanceHostRuns.mockResolvedValue([]);
  mocks.listSessions.mockResolvedValue([
    {
      id,
      createdAt: now,
      expiresAt: now,
      lastSeenAt: now,
      ipAddress: "127.0.0.1",
      userAgent: "Test Browser 1.0 Extra Words",
    },
    {
      id: secondId,
      createdAt: now,
      expiresAt: now,
      lastSeenAt: now,
      ipAddress: null,
      userAgent: null,
    },
  ]);
  mocks.createReminder.mockResolvedValue(reminder);
  mocks.createTask.mockResolvedValue(task);
  mocks.createTaskList.mockResolvedValue(workTaskList);
  mocks.createTaskProject.mockResolvedValue(launchTaskProject);
  mocks.updateReminder.mockResolvedValue(reminder);
  mocks.updateTask.mockResolvedValue(task);
  mocks.updateTaskList.mockResolvedValue(workTaskList);
  mocks.updateTaskProject.mockResolvedValue(launchTaskProject);
  mocks.completeReminder.mockResolvedValue(reminder);
  mocks.completeTask.mockResolvedValue(task);
  mocks.completeTaskProject.mockResolvedValue({
    ...launchTaskProject,
    completedAt: now,
    lifecycle: "completed",
    revision: 6,
  });
  mocks.cancelTask.mockResolvedValue({ ...task, cancelledAt: now, lifecycle: "cancelled" });
  mocks.reopenTask.mockResolvedValue(task);
  mocks.trashTask.mockResolvedValue({ ...task, deletedAt: now });
  mocks.trashReminder.mockResolvedValue({ ...reminder, deletedAt: now });
  mocks.restoreTask.mockResolvedValue(task);
  mocks.cancelTaskProject.mockResolvedValue({
    ...launchTaskProject,
    cancelledAt: now,
    lifecycle: "cancelled",
  });
  mocks.archiveTaskProject.mockResolvedValue({
    ...launchTaskProject,
    archivedAt: now,
    availability: "archived",
  });
  mocks.archiveTaskList.mockResolvedValue({
    ...workTaskList,
    archivedAt: now,
    availability: "archived",
  });
  mocks.previewTaskMove.mockResolvedValue({
    destinationListId: secondId,
    destinationListRevision: 4,
    destinationProjectId: null,
    destinationProjectRevision: null,
    detachedProjectId: null,
    previewToken: "task-move-preview",
    sourceListId: id,
    sourceListRevision: 2,
    sourceProjectId: null,
    taskId: task.id,
    taskRevision: 3,
  });
  mocks.moveTask.mockResolvedValue({ ...task, listId: secondId, revision: 4 });
  mocks.previewTaskProjectMove.mockResolvedValue({
    affectedTaskCount: 3,
    destinationListId: id,
    destinationListRevision: 2,
    previewToken: "project-move-preview",
    sourceListId: secondId,
    sourceListRevision: 4,
    taskProjectId: thirdId,
    taskProjectRevision: 5,
  });
  mocks.moveTaskProject.mockResolvedValue({ ...launchTaskProject, listId: id, revision: 6 });
  mocks.deleteReminder.mockResolvedValue(undefined);
  mocks.createEvent.mockResolvedValue(event);
  mocks.createEventBlock.mockResolvedValue(event);
  mocks.updateEvent.mockResolvedValue(event);
  mocks.updateEventBlock.mockResolvedValue(event);
  mocks.deleteEvent.mockResolvedValue(undefined);
  mocks.deleteEventBlock.mockResolvedValue(event);
  mocks.createCalendar.mockResolvedValue(calendar);
  mocks.deleteCalendar.mockResolvedValue(undefined);
  mocks.setCalendarSelected.mockResolvedValue(calendar);
  mocks.getGoogleAuthorizationUrl.mockResolvedValue("/settings?google=started");
  mocks.getConnectorAuthorizationAttempt.mockResolvedValue({
    accountId: id,
    provider: "google",
    retryable: false,
    status: "connected",
  });
  mocks.getXBookmarkAuthorizationUrl.mockResolvedValue("https://x.com/i/oauth2/authorize");
  mocks.getPinterestWallpaperSettings.mockResolvedValue({
    backgroundColor: "#ffffff",
    backgroundMode: "white",
    boardUrl: "https://www.pinterest.com/example/mindset/",
    cornerRadius: 0,
    enabled: false,
    frameSpacing: 16,
    lastAppliedAt: null,
    layout: "grid",
    mosaicFit: "preserve",
    paddingBottom: 16,
    paddingEnd: 16,
    paddingLinked: true,
    paddingStart: 16,
    paddingTop: 16,
    rotationDegrees: 0,
    tileSize: 64,
  });
  mocks.listPinterestPins.mockResolvedValue([]);
  mocks.updatePinterestWallpaperSettings.mockResolvedValue({
    backgroundColor: "#ffffff",
    backgroundMode: "white",
    boardUrl: "https://www.pinterest.com/example/mindset/",
    cornerRadius: 0,
    enabled: false,
    frameSpacing: 16,
    lastAppliedAt: null,
    layout: "grid",
    mosaicFit: "preserve",
    paddingBottom: 16,
    paddingEnd: 16,
    paddingLinked: true,
    paddingStart: 16,
    paddingTop: 16,
    rotationDegrees: 0,
    tileSize: 64,
  });
  mocks.isTauri.mockReturnValue(false);
  mocks.invoke.mockImplementation((command: string) =>
    command === "preview_pinterest_wallpaper"
      ? "data:image/png;base64,dGVzdA=="
      : command === "desktop_preview_environment"
        ? {
            hasNotch: false,
            platform: "macos",
            safeArea: { bottom: 0, end: 0, start: 0, top: 24 },
            screen: { height: 900, width: 1440 },
          }
        : undefined,
  );
  mocks.openUrl.mockResolvedValue(undefined);
  mocks.setAlwaysOnTop.mockResolvedValue(undefined);
  mocks.listen.mockImplementation(async () => vi.fn());
  mocks.syncConnector.mockResolvedValue({ changed: 1, pending: false, nextSyncAt: null });
  mocks.selectXBookmarkFolder.mockResolvedValue(1);
  mocks.syncXBookmarks.mockResolvedValue(2);
  mocks.deleteXBookmarkAccount.mockResolvedValue(undefined);
  mocks.deleteConnector.mockResolvedValue(undefined);
  mocks.connectICloud.mockResolvedValue({ accountId: secondId, email: "test@icloud.com" });
  mocks.createAccessToken.mockResolvedValue({
    id,
    token: "pos_secret",
    name: "My agent",
    scopes: ["audit:read"],
    createdAt: now,
    expiresAt: null,
    lastUsedAt: null,
    revokedAt: null,
  });
  mocks.deleteAccessToken.mockResolvedValue(undefined);
  mocks.createInvitation.mockResolvedValue({
    code: "invite-code",
    createdAt: now,
    createdBy: id,
    email: "friend@example.com",
    expiresAt: "2026-07-27T12:00:00.000Z",
    id,
    redeemedAt: null,
    redeemedBy: null,
  });
  mocks.confirmEmailVerification.mockResolvedValue(user);
  mocks.validateInvitation.mockResolvedValue(true);
  mocks.requestPasswordReset.mockResolvedValue(undefined);
  mocks.resendEmailVerification.mockResolvedValue(undefined);
  mocks.resetPassword.mockResolvedValue(undefined);
  mocks.recordPinterestWallpaperApplied.mockResolvedValue(undefined);
  mocks.revokeOAuthClient.mockResolvedValue(undefined);
  mocks.revokeSession.mockResolvedValue(undefined);
  mocks.updateUser.mockResolvedValue(user);
  mocks.updateAccountSetup.mockImplementation(
    async (input: {
      action: "complete" | "dismiss" | "progress" | "preferences";
      currentStep?: string;
      selectedWorkspaces?: string[];
    }) => ({
      ...user,
      setup: {
        ...user.setup,
        ...(input.action === "preferences"
          ? { selectedWorkspaces: input.selectedWorkspaces }
          : input.action === "progress"
            ? {
                currentStep: input.currentStep,
                selectedWorkspaces: input.selectedWorkspaces ?? user.setup.selectedWorkspaces,
                status: "in_progress",
              }
            : input.action === "dismiss"
              ? { status: "dismissed" }
              : { currentStep: "ready", status: "complete" }),
      },
    }),
  );
  mocks.logout.mockResolvedValue(undefined);
}

function dragDataTransfer(persist = true): DataTransfer {
  const values = new Map<string, string>();
  return {
    dropEffect: "none",
    effectAllowed: "none",
    getData: (type: string) => values.get(type) ?? "",
    setData: (type: string, value: string) => {
      if (persist) values.set(type, value);
    },
  } as DataTransfer;
}

function financeEnvelope(data: unknown, headline = "Finance evidence loaded.") {
  return {
    data,
    schemaVersion: 1,
    outcome: "completed",
    changes: [],
    remainingWork: { count: 0, categories: [] },
    communication: { headline, optionalDetails: [], requiredDisclosures: [] },
  };
}

function completeFinancePlan(): FinanceBudgetVersion {
  return {
    id: thirdId,
    planId: secondId,
    version: 4,
    status: "proposed",
    effectiveFrom: "2026-07",
    createdAt: now,
    approvedAt: null,
    expectedResources: 2000,
    allocatedTotal: 2000,
    balanceDelta: 0,
    rationale: "Keep spending and reserves balanced.",
    assumptions: ["Income needs reconfirmation next month."],
    resources: [{ key: "income", kind: "income", amount: 2000, description: "Monthly pay" }],
    allocations: [
      { key: "living", kind: "spending", categoryId: id, amount: 1500 },
      { key: "reserve", kind: "savings", amount: 500, description: "Emergency reserve" },
    ],
  };
}

function configureFinanceWorkspace() {
  const snoozeKey = `nohmi:connection-snooze:${window.location.origin}:${user.id}`;
  sessionStorage.setItem(
    snoozeKey,
    JSON.stringify({
      ...JSON.parse(sessionStorage.getItem(snoozeKey) ?? "{}"),
      [`finance:${secondId}:reconnect`]: Date.now() + 15 * 60_000,
    }),
  );
  const transactions = [
    {
      accountId: id,
      amount: 15,
      category: null,
      categoryConfidence: null,
      createdAt: now,
      date: "2026-07-13",
      direction: "expense" as const,
      id,
      merchant: "Unfamiliar charge",
      needsReview: true,
      notes: null,
      updatedAt: now,
    },
    {
      accountId: id,
      amount: 27.5,
      category: "Dining",
      categoryConfidence: 0.95,
      createdAt: now,
      date: "2026-07-13",
      direction: "expense" as const,
      id: secondId,
      merchant: "Cafe",
      merchantId: secondId,
      needsReview: false,
      notes: null,
      updatedAt: now,
    },
    {
      accountId: id,
      amount: 100,
      category: "TRANSFER_OUT",
      categoryConfidence: 0.95,
      createdAt: now,
      date: "2026-07-12",
      direction: "income" as const,
      id: thirdId,
      merchant: "Savings transfer",
      merchantId: thirdId,
      needsReview: false,
      notes: null,
      updatedAt: now,
    },
  ];
  mocks.getFinanceOverview.mockResolvedValue({
    accounts: [
      {
        balance: 250,
        createdAt: now,
        id,
        institution: "Local Credit Union",
        lastSyncedAt: now,
        name: "Checking",
        provider: "plaid",
        status: "connected",
        updatedAt: now,
      },
      {
        balance: null,
        createdAt: now,
        id: secondId,
        institution: "Cash",
        lastSyncedAt: null,
        name: "Wallet",
        provider: "paypal",
        status: "needs_reauth",
        updatedAt: now,
      },
    ],
    budgets: [
      { category: "Dining", createdAt: now, id, limit: 100, month: "2026-07", updatedAt: now },
    ],
    reviewCount: 1,
    spendingThisMonth: 42.5,
    transactions,
  });
  mocks.getFinanceSnapshot.mockResolvedValue(
    financeEnvelope({
      asOf: now,
      cash: 250,
      debt: 50,
      investments: 100,
      netWorth: 300,
      accounts: { current: 1, needingAttention: 1 },
      budget: { activeVersionId: null, allocated: 2000, remaining: 1957.5, spent: 42.5 },
      inbox: { awaitingInput: 1, open: 1 },
      ledger: { trustworthy: true, reconciledThrough: "2026-07-12" },
    }),
  );
  mocks.getFinanceSpending.mockResolvedValue({
    snapshot: { netCents: 4250, coverage: "complete" },
    currency: { unsupported: [] },
    source: { freshness: "current" },
  });
  const proposedBudget = completeFinancePlan();
  mocks.getFinanceBudget.mockResolvedValue({
    ...financeEnvelope(proposedBudget),
    approvalReadiness: getFinanceBudgetApprovalReadiness({
      budget: proposedBudget,
      currentProfileVersionId: proposedBudget.profileVersionId ?? null,
      latestBudgetVersionId: proposedBudget.id,
    }),
  });
  mocks.getFinanceCategories.mockResolvedValue([
    { id, name: "Living expenses", slug: "living", group: "Spending", isSystem: true, color: null },
  ]);
  mocks.getFinanceInbox.mockResolvedValue({
    ...financeEnvelope([
      {
        id: secondId,
        transactionId: id,
        economicEventId: thirdId,
        evidence: {
          merchant: "Unfamiliar charge",
          questionReason: "The merchant sells several kinds of items.",
        },
        impactAmount: 15,
        reason: "category_ambiguity",
        status: "open",
        firstSeenAt: now,
        lastSeenAt: now,
        proposedResolution: null,
        reopenedFromId: null,
        resolvedAt: null,
        stableKey: "review-item",
      },
    ]),
    outcome: "user_input_required",
    remainingWork: { count: 1, categories: ["finance_inbox"] },
    communication: {
      headline: "1 transaction needs review.",
      nextQuestion: {
        id: secondId,
        answerType: "text",
        prompt: "What did this purchase represent?",
      },
      optionalDetails: [],
      requiredDisclosures: [],
    },
  });
  mocks.getFinanceTransaction.mockImplementation(async (transactionId: string) =>
    financeEnvelope({
      ...transactions.find((item) => item.id === transactionId),
      currencyCode: "USD",
    }),
  );
  mocks.listFinanceAccounts.mockImplementation(async () => ({
    accounts: (await mocks.getFinanceOverview()).accounts.map(
      (account: Record<string, unknown>) => ({
        ...account,
        currencyCode: "USD",
        includeInPlanning: true,
        kind: "cash",
        kindSource: "user",
        ownershipType: "individual",
        ownershipShare: 1,
        synchronization: {
          state: account.status === "needs_reauth" ? "blocked" : "current",
          message: null,
          nextRetryAt: null,
          lastSuccessAt: account.lastSyncedAt,
        },
      }),
    ),
    accountSemantics: {
      trustworthy: true,
      possibleDuplicateGroups: [],
      excludedAccountIds: [],
      unresolvedOwnershipAccountIds: [],
    },
    totals: { cash: 250, debt: 0, investments: 0, netWorth: 250, otherAssets: 0 },
  }));
  mocks.getFinanceOverviewForMonth.mockImplementation(() => mocks.getFinanceOverview());
  mocks.getPlaidStatus.mockResolvedValue({ available: true });
  mocks.getPlaidLinkToken.mockResolvedValue("link-token");
  mocks.importFinanceCsv.mockResolvedValue({ imported: 1, skipped: 0 });
  mocks.syncFinanceAccount.mockResolvedValue(1);
  mocks.plaidLink.ready = true;
  mocks.listFinanceTransactions.mockImplementation(
    async (query?: { cursor?: string; sortBy?: string }) => {
      if (query?.cursor) return { items: [transactions[0]], nextCursor: null };
      return {
        items:
          query?.sortBy === "amount"
            ? [...transactions].sort((left, right) => right.amount - left.amount)
            : transactions,
        nextCursor: "finance-page-2",
      };
    },
  );
}

function dropCalendarEvent(target: HTMLElement, dataTransfer: DataTransfer, clientY?: number) {
  const dropEvent = createEvent.drop(target, { dataTransfer });
  if (clientY !== undefined) Object.defineProperty(dropEvent, "clientY", { value: clientY });
  fireEvent(target, dropEvent);
}

function dragOverCalendarEvent(target: HTMLElement, dataTransfer: DataTransfer, clientY: number) {
  const dragEvent = createEvent.dragOver(target, { dataTransfer });
  Object.defineProperty(dragEvent, "clientY", { value: clientY });
  fireEvent(target, dragEvent);
}

function dragLeaveCalendarEvent(target: HTMLElement, relatedTarget: EventTarget | null) {
  const dragEvent = createEvent.dragLeave(target);
  Object.defineProperty(dragEvent, "relatedTarget", { value: relatedTarget });
  fireEvent(target, dragEvent);
}

beforeEach(() => {
  // Completed query notifications must commit React updates (including route redirects)
  // before the next assertion. Otherwise cold-page checks race unflushed app bootstrap.
  // Keep the default scheduler and assertion deadlines; only provide React's test boundary.
  notifyManager.setNotifyFunction((callback) => act(callback));
  // Test-specific `mockResolvedValueOnce` and pending promises must not leak into
  // the next rendered route. `clearAllMocks` only clears call history; it keeps
  // queued one-off implementations, which made later calendar tests render an
  // unrelated prior state instead of their documented defaults.
  vi.resetAllMocks();
  mocks.getCurrentRitual.mockResolvedValue({
    definitions: [],
    current: null,
    serverNow: new Date().toISOString(),
    syncStatus: "saved",
  });
  mocks.listAgentAccessWorkItems.mockResolvedValue({
    items: [],
    nextCursor: null,
    unavailableDomains: [],
    summary: { byDomain: {} },
  });
  mocks.listFinanceReviewHistory.mockResolvedValue({ items: [], nextCursor: null });
  mocks.getFinanceReviewHistoryItem.mockResolvedValue(null);
  const NativeDate = Date;
  class TestDate extends NativeDate {
    constructor(value?: string | number | Date) {
      super(value ?? now);
    }

    static override now() {
      return new NativeDate(now).getTime();
    }
  }
  vi.stubGlobal("Date", TestDate);
  // JSDOM has no layout visibility observer; keep real KeyMetrics/Embla composition mounted.
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
      takeRecords = () => [];
      root = null;
      rootMargin = "0px";
      thresholds = [0];
    },
  );
  vi.stubGlobal("localStorage", memoryStorage());
  vi.stubGlobal("sessionStorage", memoryStorage());
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn().mockReturnValue(true),
      matches: false,
      media: query,
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    })),
  });
  defaults();
});

afterEach(() => {
  notifyManager.setNotifyFunction((callback) => callback());
  toast.dismiss();
  vi.unstubAllGlobals();
});

describe("Personal OS web app", () => {
  it("reads the due ritual only for the Today card, in the browser and the desktop app", async () => {
    mocks.isTauri.mockReturnValue(true);
    const view = setup("/settings?page=profile");
    await waitFor(() => expect(mocks.getMe).toHaveBeenCalled());
    // Nothing floats on the web: pages other than Today never read or show a ritual.
    expect(mocks.getCurrentRitual).not.toHaveBeenCalled();
    view.unmount();
    setup("/today");
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    await waitFor(() => expect(mocks.getCurrentRitual).toHaveBeenCalled());
  });
  it("puts a due ritual card first in the real Today layout", async () => {
    const now = Date.now();
    const definition = {
      id: "morning",
      owner: "today" as const,
      template: "morning" as const,
      title: "Good morning",
      enabled: true,
      trigger: "schedule" as const,
      eventKind: null,
      time: "06:00",
      windowEnds: "next_ritual" as const,
      notify: true,
      liveActivity: true,
      timeZone: "UTC",
      revision: 1,
      enabledAt: new Date(now - 86400000).toISOString(),
      steps: [{ id: "water", label: "Drink water", kind: "checkbox" as const }],
    };
    mocks.getCurrentRitual.mockResolvedValue({
      definitions: [definition],
      current: {
        id: "today",
        ritualId: "morning",
        definitionRevision: 1,
        scheduledLocalDate: new Date(now).toISOString().slice(0, 10),
        timeZone: "UTC",
        dueAt: new Date(now - 1000).toISOString(),
        expiresAt: new Date(now + 3600000).toISOString(),
        definition,
        status: "pending",
        revision: 1,
        settledAt: null,
        responses: [],
        actions: [],
      },
      serverNow: new Date(now).toISOString(),
      streakCount: 2,
      syncStatus: "saved",
    });
    setup("/today");
    const card = await screen.findByRole("region", { name: "Good morning" });
    const layout = card.parentElement!;
    expect(layout).toHaveAttribute("data-page", "today");
    // The card is the first content on Today (after the page's own feedback slot, if any).
    const contentBefore = Array.from(layout.children)
      .slice(0, Array.from(layout.children).indexOf(card))
      .filter((child) => child.textContent?.trim());
    expect(contentBefore).toEqual([]);
    expect(
      card.compareDocumentPosition(screen.getByRole("region", { name: "Today's calendar" })),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("keeps the landing page on screen while the session check is still running", () => {
    mocks.getMe.mockReturnValue(new Promise(() => {}));
    setup("/");
    expect(
      screen.getByRole("heading", { name: "a little less to keep in your head." }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Opening nohmi")).not.toBeInTheDocument();
  });
  it("renders the public landing page for a visitor after checking their session", async () => {
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    setup("/");
    expect(
      await screen.findByRole("heading", { name: "a little less to keep in your head." }),
    ).toBeInTheDocument();
    expect(mocks.getMe).toHaveBeenCalled();
    expect(mocks.getCurrentRitual).not.toHaveBeenCalled();
    expect(
      within(screen.getByRole("navigation", { name: "product navigation" })).getByRole("link", {
        name: "sign in",
      }),
    ).toHaveAttribute("href", "/login");
    expect(screen.getAllByRole("link", { name: "use invite code" })[0]).toHaveAttribute(
      "href",
      "/signup",
    );
  });

  it.each([
    "/",
    "/login",
    "/signup",
    "/forgot-password",
  ])("redirects an already authenticated visitor from %s to Today", async (path) => {
    const view = setup(path);
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    expect(view.location.value).toBe("/today");
  });

  it("opens sign-up directly and keeps auth mode in the URL", async () => {
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    const browser = userEvent.setup();
    const view = setup("/signup");
    expect(await screen.findByLabelText("Confirm password")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Already have an account? Sign in" }));
    await waitFor(() => expect(view.location.value).toBe("/login"));
    expect(await screen.findByRole("heading", { name: "Login" })).toBeInTheDocument();
    expect(mocks.getCurrentRitual).not.toHaveBeenCalled();
  });

  it("returns to a protected destination after routed login", async () => {
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    mocks.login.mockResolvedValue(user);
    const browser = userEvent.setup();
    const view = setup("/settings?page=security");
    await screen.findByRole("heading", { name: "Login" });
    expect(view.location.value).toBe("/login?next=%2Fsettings%3Fpage%3Dsecurity");
    await browser.type(screen.getByLabelText("Email"), "test@example.com");
    await browser.type(screen.getByLabelText("Password", { exact: true }), "LocalTestOnly123!");
    await browser.click(screen.getByRole("button", { name: "Log in" }));
    await waitFor(() => expect(view.location.value).toBe("/settings?page=security"));
  });
  it("normalizes a signed-out legacy deep link into the sign-in return target", async () => {
    // NOH-156: the gate writes `/login?next=` through the shared contract, so a legacy Settings
    // key returns to its canonical page instead of the written form.
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    const view = setup("/settings?section=security#sessions");
    await screen.findByRole("heading", { name: "Login" });
    expect(view.location.value).toBe("/login?next=%2Fsettings%3Fpage%3Dsecurity%23sessions");
  });

  it("drops an external sign-in return target and returns to Today", async () => {
    mocks.login.mockResolvedValue(user);
    const view = setup(`/login?${new URLSearchParams({ next: "//evil.example/today" })}`);
    await waitFor(() => expect(view.location.value).toBe("/today"));
  });

  it("recovers an invalid signed-in link to its family with one Sonner notice", async () => {
    const view = setup("/tasks?task=not-an-id");
    await waitFor(() => expect(view.location.value).toBe("/tasks"));
    const notice = await screen.findByText("This link can’t be opened in nohmi.");
    expect(notice.closest("[data-sonner-toast]")).not.toBeNull();
    expect(screen.getAllByText("This link can’t be opened in nohmi.")).toHaveLength(1);
  });

  it("shows link-opening failures on the standalone downloads route", async () => {
    mocks.getDesktopRelease.mockResolvedValue({
      status: "available",
      release: {
        version: "0.2.0",
        publishedAt: now,
        notes: "",
        releaseUrl: "https://github.com/coopersully/personal-os/releases/tag/v0.2.0",
        installers: [],
      },
    });
    setup("/downloads");
    const link = await screen.findByRole("link", { name: "View release on GitHub" });
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    mocks.openUrl.mockRejectedValueOnce(new Error("No browser available"));
    fireEvent.click(link);
    expect(await screen.findByText("Could not open the download in your browser")).toBeVisible();
  });

  it("lays out transitive overlaps in stable columns and preserves repeated DST hours", () => {
    const timelineEvent = { ...event, conferenceUrl: null };
    const overlappingEvents = [
      {
        ...timelineEvent,
        endsAt: "2026-07-13T11:00:00.000Z",
        startsAt: "2026-07-13T09:00:00.000Z",
      },
      {
        ...timelineEvent,
        endsAt: "2026-07-13T12:00:00.000Z",
        id: secondId,
        startsAt: "2026-07-13T10:00:00.000Z",
      },
      {
        ...timelineEvent,
        endsAt: "2026-07-13T13:00:00.000Z",
        id: thirdId,
        startsAt: "2026-07-13T11:00:00.000Z",
      },
    ];
    const layouts = positionTimelineEvents(
      overlappingEvents,
      { day: 13, month: 7, year: 2026 },
      "UTC",
    );
    expect(layouts.map(({ column, columns }) => ({ column, columns }))).toEqual([
      { column: 0, columns: 2 },
      { column: 1, columns: 2 },
      { column: 0, columns: 2 },
    ]);
    const simultaneous = positionTimelineEvents(
      overlappingEvents.map((event, index) =>
        index === 1 ? { ...event, startsAt: "2026-07-13T09:00:00.000Z" } : event,
      ),
      { day: 13, month: 7, year: 2026 },
      "UTC",
    );
    expect(simultaneous.map(({ column, columns }) => ({ column, columns }))).toEqual([
      { column: 0, columns: 2 },
      { column: 1, columns: 2 },
      { column: 0, columns: 2 },
    ]);

    const [fallbackHour] = positionTimelineEvents(
      [
        {
          ...timelineEvent,
          endsAt: "2026-11-01T06:30:00.000Z",
          startsAt: "2026-11-01T05:30:00.000Z",
        },
      ],
      { day: 1, month: 11, year: 2026 },
      "America/New_York",
    );
    if (!fallbackHour) throw new Error("Expected the fallback-hour event to be positioned.");
    expect(fallbackHour.endMinute - fallbackHour.startMinute).toBe(60);
    expect(
      formatTimelineTimeRange(
        {
          ...timelineEvent,
          endsAt: "2026-11-01T06:30:00.000Z",
          startsAt: "2026-11-01T05:30:00.000Z",
        },
        "America/New_York",
      ),
    ).toBe("1:30 AM EDT–1:30 AM EST");
  });

  it("shows device conditions in Today without duplicating controls in the header", async () => {
    const getCurrentPosition = vi.fn((success: PositionCallback) =>
      success({ coords: { latitude: 40.7, longitude: -74 } } as GeolocationPosition),
    );
    const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      mocks.getWeather.mockResolvedValueOnce({
        alerts: [
          { kind: "rain", label: "Rain now" },
          { kind: "air_quality", label: "Air quality: sensitive groups" },
        ],
        condition: "Rain",
        location: {
          city: "New York",
          coordinates: { latitude: 40.7, longitude: -74 },
          country: "United States",
          label: "New York, New York, United States",
          mapUrl: "https://www.openstreetmap.org/?mlat=40.7&mlon=-74#map=12/40.7/-74",
          region: "New York",
          shortLabel: "NYC",
          source: "device",
        },
        observedAt: "2026-07-13T11:57:00.000Z",
        temperatureF: 72,
        usAqi: 125,
      });

      const view = setup();
      expect(await screen.findByText("72°")).toBeInTheDocument();
      expect(screen.getByText("3min ago")).toBeInTheDocument();
      expect(screen.getByText("Sensitive groups")).toBeInTheDocument();
      expect(screen.getByText("NYC")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Rain, 72°F" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Weather location: NYC" })).toBeNull();
      expect(getCurrentPosition).toHaveBeenCalledWith(
        expect.any(Function),
        expect.any(Function),
        expect.objectContaining({ maximumAge: 5 * 60_000 }),
      );
      expect(mocks.getWeather).toHaveBeenCalledWith({ latitude: 40.7, longitude: -74 });
      view.unmount();
    } finally {
      if (originalGeolocation) Object.defineProperty(navigator, "geolocation", originalGeolocation);
      else Reflect.deleteProperty(navigator, "geolocation");
    }
  });

  it.each([
    "ready",
    "denied",
    "pending",
  ] as const)("reuses %s device location across Today visits", async (result) => {
    let resolveLocation: PositionCallback | undefined;
    const getCurrentPosition = vi.fn(
      (success: PositionCallback, failure: PositionErrorCallback) => {
        resolveLocation = success;
        if (result === "ready")
          success({ coords: { latitude: 40.7, longitude: -74 } } as GeolocationPosition);
        if (result === "denied") failure({ code: 1 } as GeolocationPositionError);
      },
    );
    const original = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      const view = setup();
      const browser = userEvent.setup();
      await screen.findByRole("heading", { name: "up next" });
      expect(getCurrentPosition).toHaveBeenCalledTimes(1);
      await browser.click(screen.getByRole("link", { name: "Mail" }));
      if (result === "pending") {
        act(() =>
          resolveLocation?.({ coords: { latitude: 40.7, longitude: -74 } } as GeolocationPosition),
        );
      }
      await browser.click(screen.getByRole("link", { name: "Today at a Glance" }));
      await screen.findByRole("heading", { name: "up next" });
      expect(getCurrentPosition).toHaveBeenCalledTimes(1);
      if (result !== "denied")
        expect(mocks.getWeather).toHaveBeenCalledWith({ latitude: 40.7, longitude: -74 });
      view.unmount();
    } finally {
      if (original) Object.defineProperty(navigator, "geolocation", original);
      else Reflect.deleteProperty(navigator, "geolocation");
    }
  });

  it("does not request device location outside the Today workspace", () => {
    const getCurrentPosition = vi.fn();
    const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      const view = setup("/mail");
      expect(getCurrentPosition).not.toHaveBeenCalled();
      view.unmount();
    } finally {
      if (originalGeolocation) Object.defineProperty(navigator, "geolocation", originalGeolocation);
      else Reflect.deleteProperty(navigator, "geolocation");
    }
  });

  it("keeps Today usable when device location is denied", async () => {
    const getCurrentPosition = vi.fn((_success: PositionCallback, failure: PositionErrorCallback) =>
      failure({} as GeolocationPositionError),
    );
    const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      const view = setup("/today");
      await screen.findByRole("heading", { name: "up next" });
      expect(getCurrentPosition).toHaveBeenCalled();
      view.unmount();
    } finally {
      if (originalGeolocation) Object.defineProperty(navigator, "geolocation", originalGeolocation);
      else Reflect.deleteProperty(navigator, "geolocation");
    }
  });

  it("reports calm home-location conditions and an unavailable air-quality reading", async () => {
    const getCurrentPosition = vi.fn((_success: PositionCallback, failure: PositionErrorCallback) =>
      failure({} as GeolocationPositionError),
    );
    const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      mocks.getMe.mockResolvedValue({
        ...user,
        homeLocation: {
          coordinates: { latitude: 40.7, longitude: -74 },
          label: "New York, New York, United States",
          timezone: "America/New_York",
        },
      });
      mocks.getWeather.mockResolvedValue({
        alerts: [],
        condition: "Clear",
        location: {
          city: "New York",
          coordinates: { latitude: 40.7, longitude: -74 },
          country: "United States",
          label: "New York, New York, United States",
          mapUrl: "https://www.openstreetmap.org/?mlat=40.7&mlon=-74#map=12/40.7/-74",
          region: "New York",
          shortLabel: "NYC",
          source: "home",
        },
        observedAt: now,
        temperatureF: 68,
        usAqi: null,
      });
      const view = setup("/today");
      expect(await screen.findByText("68°")).toBeInTheDocument();
      expect(screen.getByText("Unavailable")).toBeInTheDocument();
      expect(screen.queryByText(/Air quality:/)).not.toBeInTheDocument();
      expect(screen.getByText("NYC")).toBeInTheDocument();
      view.unmount();
    } finally {
      if (originalGeolocation) Object.defineProperty(navigator, "geolocation", originalGeolocation);
      else Reflect.deleteProperty(navigator, "geolocation");
    }
  });

  it("chooses weather presentation for morning, daytime, and evening observations", async () => {
    mocks.getMe.mockResolvedValue({
      ...user,
      homeLocation: {
        coordinates: { latitude: 40.7, longitude: -74 },
        label: "New York, New York, United States",
        timezone: "America/New_York",
      },
    });
    for (const observedAt of [
      "2026-08-15T12:00:00.000Z",
      "2026-08-15T16:00:00.000Z",
      "2026-08-15T23:00:00.000Z",
    ]) {
      mocks.getWeather.mockResolvedValueOnce({
        alerts: [],
        condition: "Clear",
        location: {
          city: "New York",
          coordinates: { latitude: 40.7, longitude: -74 },
          country: "United States",
          label: "New York, New York, United States",
          mapUrl: "https://www.openstreetmap.org/",
          region: "New York",
          shortLabel: "NYC",
          source: "home",
        },
        observedAt,
        temperatureF: 68,
        usAqi: null,
      });
      const view = setup("/today");
      expect(await screen.findByText("68°")).toBeInTheDocument();
      view.unmount();
    }
  });

  it("keeps responsive workspaces usable without matchMedia", async () => {
    Object.defineProperty(window, "matchMedia", { configurable: true, value: undefined });
    const view = setup("/calendar");
    expect(await screen.findByRole("heading", { name: "Calendar" })).toBeInTheDocument();
    view.unmount();
  });

  it("states honestly why conditions are missing instead of inventing them", async () => {
    const getCurrentPosition = vi.fn((_success: PositionCallback, failure: PositionErrorCallback) =>
      failure({} as GeolocationPositionError),
    );
    const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      // No device permission and no saved location: say what would fix it.
      const withoutLocation = setup("/today");
      expect(
        await screen.findByText(
          "Allow device location or add a saved location in Account settings.",
        ),
      ).toBeInTheDocument();
      withoutLocation.unmount();

      // A saved location that cannot be read reports the failure rather than
      // presenting a stale or invented reading.
      mocks.getMe.mockResolvedValue({
        ...user,
        homeLocation: {
          coordinates: { latitude: 40.7, longitude: -74 },
          label: "New York, New York, United States",
          timezone: "America/New_York",
        },
      });
      mocks.getWeather.mockRejectedValue(new Error("Weather unavailable"));
      setup("/today");
      expect(
        await screen.findByText("Conditions are temporarily unavailable."),
      ).toBeInTheDocument();
    } finally {
      if (originalGeolocation) Object.defineProperty(navigator, "geolocation", originalGeolocation);
      else Reflect.deleteProperty(navigator, "geolocation");
    }
  });

  it("keeps obsolete account controls out of the mobile workspace menu", async () => {
    mocks.getMe.mockResolvedValue({ ...user, displayName: "   " });
    const view = setup("/settings?page=profile");

    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    expect(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Settings",
      }),
    ).toHaveAttribute("aria-current", "page");
    expect(within(sidebar).queryByRole("button", { name: "Account menu" })).not.toBeInTheDocument();
    view.unmount();

    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: true,
        media: "(max-width: 900px)",
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      }),
    });
    const browser = userEvent.setup();
    setup("/settings?page=profile");

    await screen.findByRole("navigation", { name: "Workspace sections" });
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace sections" })).getByRole("link", {
        name: "account",
      }),
    );
    expect(screen.queryByRole("button", { name: "test account" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "account" })).toBeInTheDocument();
  });

  it("supports failed login, registration, and authentication errors", async () => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    mocks.login.mockRejectedValueOnce(new Error("Wrong password"));
    mocks.register.mockResolvedValue(user);
    setup();
    const browser = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "Login" })).toBeInTheDocument();
    await browser.type(screen.getByLabelText("Email"), "test@example.com");
    await browser.type(screen.getByLabelText("Password"), "wrong-password");
    await browser.click(screen.getByRole("button", { name: "Log in" }));
    expect(
      await screen.findByText(/Couldn’t confirm whether we could sign in/),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Have an invite? Create an account" }));
    await browser.click(screen.getByRole("button", { name: "Already have an account? Sign in" }));
    await browser.click(screen.getByRole("button", { name: "Have an invite? Create an account" }));
    const inviteCode = screen.getByLabelText("Invite code");
    const displayName = screen.getByLabelText("Name");
    expect(inviteCode).toBeRequired();
    expect(inviteCode.compareDocumentPosition(displayName) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    await browser.type(inviteCode, "ABCD2345");
    expect(mocks.validateInvitation).not.toHaveBeenCalled();
    await browser.type(displayName, "Test User");
    expect(await screen.findByText("Invitation accepted.")).toBeInTheDocument();
    await browser.clear(screen.getByLabelText("Password"));
    await browser.type(screen.getByLabelText("Password"), "LocalTestOnly123!");
    await browser.type(screen.getByLabelText("Confirm password"), "LocalTestOnly123!");
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    expect(mocks.register).toHaveBeenCalledWith(
      expect.objectContaining({
        displayName: "Test User",
        email: "test@example.com",
        inviteCode: "ABCD2345",
      }),
    );
  }, 15_000);

  it("opens setup immediately for a new account and lets the user exit into Today", async () => {
    const newUser = {
      ...user,
      emailVerified: false,
      setup: {
        completedAt: null,
        currentStep: "welcome" as const,
        dismissedAt: null,
        selectedWorkspaces: ["calendar", "tasks", "mail", "finances"] as const,
        startedAt: null,
        status: "not_started" as const,
      },
    };
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    mocks.register.mockResolvedValue(newUser);
    mocks.updateAccountSetup.mockResolvedValue({
      ...newUser,
      setup: { ...newUser.setup, dismissedAt: now, status: "dismissed" },
    });
    setup();
    const browser = userEvent.setup();
    await browser.click(
      await screen.findByRole("button", { name: "Have an invite? Create an account" }),
    );
    await browser.type(screen.getByLabelText("Invite code"), "ABCD2345");
    await browser.type(screen.getByLabelText("Name"), "Test User");
    expect(await screen.findByText("Invitation accepted.")).toBeInTheDocument();
    await browser.type(screen.getByLabelText("Email"), "new@example.com");
    await browser.type(screen.getByLabelText("Password"), "LocalTestOnly123!");
    await browser.type(screen.getByLabelText("Confirm password"), "LocalTestOnly123!");
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("heading", { name: "Hi, Test." })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "exit setup" }));
    await waitFor(() =>
      expect(mocks.updateAccountSetup).toHaveBeenCalledWith(
        { action: "dismiss" },
        expect.anything(),
      ),
    );
  });

  it("waits for invitation validation without prematurely reporting a field error", async () => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    let finish: ((valid: boolean) => void) | undefined;
    mocks.validateInvitation.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    setup();
    const browser = userEvent.setup();
    await browser.click(
      await screen.findByRole("button", { name: "Have an invite? Create an account" }),
    );
    const inviteCode = screen.getByLabelText("Invite code");
    await browser.type(inviteCode, "ABCD2345");
    await browser.click(screen.getByLabelText("Name"));
    expect(await screen.findByText("Checking invitation…")).toBeInTheDocument();
    expect(inviteCode).not.toHaveAttribute("aria-invalid", "true");
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    expect(inviteCode).not.toHaveAttribute("aria-invalid", "true");
    expect(mocks.register).not.toHaveBeenCalled();
    finish?.(false);
    expect(await screen.findByText("This invitation is invalid or expired.")).toBeInTheDocument();
    expect(screen.getAllByText("This invitation is invalid or expired.")).toHaveLength(1);
    expect(inviteCode).toHaveAttribute("aria-invalid", "true");
  });

  it("rejects an invalid invitation on blur before account creation can proceed", async () => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    mocks.validateInvitation.mockResolvedValueOnce(false);
    setup();
    const browser = userEvent.setup();

    await browser.click(
      await screen.findByRole("button", { name: "Have an invite? Create an account" }),
    );
    const inviteCode = screen.getByLabelText("Invite code");
    await browser.type(inviteCode, "BAD12345");
    expect(mocks.validateInvitation).not.toHaveBeenCalled();
    await browser.click(screen.getByLabelText("Name"));

    expect(await screen.findByText("This invitation is invalid or expired.")).toBeInTheDocument();
    expect(screen.getAllByText("This invitation is invalid or expired.")).toHaveLength(1);
    expect(mocks.validateInvitation).toHaveBeenCalledWith({ inviteCode: "BAD12345" });
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByLabelText("Invite code")).toHaveAttribute("aria-invalid", "true");
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it("resumes saved setup progress and can finish a local-only workspace quickly", async () => {
    const setupUser: User = {
      ...user,
      setup: {
        completedAt: null,
        currentStep: "workspaces" as const,
        dismissedAt: null,
        selectedWorkspaces: ["tasks"] as const,
        startedAt: now,
        status: "in_progress" as const,
      },
    };
    mocks.getMe.mockResolvedValue(setupUser);
    mocks.updateAccountSetup
      .mockResolvedValueOnce({
        ...setupUser,
        setup: { ...setupUser.setup, currentStep: "ready", status: "in_progress" },
      })
      .mockResolvedValueOnce({
        ...setupUser,
        setup: {
          ...setupUser.setup,
          completedAt: now,
          currentStep: "ready",
          status: "complete",
        },
      });
    setup("/today");
    const browser = userEvent.setup();
    expect(
      await screen.findByRole("heading", { name: "What should nohmi help with?" }),
    ).toHaveFocus();
    expect(screen.getByLabelText("Tasks")).toBeChecked();
    expect(screen.getByLabelText("Calendar")).not.toBeChecked();
    await browser.tab();
    expect(screen.getByLabelText("Calendar")).toHaveFocus();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Your workspace is ready." })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "open today" }));
    await waitFor(() => {
      expect(mocks.updateAccountSetup).toHaveBeenNthCalledWith(
        1,
        {
          action: "progress",
          currentStep: "ready",
          selectedWorkspaces: ["tasks"],
        },
        expect.anything(),
      );
      expect(mocks.updateAccountSetup).toHaveBeenNthCalledWith(
        2,
        { action: "complete" },
        expect.anything(),
      );
    });
  });

  it("completes setup before handing a ready account to agent access", async () => {
    const setupUser: User = {
      ...user,
      setup: {
        completedAt: null,
        currentStep: "ready" as const,
        dismissedAt: null,
        selectedWorkspaces: ["mail"] as const,
        startedAt: now,
        status: "in_progress" as const,
      },
    };
    let setupState = setupUser.setup;
    mocks.getMe.mockImplementation(async () => ({ ...setupUser, setup: setupState }));
    mocks.updateAccountSetup.mockImplementation(async () => {
      setupState = { ...setupState, completedAt: now, status: "complete" };
      return { ...setupUser, setup: setupState };
    });
    setup("/setup");
    const browser = userEvent.setup();

    expect(
      await screen.findByRole("heading", { name: "Your workspace is ready." }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "connect an agent" }));

    await waitFor(() =>
      expect(mocks.updateAccountSetup).toHaveBeenCalledWith(
        { action: "complete" },
        expect.anything(),
      ),
    );
    expect(
      await screen.findByRole(
        "heading",
        { name: "Connected Agents", level: 1 },
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();
  });

  it("agent access previews canonical open Tasks", async () => {
    const guide = await mocks.getAgentConnectionGuide();
    mocks.getAgentConnectionGuide.mockResolvedValue({
      ...guide,
      domains: [
        ...guide.domains,
        {
          domain: "tasks",
          readScope: "tasks:read",
          support: "profile_and_attention",
          writeScope: "tasks:write",
        },
      ],
    });
    const setupStatus = await mocks.getAssistantSetupStatus();
    mocks.getAssistantSetupStatus.mockResolvedValue({
      ...setupStatus,
      domains: [
        ...setupStatus.domains,
        {
          approvedProfileStatus: null,
          approvedProfileVersion: null,
          canRead: true,
          canWrite: true,
          domain: "tasks",
          pendingDraftVersion: null,
          profileStatus: null,
          profileVersion: null,
        },
      ],
    });
    mocks.listTasks.mockResolvedValue({ items: [task], nextCursor: null });
    setup("/settings?page=tasks");
    const browser = userEvent.setup();

    await userEvent.click(await screen.findByRole("button", { name: "Setup details" }));
    expect(await screen.findByText("Tasks readiness")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Review checks" }));
    await browser.click(screen.getByRole("button", { name: /Show \d+ completed checks?/ }));
    expect(await screen.findByText("1 open Task in nohmi.")).toBeInTheDocument();
    expect(mocks.listTasks).toHaveBeenCalledWith({ lifecycle: "open", limit: 100 });
  });

  it("uses the real provider flows while progressing through full setup", async () => {
    const setupUser: User = {
      ...user,
      setup: {
        completedAt: null,
        currentStep: "google" as const,
        dismissedAt: null,
        selectedWorkspaces: ["calendar", "tasks", "mail", "finances"],
        startedAt: now,
        status: "in_progress" as const,
      },
    };
    let setupState = setupUser.setup;
    configureFinanceWorkspace();
    mocks.getMe.mockImplementation(async () => ({ ...setupUser, setup: setupState }));
    mocks.isTauri.mockReturnValue(true);
    mocks.listConnectors.mockReset().mockResolvedValue([
      {
        calendarEnabled: true,
        email: "test@example.com",
        id: secondId,
        label: "Google",
        lastSyncedAt: now,
        mailEnabled: true,
        provider: "google",
        syncError: null,
        syncStatus: "idle",
      },
    ]);
    mocks.updateAccountSetup.mockImplementation(async (input: UpdateAccountSetupInput) => {
      setupState =
        input.action === "progress"
          ? {
              ...setupState,
              currentStep: input.currentStep ?? setupState.currentStep,
              selectedWorkspaces: input.selectedWorkspaces ?? setupState.selectedWorkspaces,
              status: "in_progress",
            }
          : input.action === "complete"
            ? { ...setupState, completedAt: now, currentStep: "ready", status: "complete" }
            : { ...setupState, dismissedAt: now, status: "dismissed" };
      return { ...setupUser, setup: setupState };
    });

    setup("/setup");
    const browser = userEvent.setup();
    expect(
      await screen.findByRole("heading", { name: "Connect your Google accounts" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Google · test@example.com")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Back" }));
    expect(
      await screen.findByRole("heading", { name: "What should nohmi help with?" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByLabelText("Calendar"));
    expect(screen.getByLabelText("Calendar")).not.toBeChecked();
    await browser.click(screen.getByLabelText("Calendar"));
    expect(screen.getByLabelText("Calendar")).toBeChecked();
    await browser.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("heading", { name: "Hi, Test." })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.click(await screen.findByRole("button", { name: "Continue" }));
    expect(
      await screen.findByRole("heading", { name: "Connect your Google accounts" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Add another Google account" }));
    await browser.click(screen.getByLabelText("Mail"));
    await browser.click(screen.getByLabelText("Mail"));
    await browser.click(await screen.findByRole("button", { name: "Connect Google" }));
    await waitFor(() =>
      expect(mocks.getGoogleAuthorizationUrl).toHaveBeenCalledWith({
        returnTo: "/setup",
        services: ["calendar", "mail"],
      }),
    );
    expect(mocks.openUrl).toHaveBeenCalledWith("/settings?google=started");
    await browser.click(screen.getByRole("button", { name: "Cancel" }));

    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      await screen.findByRole("heading", { name: "Connect your Apple accounts" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Add an Apple account" }));
    expect(screen.getByLabelText("Apple Account email")).toHaveAttribute("autocomplete", "off");
    expect(screen.getByLabelText("Apple Account email")).toHaveValue("");
    expect(screen.getByLabelText("App-specific password")).toHaveAttribute(
      "autocomplete",
      "new-password",
    );
    expect(screen.getByLabelText("App-specific password")).toHaveValue("");
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    await browser.click(screen.getByRole("button", { name: "Back" }));
    expect(
      await screen.findByRole("heading", { name: "Connect your Google accounts" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      await screen.findByRole("heading", { name: "Connect your Apple accounts" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Add an Apple account" }));
    await browser.type(screen.getByLabelText("Apple Account email"), "person@icloud.com");
    await browser.type(screen.getByLabelText("App-specific password"), fakeAppleAppPassword);
    await browser.click(screen.getByRole("button", { name: "Connect Apple" }));
    await waitFor(() =>
      expect(mocks.connectICloud).toHaveBeenCalledWith({
        appSpecificPassword: fakeAppleAppPassword,
        calendar: true,
        email: "person@icloud.com",
        mail: true,
      }),
    );
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.click(screen.getByRole("button", { name: "Continue without Apple" }));

    expect(
      await screen.findByRole("heading", { name: "Connect the accounts you track" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Back" }));
    expect(
      await screen.findByRole("heading", { name: "Connect your Apple accounts" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.click(screen.getByRole("button", { name: "Continue without Apple" }));
    expect(
      await screen.findByRole("heading", { name: "Connect the accounts you track" }),
    ).toBeInTheDocument();
    await browser.click(
      screen.getByRole("button", { name: /Add (another institution|a financial institution)/ }),
    );
    await browser.click(screen.getByRole("button", { name: "Connect with Plaid" }));
    await waitFor(() => expect(mocks.getPlaidLinkToken).toHaveBeenCalled());
    await waitFor(() => expect(mocks.plaidLink.open).toHaveBeenCalled());
    mocks.plaidLink.onSuccess?.("setup-public-token");
    await waitFor(() =>
      expect(mocks.exchangePlaidToken).toHaveBeenCalledWith({
        institution: null,
        metadata: { institutionId: null, accounts: [] },
        publicToken: "setup-public-token",
      }),
    );
    await browser.click(screen.getByRole("button", { name: "Continue" }));

    expect(
      await screen.findByRole("heading", { name: "Your workspace is ready." }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Back" }));
    expect(
      await screen.findByRole("heading", { name: "Connect the accounts you track" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    const openToday = screen.getByRole("button", { name: "open today" });
    await waitFor(() => expect(openToday).toBeEnabled());
    await browser.click(openToday);
    await waitFor(() =>
      expect(mocks.updateAccountSetup).toHaveBeenLastCalledWith(
        { action: "complete" },
        expect.anything(),
      ),
    );
    expect(
      await screen.findByRole("heading", { name: "up next" }, { timeout: 5_000 }),
    ).toBeInTheDocument();
  }, 15_000);

  it("keeps setup verification and connection failures recoverable", async () => {
    const setupUser: User = {
      ...user,
      emailVerified: false,
      setup: {
        completedAt: null,
        currentStep: "google",
        dismissedAt: null,
        selectedWorkspaces: ["calendar", "mail"],
        startedAt: now,
        status: "in_progress",
      },
    };
    mocks.getMe.mockResolvedValue(setupUser);
    mocks.listConnectors.mockResolvedValue([]);
    const verification = setup("/setup");
    const browser = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "Verify your email" })).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Connect your Google accounts" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Calendar")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Send another email" }));
    await waitFor(() => expect(mocks.resendEmailVerification).toHaveBeenCalled());
    await findToast("Email sent");
    expectNoInlineResult(/Email sent/);
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await findToast("Still waiting for verification");
    await findToast("Open the link in your inbox, then check again.");
    expectNoInlineResult(/Still waiting for verification/);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // The same check reports loading, then a failed request, in Sonner.
    let failCheck!: (error: Error) => void;
    mocks.getMe.mockReturnValueOnce(
      new Promise<User>((_, reject) => {
        failCheck = reject;
      }),
    );
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await findToast("Checking your email…");
    failCheck(new Error("offline"));
    await findToast("Couldn’t check email verification. Try again.");
    expectNoInlineResult(/check email verification/);
    expect(
      screen.queryByRole("heading", { name: "Connect your Google accounts" }),
    ).not.toBeInTheDocument();
    verification.unmount();

    const verifiedUser = { ...setupUser, emailVerified: true };
    mocks.getMe.mockReset().mockResolvedValueOnce(setupUser).mockResolvedValueOnce(verifiedUser);
    mocks.updateAccountSetup.mockResolvedValueOnce({
      ...verifiedUser,
      setup: { ...verifiedUser.setup, currentStep: "google" },
    });
    const verifiedGate = setup("/setup");
    await browser.click(
      await screen.findByRole("button", {
        name: "Continue",
      }),
    );
    expect(
      await screen.findByRole("heading", { name: "Connect your Google accounts" }),
    ).toBeInTheDocument();
    expect(mocks.updateAccountSetup).toHaveBeenCalledWith(
      {
        action: "progress",
        currentStep: "google",
        selectedWorkspaces: ["calendar", "mail"],
      },
      expect.anything(),
    );
    verifiedGate.unmount();

    mocks.getMe.mockResolvedValue({
      ...verifiedUser,
      setup: { ...verifiedUser.setup, currentStep: "verify_email" },
    });
    const verifiedResume = setup("/setup");
    expect(
      await screen.findByRole("heading", { name: "Connect your Google accounts" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Verify your email" })).not.toBeInTheDocument();
    verifiedResume.unmount();

    mocks.getMe.mockResolvedValue({ ...setupUser, emailVerified: true });
    mocks.getGoogleAuthorizationUrl.mockRejectedValueOnce(new Error("Google unavailable"));
    const google = setup("/setup");
    expect(
      await screen.findByRole("heading", { name: "Connect your Google accounts" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Add a Google account" }));
    await browser.click(screen.getByLabelText("Calendar"));
    await browser.click(screen.getByLabelText("Mail"));
    expect(screen.getByRole("button", { name: "Connect Google" })).toBeDisabled();
    await browser.click(screen.getByLabelText("Mail"));
    await browser.click(screen.getByRole("button", { name: "Connect Google" }));
    expect(await screen.findByText(/connect this account/)).toBeInTheDocument();
    google.unmount();

    let resolveGoogle: ((value: string) => void) | undefined;
    mocks.getGoogleAuthorizationUrl.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveGoogle = resolve;
        }),
    );
    const googlePending = setup("/setup");
    await browser.click(await screen.findByRole("button", { name: "Add a Google account" }));
    await browser.click(await screen.findByLabelText("Calendar"));
    await browser.click(screen.getByRole("button", { name: "Connect Google" }));
    expect(screen.getByRole("button", { name: "Opening Google" })).toBeDisabled();
    resolveGoogle?.("/setup?google=started");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Connect Google" })).toBeEnabled(),
    );
    googlePending.unmount();

    const appleUser: User = {
      ...setupUser,
      setup: { ...setupUser.setup, currentStep: "icloud" },
    };
    mocks.getMe.mockResolvedValue(appleUser);
    const appleVerification = setup("/setup");
    expect(await screen.findByRole("heading", { name: "Verify your email" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Apple Account email")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Connect your Apple accounts" }),
    ).not.toBeInTheDocument();
    appleVerification.unmount();

    mocks.getMe.mockResolvedValue({ ...appleUser, emailVerified: true });
    let rejectApple: ((error: Error) => void) | undefined;
    mocks.connectICloud.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectApple = reject;
        }),
    );
    const apple = setup("/setup");
    await browser.click(await screen.findByRole("button", { name: "Add an Apple account" }));
    await browser.type(await screen.findByLabelText("Apple Account email"), "person@icloud.com");
    await browser.type(screen.getByLabelText("App-specific password"), fakeAppleAppPassword);
    await browser.click(screen.getByLabelText("Calendar"));
    await browser.click(screen.getByLabelText("Mail"));
    expect(screen.getByRole("button", { name: "Connect Apple" })).toBeDisabled();
    await browser.click(screen.getByLabelText("Calendar"));
    await browser.click(screen.getByRole("button", { name: "Connect Apple" }));
    expect(screen.getByRole("button", { name: "Connecting Apple" })).toBeDisabled();
    rejectApple?.(new Error("Apple unavailable"));
    expect(await screen.findByText(/connect this account/)).toBeInTheDocument();
    mocks.connectICloud.mockRejectedValueOnce(
      new ApiClientError({
        code: "invalid_request",
        status: 400,
        message: "Validation failed",
        details: [{ path: ["email"], code: "invalid_format", format: "email" }],
      }),
    );
    const appleEmail = screen.getByLabelText("Apple Account email");
    await browser.clear(appleEmail);
    await browser.type(appleEmail, "user@localhost");
    await browser.click(screen.getByRole("button", { name: "Connect Apple" }));
    await waitFor(() => expect(appleEmail).toHaveAttribute("aria-invalid", "true"));
    expect(appleEmail).toHaveFocus();
    expect(appleEmail).toHaveAccessibleDescription(
      "Enter an email address in the format name@example.com.",
    );
    expect(
      screen.getAllByText("Enter an email address in the format name@example.com."),
    ).toHaveLength(1);
    apple.unmount();

    mocks.getMe.mockResolvedValue({
      ...setupUser,
      displayName: "",
      setup: { ...setupUser.setup, currentStep: "welcome" },
    });
    mocks.updateAccountSetup.mockRejectedValueOnce(new Error("Setup unavailable"));
    const saveError = setup("/setup");
    expect(await screen.findByRole("heading", { name: "Hi, there." })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText(/save setup progress/)).toBeInTheDocument();
    saveError.unmount();
  }, 15_000);

  it("summarizes a connected setup source with sparse provider data", async () => {
    mocks.getMe.mockResolvedValue({
      ...user,
      setup: {
        completedAt: null,
        currentStep: "icloud",
        dismissedAt: null,
        selectedWorkspaces: ["calendar"],
        startedAt: now,
        status: "in_progress",
      },
    });
    mocks.listConnectors.mockResolvedValue([
      {
        calendarEnabled: false,
        email: null,
        id: secondId,
        label: "Apple",
        lastSyncedAt: now,
        mailEnabled: false,
        provider: "icloud",
        syncError: null,
        syncStatus: "idle",
      },
    ]);

    setup("/setup");
    const browser = userEvent.setup();

    expect(await screen.findByText("Connected")).toBeInTheDocument();
    expect(
      screen.getByText("iCloud", { selector: ".account-profile__details" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("1 account connected")).toBeInTheDocument();
  });

  it("recovers accounts and completes one-time authentication links", async () => {
    const browser = userEvent.setup();
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    const recovery = setup();
    await browser.click(await screen.findByRole("button", { name: "Forgot?" }));
    await browser.type(screen.getByLabelText("Email"), "test@example.com");
    await browser.click(screen.getByRole("button", { name: "Send reset link" }));
    await findToast("Check your email");
    await findToast(/password-reset link is on its way/);
    expectNoInlineResult(/password-reset link is on its way/);
    expect(mocks.requestPasswordReset).toHaveBeenCalledWith({ email: "test@example.com" });
    await browser.click(screen.getByRole("button", { name: "Back to sign in" }));
    recovery.unmount();

    window.history.replaceState({}, "", "/?verifyEmail=verification-token");
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    const verification = setup("/?verifyEmail=verification-token");
    await browser.click(await screen.findByRole("button", { name: "Confirm email" }));
    await waitFor(() =>
      expect(mocks.confirmEmailVerification).toHaveBeenCalledWith({
        token: "verification-token",
      }),
    );
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    await findToast("Email confirmed");
    expectNoInlineResult(/Your email is confirmed/);
    verification.unmount();

    window.history.replaceState({}, "", "/?resetPassword=reset-token");
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    const passwordReset = setup("/?resetPassword=reset-token");
    await browser.type(await screen.findByLabelText("New password"), "LocalTestOnly123!");
    await browser.type(screen.getByLabelText("Confirm password"), "LocalTestOnly123!");
    await browser.click(screen.getByRole("button", { name: "Reset password" }));
    await findToast("Password reset");
    await findToast("Sign in with your new password.");
    expectNoInlineResult(/Password reset|password has been reset/);
    expect(screen.getByRole("link", { name: "Return to sign in" })).toHaveAttribute(
      "href",
      "/login",
    );
    expect(mocks.resetPassword).toHaveBeenCalledWith({
      password: "LocalTestOnly123!",
      token: "reset-token",
    });
    passwordReset.unmount();
    window.history.replaceState({}, "", "/");
  });

  it.each(["verifyEmail", "resetPassword"])("ignores an empty %s token", async (parameter) => {
    const landing = setup(`/?${parameter}=`);
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    expect(landing.location.value).toBe("/today");
    landing.unmount();
    const login = setup(`/login?${parameter}=`);
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    expect(login.location.value).toBe("/today");
  });

  it("returns to sign in after resetting a password with a cached signed-in session", async () => {
    const browser = userEvent.setup();
    const view = setup("/?resetPassword=reset-token");
    await browser.type(await screen.findByLabelText("New password"), "LocalTestOnly123!");
    await browser.type(screen.getByLabelText("Confirm password"), "LocalTestOnly123!");
    await waitFor(() => expect(view.queryClient.getQueryData(["me"])).toEqual(user));
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    await browser.click(screen.getByRole("button", { name: "Reset password" }));
    await browser.click(await screen.findByRole("link", { name: "Return to sign in" }));
    expect(await screen.findByRole("heading", { name: "Login" })).toBeInTheDocument();
    expect(view.location.value).toBe("/login");
  });

  it("keeps authentication validation and one-time-link failures recoverable", async () => {
    const browser = userEvent.setup();

    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    mocks.validateInvitation.mockRejectedValueOnce(new Error("Invitation lookup failed"));
    const registration = setup();
    await browser.click(
      await screen.findByRole("button", { name: "Have an invite? Create an account" }),
    );
    const inviteCode = screen.getByLabelText("Invite code");
    await browser.type(inviteCode, "SHORT");
    fireEvent.blur(inviteCode);
    expect(
      await screen.findByText("Enter all eight characters from your invitation."),
    ).toBeInTheDocument();
    await browser.clear(inviteCode);
    await browser.type(inviteCode, "ABCD2345");
    fireEvent.blur(inviteCode);
    expect(
      await screen.findByText("Couldn’t check this invitation. Try again."),
    ).toBeInTheDocument();
    const registrationForm = inviteCode.closest("form");
    if (!registrationForm) throw new Error("Registration form was not rendered.");
    fireEvent.submit(registrationForm);
    expect(mocks.register).not.toHaveBeenCalled();
    registration.unmount();

    window.history.replaceState({}, "", "/?verifyEmail=authenticated-token");
    mocks.getMe.mockResolvedValueOnce(user);
    let rejectVerification: ((error: Error) => void) | undefined;
    mocks.confirmEmailVerification.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectVerification = reject;
        }),
    );
    const verification = setup("/?verifyEmail=authenticated-token");
    await browser.click(await screen.findByRole("button", { name: "Confirm email" }));
    expect(screen.getByText("Confirming email")).toBeInTheDocument();
    rejectVerification?.(new Error("Verification expired"));
    expect(
      await screen.findByText(
        "Couldn’t confirm whether we could confirm your email. Check the latest state before trying again to avoid making the change twice.",
      ),
    ).toBeInTheDocument();
    verification.unmount();

    window.history.replaceState({}, "", "/?resetPassword=reset-token");
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    let rejectReset: ((error: Error) => void) | undefined;
    mocks.resetPassword.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectReset = reject;
        }),
    );
    const passwordReset = setup("/?resetPassword=reset-token");
    await browser.type(await screen.findByLabelText("New password"), "LocalTestOnly123!");
    await browser.type(screen.getByLabelText("Confirm password"), "LocalTestOnly123!");
    await browser.click(screen.getByRole("button", { name: "Reset password" }));
    expect(screen.getByText("Resetting password")).toBeInTheDocument();
    rejectReset?.(new Error("Reset expired"));
    expect(
      await screen.findByText(
        "Couldn’t confirm whether we could reset your password. Check the latest state before trying again to avoid making the change twice.",
      ),
    ).toBeInTheDocument();
    passwordReset.unmount();
    window.history.replaceState({}, "", "/");
  });

  it.each([
    "/today",
    "/today?verifyEmail=",
    "/today?resetPassword=",
  ])("recovers account failure without a layout banner at %s", async (path) => {
    mocks.getMe.mockRejectedValueOnce(new TypeError("Load failed"));
    const view = setup(path);
    expect(
      await screen.findByRole("dialog", { name: "Reconnect to your account" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.setup().keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    view.unmount();
  });

  it("keeps a stale account workspace mounted behind recovery until the authoritative retry succeeds", async () => {
    const view = setup("/settings?page=profile");
    await screen.findByRole("heading", { name: "Test User" });
    mocks.getMe.mockRejectedValueOnce(new Error("private database failure"));
    await act(async () => {
      await view.queryClient.invalidateQueries({ queryKey: ["me"] });
    });
    expect(
      await screen.findByRole("dialog", { name: "Reconnect to your account" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Test User")).toBeInTheDocument();
    expect(screen.queryByText("Couldn’t refresh your account.")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps desktop workspaces directly reachable beside contextual navigation", async () => {
    setup();
    const browser = userEvent.setup();
    await screen.findByRole("heading", { name: "up next" });
    const rail = screen.getByRole("navigation", { name: "Workspace navigation" });
    expect(
      within(rail)
        .getAllByRole("link")
        .map((link) => link.getAttribute("aria-label")),
    ).toEqual([
      "Today at a Glance",
      "Calendar",
      "Tasks",
      "Mail",
      "Finances",
      "Messages",
      "Settings",
    ]);
    expect(within(rail).getByRole("link", { name: "Messages" })).toHaveAttribute(
      "href",
      "/messages",
    );
    expect(within(rail).getByRole("link", { name: "Messages" })).not.toHaveAttribute(
      "data-workspace",
    );
    expect(screen.queryByRole("button", { name: "Switch workspace" })).not.toBeInTheDocument();
    expect(within(rail).getByRole("link", { name: "Today at a Glance" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      within(rail)
        .getByRole("link", { name: "Today at a Glance" })
        .querySelector(".workspace-icon"),
    ).toBeNull();
    for (const label of ["Calendar", "Tasks", "Mail", "Finances"]) {
      expect(
        within(rail).getByRole("link", { name: label }).querySelector(".workspace-icon"),
      ).toBeNull();
      expect(within(rail).getByRole("link", { name: label }).querySelector("svg")).not.toBeNull();
    }
    await browser.click(within(rail).getByRole("link", { name: "Settings" }));
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    mocks.searchKnowledge.mockResolvedValue({
      schemaVersion: 1,
      state: "available",
      epoch: 1,
      items: [],
      nextCursor: null,
    });
    mocks.listKnowledgeTags.mockResolvedValue({ tags: [], aliases: [] });
    const memory = within(sidebar).getByRole("link", { name: "Memory" });
    expect(memory).toHaveAttribute("href", "/settings?page=memory");
    expect(memory.querySelector("svg")).not.toBeNull();
    await browser.click(memory);
    expect(await screen.findByRole("tab", { name: "Trash" })).toBeInTheDocument();
    expect(await screen.findByText("No matching memory")).toBeInTheDocument();
    await browser.click(within(sidebar).getByRole("link", { name: "Goals & Motives" }));
    expect(await screen.findByText("Active Outcomes")).toBeInTheDocument();
    expect(within(rail).getByRole("link", { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(rail).getByRole("link", { name: "Today at a Glance" })).not.toHaveAttribute(
      "aria-current",
    );
    await browser.click(within(rail).getByRole("link", { name: "Tasks" }));
    await screen.findByRole("heading", { name: "Tasks" });
    const taskSidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    expect(taskSidebar).toHaveAttribute("data-slot", "sidebar");
    expect(taskSidebar.querySelector('[data-slot="sidebar-header"]')).toHaveTextContent("Tasks");
    expect(within(taskSidebar).getByText("Views")).toBeVisible();
    const taskHeader = screen.getByRole("navigation", { name: "Top navigation" });
    expect(
      within(within(taskHeader).getByRole("navigation", { name: "Page breadcrumbs" })).getByRole(
        "link",
        { name: "Tasks" },
      ),
    ).toHaveAttribute("href", "/tasks");
    expect(within(taskHeader).getByRole("button", { name: "Tasks view: Inbox" })).toBeVisible();
    expect(
      within(rail).getByRole("link", { name: "Tasks" }).querySelector(".workspace-icon"),
    ).toBeNull();
    expect(
      within(rail)
        .getByRole("link", { name: "Today at a Glance" })
        .querySelector(".workspace-icon"),
    ).toBeNull();
    expect(within(rail).getByRole("link", { name: "Tasks" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await browser.click(within(rail).getByRole("link", { name: "Finances" }));
    expect(
      await screen.findByRole("region", { name: "Finance key metrics" }, { timeout: 5_000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Finances Sidebar" })).toBeInTheDocument();
    expect(within(rail).getByRole("link", { name: "Finances" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  }, 15_000);

  it.each([
    "calendar",
    "mail",
    "tasks",
    "finances",
  ])("puts the compact switcher and review alert in the mobile %s header", async (workspace) => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: true,
        media: "(max-width: 900px)",
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      }),
    });
    setup(`/${workspace}`);
    const header = await screen.findByRole("navigation", { name: "Top navigation" });
    expect(within(header).getByRole("button", { name: "Switch workspace" })).toHaveAttribute(
      "data-active",
      "true",
    );
    expect(await within(header).findByRole("button", { name: /review/ })).toBeInTheDocument();
    const dock = screen.queryByRole("navigation", { name: "Workspace sections" });
    if (dock && workspace !== "calendar") {
      expect(
        within(dock).queryByRole("button", { name: "Switch workspace" }),
      ).not.toBeInTheDocument();
      await userEvent.click(
        within(dock).getByRole("link", {
          name: workspace === "finances" ? "money" : workspace === "mail" ? "mailboxes" : "views",
        }),
      );
      const sheet = screen.getByRole("main");
      expect(
        within(sheet).getByRole("link", {
          name:
            workspace === "finances"
              ? "Transactions"
              : workspace === "mail"
                ? "Unread"
                : /^Inbox(?: \d+)?$/,
        }),
      ).toBeInTheDocument();
      expect(within(sheet).queryByText("Log out")).not.toBeInTheDocument();
    }
  });

  it("uses mobile section pages and opens their child destinations", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: true,
        media: "(max-width: 900px)",
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      }),
    });
    const browser = userEvent.setup();
    setup("/settings?page=goals");

    await screen.findByRole("heading", { name: "Goals" });
    expect(screen.getByRole("navigation", { name: "Workspace sections" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Navigation" })).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("button", {
        name: "Switch workspace",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Calendar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Workspace actions" })).not.toBeInTheDocument();
    await browser.click(screen.getByRole("link", { name: "personal" }));
    expect(screen.getByRole("heading", { name: "personal" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create in Tasks" })).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /^Goals & Motives/ }).querySelector("svg"),
    ).not.toBeNull();
    expect(screen.getByRole("link", { name: /^Memory/ })).toHaveAttribute(
      "href",
      "/settings?page=memory",
    );
    expect(screen.queryByRole("button", { name: "Test account" })).not.toBeInTheDocument();
    expect(screen.queryByText("Change password")).not.toBeInTheDocument();
    expect(screen.queryByText("Log out")).not.toBeInTheDocument();
    await browser.keyboard("{Escape}");
    await browser.click(screen.getByRole("button", { name: "Switch workspace" }));
    expect(screen.getByRole("menuitem", { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await browser.click(screen.getByRole("menuitem", { name: "Tasks" }));
    expect(await screen.findByRole("heading", { name: "Tasks" })).toBeInTheDocument();
    await browser.click(screen.getByRole("link", { name: "history" }));
    expect(screen.getByRole("link", { name: "Trash" })).toBeInTheDocument();
    await browser.click(screen.getByRole("link", { name: "views" }));
    expect(screen.getByRole("link", { name: "All" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Search Tasks" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("navigation", { name: "Workspace sections" })).getByRole("link", {
        name: "today",
      }),
    ).toHaveAttribute("href", "/tasks?view=today");
    expect(screen.queryByRole("button", { name: "Create in Tasks" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "All" }));
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    expect(screen.getByRole("dialog", { name: "Task filters" })).toBeInTheDocument();
    await browser.selectOptions(screen.getByLabelText("Type"), "reminder");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(await screen.findByText("Test reminder")).toBeInTheDocument();
    expect(latestTaskPageRequest()).toEqual({
      sort: "default",
      group: "none",
      view: "all",
      kind: "reminder",
      limit: 50,
    });
  });

  it("keeps account sections reachable from the narrow dock without adding a workspace", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: true,
        media: "(max-width: 900px)",
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      }),
    });
    const browser = userEvent.setup();
    setup("/settings?page=profile");

    const dock = await screen.findByRole("navigation", { name: "Workspace sections" });
    expect(
      within(dock).queryByRole("button", { name: "Switch workspace" }),
    ).not.toBeInTheDocument();
    const header = screen.getByRole("navigation", { name: "Top navigation" });
    expect(within(header).getByRole("button", { name: "Switch workspace" })).toBeInTheDocument();

    await browser.click(screen.getByRole("link", { name: "app" }));
    expect(screen.getByRole("link", { name: "Appearance" })).toHaveAttribute(
      "href",
      "/settings?page=appearance",
    );
    await browser.click(screen.getByRole("link", { name: "workspaces" }));
    expect(screen.getByRole("link", { name: "Mail" })).toHaveAttribute(
      "href",
      "/settings?page=mail",
    );
    expect(
      await screen.findByRole("status", { name: "Mail: Action required" }),
    ).toBeInTheDocument();

    // Settings follows the five workspaces as the selected utility destination.
    await browser.click(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("button", {
        name: "Switch workspace",
      }),
    );
    const workspaceMenu = screen.getByRole("menu", { name: "Switch workspace" });
    expect(within(workspaceMenu).getAllByRole("menuitem")).toHaveLength(11);
    expect(within(workspaceMenu).getByRole("menuitem", { name: "Messages" })).toHaveAttribute(
      "href",
      "/messages",
    );
    expect(
      within(workspaceMenu)
        .getAllByRole("menuitem")
        .filter((item) => item.getAttribute("aria-current") === "page"),
    ).toEqual([within(workspaceMenu).getByRole("menuitem", { name: "Settings" })]);
  });

  it("marks only workspace settings with a current person-owned action", async () => {
    const basePlan = personalOsSetupFixture();
    mocks.getPersonalOsSetup.mockImplementation(
      async ({ domain = "mail" }: { domain?: "calendar" | "finances" | "mail" | "tasks" } = {}) =>
        domain === "mail"
          ? { ...basePlan, domain }
          : {
              ...basePlan,
              connection: { lastObservedAt: now, observed: true },
              currentStepId: "complete",
              domain,
              nextAction: `${domain} setup is active.`,
              progress: { completed: 4, total: 4 },
              selectedStepId: "complete",
              status: "complete",
              steps: [
                {
                  ...basePlan.steps[0],
                  id: "complete",
                  owner: "nohmi",
                  state: "complete",
                  title: "Confirm setup",
                  userAction: null,
                },
              ],
            },
    );

    setup("/settings?page=profile");
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    const mailItem = within(sidebar).getByRole("link", { name: "Mail" }).closest("li");
    if (!(mailItem instanceof HTMLElement)) throw new Error("Mail settings item was not rendered.");
    expect(
      await within(mailItem).findByRole("status", { name: "Mail: Action required" }),
    ).toBeVisible();
    const financesItem = within(sidebar).getByRole("link", { name: "Finances" }).closest("li");
    if (!(financesItem instanceof HTMLElement)) {
      throw new Error("Finances settings item was not rendered.");
    }
    expect(within(financesItem).queryByText("Action required")).not.toBeInTheDocument();
  });

  it("applies the account section permission rule to the sidebar and the dock alike", async () => {
    mocks.getMe.mockResolvedValue({ ...user, canManageInvitations: true });
    const view = setup("/settings?page=security");
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    expect(within(sidebar).queryByRole("link", { name: "Invitations" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Invitations" })).toBeInTheDocument();
    view.unmount();

    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: true,
        media: "(max-width: 900px)",
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      }),
    });
    const browser = userEvent.setup();
    setup("/settings?page=profile");

    await screen.findByRole("navigation", { name: "Workspace sections" });
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace sections" })).getByRole("link", {
        name: "account",
      }),
    );
    expect(screen.getByRole("link", { name: "Security & Access" })).toBeInTheDocument();
  });

  it("keeps Today free of contextual navigation beside the desktop rail", async () => {
    setup("/today");

    await screen.findByRole("heading", { name: "up next" });
    expect(screen.queryByRole("complementary", { name: "Today Sidebar" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Workspace sections" }),
    ).not.toBeInTheDocument();
    const topNavigation = screen.getByRole("navigation", { name: "Top navigation" });
    expect(screen.getByRole("navigation", { name: "Workspace navigation" })).toBeVisible();
    expect(
      within(topNavigation).queryByRole("button", { name: "Switch workspace" }),
    ).not.toBeInTheDocument();
    expect(
      within(topNavigation).queryByRole("button", { name: "Account menu" }),
    ).not.toBeInTheDocument();
  });

  it("keeps keyboard focus on visible navigation when collapsing and restoring the rail", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    const rail = await screen.findByRole("navigation", { name: "Workspace navigation" });
    const handle = screen.getByRole("separator", { name: "Minimize workspace rail" });
    handle.focus();
    await browser.keyboard("{Home}");

    const switcher = await screen.findByRole("button", { name: "Switch workspace" });
    await waitFor(() => expect(switcher).toHaveFocus());
    expect(screen.queryByRole("navigation", { name: "Workspace navigation" })).toBeNull();
    expect(localStorage.getItem("nohmi.workspace-rail-collapsed.v1")).toBe("true");

    await browser.click(switcher);
    await browser.click(screen.getByRole("menuitem", { name: "Show workspace rail" }));
    await waitFor(() => expect(within(rail).getByRole("link", { name: "Tasks" })).toHaveFocus());
    expect(view.location.value).toBe("/tasks");
    expect(localStorage.getItem("nohmi.workspace-rail-collapsed.v1")).toBe("false");
  });

  it("preserves a legacy chat link’s preview and message anchor in the shared view", async () => {
    const view = setup("/tasks/messages?preview=messages#message-demo-five");
    await waitFor(() =>
      expect(view.location.value).toBe(
        "/messages?preview=messages&workspace=tasks#message-demo-five",
      ),
    );
    expect(await screen.findByText(/Design preview · fictional messages/)).toBeVisible();
    expect(
      screen.getByText("Your reminder is set for 2 PM today: finish the proposal."),
    ).toBeVisible();
  });

  it("keeps the manager draft when moving between Expo Today and compatibility Settings", async () => {
    const browser = userEvent.setup();
    const expo: ExpoWorkspace = {
      pathname: "/today",
      owns: (pathname) => pathname === "/today",
      render: (active) => active && <h2>Published daily board</h2>,
      wrap: (_account, content) => content,
      enter: vi.fn(),
      manager: () => <textarea aria-label="Manager draft" />,
      onSignedOut: vi.fn(),
    };
    setup("/today", expo);
    expect(await screen.findByRole("heading", { name: "Published daily board" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "up next" })).toBeNull();
    await browser.type(
      screen.getByRole("textbox", { name: "Manager draft" }),
      "Check tomorrow’s calendar",
    );
    const rail = screen.getByRole("navigation", { name: "Workspace navigation" });
    await browser.click(within(rail).getByRole("link", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Profile", level: 2 })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Manager draft" })).toHaveValue(
      "Check tomorrow’s calendar",
    );
    await browser.click(within(rail).getByRole("link", { name: "Today at a Glance" }));
    expect(await screen.findByRole("heading", { name: "Published daily board" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Manager draft" })).toHaveValue(
      "Check tomorrow’s calendar",
    );
  });

  it("clears the Expo account on a signed-out protected deep link before opening its workspace", async () => {
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    const expo: ExpoWorkspace = {
      pathname: "/today",
      owns: () => true,
      render: vi.fn(),
      wrap: vi.fn(),
      enter: vi.fn(),
      manager: vi.fn(),
      onSignedOut: vi.fn(),
    };
    const view = setup("/today?source=brief#decisions", expo);
    await waitFor(() =>
      expect(view.location.value).toBe("/login?next=%2Ftoday%3Fsource%3Dbrief%23decisions"),
    );
    expect(expo.onSignedOut).toHaveBeenCalled();
    expect(expo.render).not.toHaveBeenCalled();
    expect(expo.manager).not.toHaveBeenCalled();
  });

  it("uses a direct workspace rail without hover previews or destination prefetch", async () => {
    const view = setup("/tasks");
    const browser = userEvent.setup();
    await screen.findByRole("heading", { name: "Tasks" });
    await screen.findByText("Draft brief");
    mocks.getDailyBrief.mockClear();
    mocks.listEvents.mockClear();
    mocks.listTasks.mockClear();
    mocks.listMailThreads.mockClear();
    mocks.getFinanceOverview.mockClear();

    const rail = screen.getByRole("navigation", { name: "Workspace navigation" });
    const calendar = within(rail).getByRole("link", { name: "Calendar" });
    await browser.hover(calendar);
    calendar.focus();
    expect(view.container.querySelector(".workspace-preview")).not.toBeInTheDocument();
    expect(mocks.getDailyBrief).not.toHaveBeenCalled();
    expect(mocks.listEvents).not.toHaveBeenCalled();
    expect(mocks.listTasks).not.toHaveBeenCalled();
    expect(mocks.listMailThreads).not.toHaveBeenCalled();
    expect(mocks.getFinanceOverview).not.toHaveBeenCalled();

    await browser.keyboard("{Escape}");
    expect(screen.getByRole("heading", { name: "Tasks" })).toBeInTheDocument();
    expect(within(rail).getByRole("link", { name: "Tasks" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(view.container.querySelector(".workspace-route")).toHaveAttribute(
      "data-direction",
      "none",
    );
  });

  it("moves workspace pages in the same direction as the menu selection", async () => {
    const view = setup();
    const browser = userEvent.setup();
    await screen.findByRole("heading", { name: "up next" });

    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Tasks",
      }),
    );

    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    expect(view.container.querySelector(".workspace-route")).toHaveAttribute(
      "data-direction",
      "down",
    );

    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Calendar",
      }),
    );

    expect(await screen.findByRole("navigation", { name: "Calendar actions" })).toBeInTheDocument();
    expect(
      screen.queryByRole("complementary", { name: "Calendar Sidebar" }),
    ).not.toBeInTheDocument();
    expect(view.container.querySelector(".workspace-route")).toHaveAttribute(
      "data-direction",
      "up",
    );
  });

  it("organizes Tasks with everyday views and pinned projects", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tasks view: Inbox" })).toBeInTheDocument();
    const taskSidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    expect(within(taskSidebar).queryByRole("link", { name: "Scheduled" })).not.toBeInTheDocument();
    expect(
      within(taskSidebar).queryByRole("button", { name: "More views" }),
    ).not.toBeInTheDocument();
    expect(within(taskSidebar).getByText("Pinned")).toBeInTheDocument();
    expect(within(taskSidebar).getByRole("link", { name: "Today" })).toHaveAttribute(
      "href",
      "/tasks?view=today",
    );
    expect(within(taskSidebar).getByRole("link", { name: "Upcoming" })).toBeInTheDocument();
    expect(within(taskSidebar).getByRole("link", { name: "All" })).toBeInTheDocument();
    expect(within(taskSidebar).getByRole("link", { name: "History" })).toBeInTheDocument();
    expect(within(taskSidebar).queryByRole("link", { name: "Completed" })).not.toBeInTheDocument();
    expect(within(taskSidebar).queryByRole("link", { name: "Cancelled" })).not.toBeInTheDocument();
    expect(within(taskSidebar).getByRole("link", { name: "Trash" })).toBeInTheDocument();
    const inboxLink = screen.getByRole("link", { name: "Inbox" });
    expect(inboxLink).toHaveAttribute("aria-current", "page");
    expect(inboxLink).toHaveAttribute("href", "/tasks");
    expect(within(taskSidebar).getByRole("link", { name: "Work" })).toBeInTheDocument();
    expect(within(taskSidebar).getByRole("link", { name: "Launch" })).toBeInTheDocument();

    await browser.click(within(taskSidebar).getByRole("link", { name: "Work" }));
    expect(view.location.value).toBe(`/tasks?list=${secondId}`);
    expect(await within(taskSidebar).findByRole("link", { name: "Launch" })).toHaveAttribute(
      "href",
      `/tasks?list=${secondId}&project=${thirdId}`,
    );
    await browser.click(within(taskSidebar).getByRole("link", { name: "Launch" }));
    expect(view.location.value).toBe(`/tasks?list=${secondId}&project=${thirdId}`);
    expect(await screen.findByRole("button", { name: "Tasks view: Launch" })).toBeInTheDocument();
    expect(screen.getByText("Release the new workspace")).toBeInTheDocument();
    expect(screen.getByText(/Target Aug 1, 2026/)).toBeInTheDocument();
    await waitFor(() =>
      expect(latestTaskPageRequest()).toEqual({
        sort: "default",
        group: "none",
        view: "all",
        kind: "task",
        listId: secondId,
        limit: 50,
        projectId: thirdId,
      }),
    );

    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Capture a task");
    expect(screen.queryByLabelText("Status")).not.toBeInTheDocument();
    expect(screen.getByLabelText("List")).toHaveValue(secondId);
    expect(screen.getByLabelText("Project")).toHaveValue(thirdId);
    expect(screen.getByLabelText("Deadline")).not.toBe(screen.getByLabelText("Reserved time"));
    await browser.type(screen.getByLabelText("Task"), "Write task coverage");
    await browser.click(screen.getByText("More details"));
    await browser.type(screen.getByLabelText("Why it matters"), "Keep the workspace reliable");
    await browser.type(screen.getByLabelText("Estimate in minutes"), "25");
    await browser.type(screen.getByLabelText("Tags"), "quality, coverage");
    await browser.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() =>
      expect(mocks.createTask).toHaveBeenCalledWith(
        expect.objectContaining({
          estimateMinutes: 25,
          listId: secondId,
          projectId: thirdId,
          tags: ["quality", "coverage"],
          timezone: null,
          title: "Write task coverage",
          why: "Keep the workspace reliable",
        }),
      ),
    );
    await browser.click(screen.getByRole("checkbox", { name: "Complete Draft brief" }));
    await waitFor(() =>
      expect(mocks.completeTask).toHaveBeenCalledWith(task.id, { expectedRevision: 3 }),
    );
  });

  it("keeps pinned projects visible across views and reloads", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks?view=today");
    await screen.findByText("Draft brief");
    let sidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    expect(within(sidebar).queryByRole("link", { name: "Tasks" })).not.toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: "Launch" })).toBeInTheDocument();
    expect(
      within(sidebar).queryByRole("button", { name: /(?:Expand|Collapse) Work projects/ }),
    ).not.toBeInTheDocument();
    expect(view.location.value).toBe("/tasks?view=today");
    await browser.click(within(sidebar).getByRole("link", { name: "Upcoming" }));
    expect(within(sidebar).getByRole("link", { name: "Launch" })).toBeInTheDocument();
    view.unmount();
    const reloaded = setup("/tasks?view=today");
    await screen.findByText("Draft brief");
    sidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    await browser.click(within(sidebar).getByRole("link", { name: "Launch" }));
    expect(within(sidebar).getByRole("link", { name: "Launch" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(sidebar).getByRole("link", { name: "Work" })).not.toHaveAttribute("aria-current");
    expect(sidebar.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    await browser.click(within(sidebar).getByRole("link", { name: "All" }));
    expect(within(sidebar).getByRole("link", { name: "Launch" })).toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: "All" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    reloaded.unmount();
  });

  it("creates a project from an unselected list and confirms archive without writing", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks?view=today");
    await screen.findByText("Draft brief");
    const sidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    await openTaskCreation(browser, "Project");
    await browser.type(screen.getByLabelText("Name"), "From Today");
    await browser.click(screen.getByRole("button", { name: "Create Project" }));
    await waitFor(() =>
      expect(mocks.createTaskProject).toHaveBeenCalledWith(
        expect.objectContaining({ listId: secondId, name: "From Today" }),
      ),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(view.location.value).toBe("/tasks?view=today");
    await browser.click(within(sidebar).getByRole("button", { name: "Work options" }));
    await browser.click(screen.getByRole("menuitem", { name: "Archive list" }));
    expect(screen.getByRole("dialog", { name: "Archive Work?" })).toBeInTheDocument();
    expect(mocks.archiveTaskList).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.archiveTaskList).not.toHaveBeenCalled();
    expect(
      within(sidebar).queryByRole("button", { name: "Inbox options" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Edit list" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Archive list" })).not.toBeInTheDocument();
    await browser.keyboard("{Escape}");
    view.unmount();
  });

  it("applies task date presets and removes chips without losing scope or search", async () => {
    const browser = userEvent.setup();
    const view = setup(`/tasks?list=${secondId}&q=draft`);
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    expect(screen.queryByLabelText("Deadline after")).not.toBeInTheDocument();
    await browser.selectOptions(screen.getByLabelText("Deadline", { exact: true }), "tomorrow");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() =>
      expect(latestTaskPageRequest()).toEqual(
        expect.objectContaining({
          listId: secondId,
          query: "draft",
          dueAfter: "2026-07-14T00:00:00.000Z",
          dueBefore: "2026-07-14T23:59:59.999Z",
        }),
      ),
    );
    await browser.click(screen.getByRole("button", { name: /^Remove Deadline: Tomorrow/ }));
    expect(view.location.value).toContain(`list=${secondId}`);
    expect(view.location.value).toContain("q=draft");
    expect(view.location.value).not.toContain("dueAfter");
    expect(view.location.value).not.toContain("dueBefore");
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    await browser.selectOptions(screen.getByLabelText("Reserved time"), "scheduled");
    expect(screen.getByLabelText("Reserved time")).toHaveValue("scheduled");
    await browser.click(screen.getByRole("button", { name: "Advanced" }));
    expect(screen.getByLabelText("Reserved after")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Clear" }));
    expect(new URLSearchParams(view.location.value.split("?")[1])).toEqual(
      new URLSearchParams(`list=${secondId}&q=draft`),
    );
    view.unmount();
  });

  it("keeps task rows concise and confirms trash with revision-guarded recovery", async () => {
    const browser = userEvent.setup();
    mocks.trashTask.mockResolvedValueOnce({ ...task, deletedAt: now, revision: 4 });
    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    expect(screen.queryByText("Keep it concise")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Task tags")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Draft brief options" }));
    expect(mocks.trashTask).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("menuitem", { name: "Move to Trash" }));
    const confirmation = screen.getByRole("dialog", { name: "Move item to Trash?" });
    expect(mocks.trashTask).not.toHaveBeenCalled();
    await browser.click(within(confirmation).getByRole("button", { name: "Cancel" }));
    expect(mocks.trashTask).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Draft brief options" }));
    await browser.click(screen.getByRole("menuitem", { name: "Move to Trash" }));
    mocks.listTasks.mockResolvedValue({
      items: [{ ...task, deletedAt: now, revision: 4 }],
      nextCursor: null,
    });
    await browser.click(screen.getByRole("button", { name: "Move to Trash" }));
    await waitFor(() =>
      expect(mocks.trashTask).toHaveBeenCalledWith(task.id, { expectedRevision: 3 }),
    );
    await browser.click(screen.getByRole("link", { name: "Trash" }));
    await browser.click(await screen.findByRole("button", { name: "Draft brief options" }));
    screen.getByRole("menuitem", { name: "Restore" }).focus();
    await browser.keyboard("{Enter}");
    await waitFor(() =>
      expect(mocks.restoreTask).toHaveBeenCalledWith(task.id, { expectedRevision: 4 }),
    );
    view.unmount();
  });

  it("keeps saved Tasks display defaults out of ordinary scope-navigation URLs", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    await browser.click(await screen.findByRole("button", { name: "Tasks view: Inbox" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Upcoming" }));
    expect(view.location.value).toBe("/tasks?view=upcoming");
  });

  it("reaches Reminders through All and the shared Type filter", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    const taskSidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    const related = within(taskSidebar).getByRole("navigation", {
      name: "Task views",
    });
    const all = within(related).getByRole("link", { name: "All" });
    expect(all).toHaveAttribute("href", "/tasks?view=all");
    await browser.click(all);
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    await browser.selectOptions(screen.getByLabelText("Type"), "reminder");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(view.location.value).toBe("/tasks?view=all&kind=reminder");
    expect(await screen.findByText("Test reminder")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tasks view: All tasks" })).toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Tasks page controls" }),
    ).not.toBeInTheDocument();
  });

  it("opens exact Task URLs and applies lifecycle and timing filters from the workspace", async () => {
    const browser = userEvent.setup();
    const direct = setup(`/tasks?task=${task.id}`);
    expect(await screen.findByRole("dialog", { name: "Refine task" })).toBeInTheDocument();
    expect(direct.location.value).toBe(`/tasks?task=${task.id}`);
    await browser.click(screen.getByText("Record details"));
    expect(screen.getByText("Revision").nextElementSibling).toHaveTextContent("3");
    await browser.click(screen.getByRole("button", { name: "Close" }));
    direct.unmount();

    const filtered = setup("/tasks");
    await screen.findByText("Draft brief");
    const controls = screen.getByRole("navigation", { name: "Top navigation" });
    expect(within(controls).getByRole("button", { name: "Tasks view: Inbox" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("main")).queryByRole("button", { name: "Filters" }),
    ).not.toBeInTheDocument();
    await browser.click(within(controls).getByRole("button", { name: "Filters" }));
    expect(screen.getByRole("dialog", { name: "Task filters" })).toBeInTheDocument();
    await browser.selectOptions(screen.getByLabelText("Show"), "completed");
    await browser.click(screen.getByRole("button", { name: "Advanced" }));
    fireEvent.change(screen.getByLabelText("Deadline after"), {
      target: { value: "2026-07-13T09:00" },
    });
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    await waitFor(() =>
      expect(latestTaskPageRequest()).toEqual({
        sort: "default",
        group: "none",
        dueAfter: "2026-07-13T09:00:00.000Z",
        status: "completed",
        view: "all",
        kind: "task",
        limit: 50,
        listId: id,
      }),
    );
    expect(screen.getByText("1 item")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Task filters" })).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Filters (2)" }));
    await browser.click(screen.getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(filtered.location.value).toBe("/tasks"));
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();
    filtered.unmount();

    const systemView = setup("/tasks?view=today&lifecycle=completed");
    await screen.findByText("Draft brief");
    await waitFor(() =>
      expect(systemView.location.value).toBe("/tasks?view=today&status=completed"),
    );
    await browser.click(screen.getByRole("button", { name: "Filters (1)" }));
    expect(screen.getByLabelText("Show")).toHaveValue("completed");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(systemView.location.value).toBe("/tasks?view=today&status=completed");
    expect(latestTaskPageRequest()).toEqual({
      sort: "default",
      group: "none",
      limit: 50,
      view: "today",
      status: "completed",
    });
    systemView.unmount();
  });

  it("requires an explicit Tasks move confirmation when a List change detaches a Project", async () => {
    const browser = userEvent.setup();
    const placedTask = { ...task, listId: secondId, projectId: thirdId };
    mocks.listTasks.mockResolvedValue({ items: [placedTask], nextCursor: null });
    mocks.previewTaskMove.mockResolvedValueOnce({
      destinationListId: id,
      destinationListRevision: 2,
      destinationProjectId: null,
      destinationProjectRevision: null,
      detachedProjectId: thirdId,
      previewToken: "detach-preview",
      sourceListId: secondId,
      sourceListRevision: 4,
      sourceProjectId: thirdId,
      taskId: task.id,
      taskRevision: 7,
    });
    mocks.moveTask.mockResolvedValueOnce({
      ...placedTask,
      listId: id,
      projectId: null,
      revision: 4,
    });
    setup(`/tasks?list=${secondId}&project=${thirdId}`);
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.selectOptions(screen.getByLabelText("List"), id);
    expect(screen.getByLabelText("Project")).toHaveValue("");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByRole("heading", { name: "Move Task without its Project?" }),
    ).toBeInTheDocument();
    expect(mocks.moveTask).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Move and detach Project" }));
    await waitFor(() =>
      expect(mocks.moveTask).toHaveBeenCalledWith(task.id, {
        destinationListId: id,
        destinationProjectId: null,
        expectedRevision: 7,
        previewToken: "detach-preview",
      }),
    );
    expect(mocks.updateTask).toHaveBeenCalledWith(
      task.id,
      expect.objectContaining({ expectedRevision: 4 }),
    );
  });

  it("recovers Tasks content updates after a move commits without moving twice", async () => {
    const browser = userEvent.setup();
    mocks.previewTaskMove.mockResolvedValueOnce({
      destinationListId: secondId,
      destinationListRevision: 4,
      destinationProjectId: null,
      destinationProjectRevision: null,
      detachedProjectId: null,
      previewToken: "content-retry-preview",
      sourceListId: id,
      sourceListRevision: 2,
      sourceProjectId: null,
      taskId: task.id,
      taskRevision: 3,
    });
    mocks.moveTask.mockResolvedValueOnce({ ...task, listId: secondId, revision: 4 });
    mocks.updateTask.mockRejectedValueOnce(new Error("Task content update failed after move"));
    const view = setup("/tasks");
    const invalidateQueries = vi.spyOn(view.queryClient, "invalidateQueries");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.selectOptions(screen.getByLabelText("List"), secondId);
    await browser.clear(screen.getByLabelText("Task"));
    await browser.type(screen.getByLabelText("Task"), "Moved draft brief");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/confirm whether we could save this task/)).toBeInTheDocument();
    await waitFor(() => expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["tasks"] }));
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.previewTaskMove).toHaveBeenCalledTimes(1);
    expect(mocks.moveTask).toHaveBeenCalledTimes(1);
    expect(mocks.updateTask).toHaveBeenLastCalledWith(
      task.id,
      expect.objectContaining({ expectedRevision: 4, title: "Moved draft brief" }),
    );
  });

  it("manages Tasks Lists and Projects with API-authored conflict choices", async () => {
    const browser = userEvent.setup();
    const view = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    const sidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    expect(within(sidebar).queryByRole("button", { name: "Manage Inbox" })).not.toBeInTheDocument();

    await openTaskCreation(browser, "List");
    mocks.createTaskList.mockRejectedValueOnce(
      new Error("That name is reserved for a system View."),
    );
    await browser.type(screen.getByLabelText("Name"), "Today");
    await browser.click(screen.getByRole("button", { name: "Create List" }));
    expect(await screen.findByText(/confirm whether we could save this list/)).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));

    await openTaskCreation(browser, "List");
    mocks.createTaskList.mockRejectedValueOnce(new Error("A List named Work already exists."));
    await browser.type(screen.getByLabelText("Name"), "Work");
    await browser.click(screen.getByRole("button", { name: "Create List" }));
    expect(
      (await screen.findAllByText(/confirm whether we could save this (list|project)/)).at(-1),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));

    const listFetchesBeforeCreate = mocks.listTaskLists.mock.calls.length;
    await openTaskCreation(browser, "List");
    await browser.type(screen.getByLabelText("Name"), "Personal");
    await browser.click(screen.getByRole("button", { name: "Create List" }));
    await waitFor(() =>
      expect(mocks.createTaskList).toHaveBeenLastCalledWith(
        expect.objectContaining({ name: "Personal" }),
      ),
    );
    await waitFor(() =>
      expect(mocks.listTaskLists.mock.calls.length).toBeGreaterThan(listFetchesBeforeCreate),
    );

    await openTaskContainer(browser, "Work");
    await browser.clear(screen.getByLabelText("Name"));
    await browser.type(screen.getByLabelText("Name"), "Work updated");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.updateTaskList).toHaveBeenCalledWith(
        secondId,
        expect.objectContaining({ expectedRevision: 4, name: "Work updated" }),
      ),
    );

    const listConflict = {
      code: "task_list_has_active_contents" as const,
      currentRevisions: { destinationList: null, project: null, sourceList: 9, task: null },
      openContentCounts: { projects: 1, tasks: 3 },
      resolutions: ["move_active_contents", "archive_contents_together", "cancel"] as const,
    };
    mocks.archiveTaskList.mockRejectedValueOnce(
      new ApiClientError({
        code: listConflict.code,
        details: listConflict,
        message: "Choose what happens to active contents.",
        status: 409,
      }),
    );
    await openTaskContainer(browser, "Work");
    await browser.click(screen.getByRole("button", { name: "Archive List" }));
    expect(await screen.findByText(/1 open Projects and 3 open Tasks/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Move them to another List or archive the List and its contents together.",
    );
    expect(screen.getByRole("button", { name: "Move active contents" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Archive contents together" })).toBeInTheDocument();
    await browser.selectOptions(screen.getByLabelText("Destination List"), id);
    await browser.click(screen.getByRole("button", { name: "Move active contents" }));
    await waitFor(() =>
      expect(mocks.archiveTaskList).toHaveBeenLastCalledWith(secondId, {
        destinationListId: id,
        expectedRevision: 9,
        resolution: "move_active_contents",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await openTaskCreation(browser, "Project");
    mocks.createTaskProject.mockRejectedValueOnce(
      new Error("A Project named Launch already exists."),
    );
    await browser.type(screen.getByLabelText("Name"), "Launch");
    await browser.click(screen.getByRole("button", { name: "Create Project" }));
    expect(
      (await screen.findAllByText(/confirm whether we could save this (list|project)/)).at(-1),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));

    const projectFetchesBeforeCreate = mocks.listTaskProjects.mock.calls.length;
    await openTaskCreation(browser, "Project");
    await browser.type(screen.getByLabelText("Name"), "Quarterly reset");
    await browser.click(screen.getByRole("button", { name: "Create Project" }));
    await waitFor(() =>
      expect(mocks.createTaskProject).toHaveBeenCalledWith(
        expect.objectContaining({ listId: secondId, name: "Quarterly reset" }),
      ),
    );
    await waitFor(() =>
      expect(mocks.listTaskProjects.mock.calls.length).toBeGreaterThan(projectFetchesBeforeCreate),
    );

    await openTaskContainer(browser, "Launch");
    await browser.clear(screen.getByLabelText("Name"));
    await browser.type(screen.getByLabelText("Name"), "Launch updated");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mocks.updateTaskProject).toHaveBeenCalledWith(
        thirdId,
        expect.objectContaining({ expectedRevision: 5, name: "Launch updated" }),
      ),
    );

    await openTaskContainer(browser, "Launch");
    await browser.selectOptions(screen.getByLabelText("Move to List"), id);
    await browser.click(screen.getByRole("button", { name: "Preview Project move" }));
    expect(await screen.findByText("3 Tasks will move")).toBeInTheDocument();
    expect(mocks.moveTaskProject).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Move Project and Tasks" }));
    await waitFor(() =>
      expect(mocks.moveTaskProject).toHaveBeenCalledWith(thirdId, {
        destinationListId: id,
        expectedRevision: 5,
        previewToken: "project-move-preview",
      }),
    );
    view.unmount();

    const completionConflict = {
      code: "task_project_has_open_tasks" as const,
      currentRevisions: {
        destinationList: null,
        project: 8,
        sourceList: 4,
        task: null,
      },
      openContentCounts: { projects: 0, tasks: 2 },
      resolutions: [
        "complete_open_tasks",
        "cancel_open_tasks",
        "move_open_tasks",
        "keep_project_open",
      ] as const,
    };
    mocks.completeTaskProject.mockRejectedValueOnce(
      new ApiClientError({
        code: completionConflict.code,
        details: completionConflict,
        message: "Choose what happens to open Tasks.",
        status: 409,
      }),
    );
    const conflictView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    expect(await screen.findByText(/The Project has 2 open Tasks/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Complete open Tasks" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel open Tasks" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move open Tasks" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Keep Project open" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Complete open Tasks" }));
    await waitFor(() =>
      expect(mocks.completeTaskProject).toHaveBeenLastCalledWith(thirdId, {
        expectedRevision: 8,
        resolution: "complete_open_tasks",
      }),
    );
    conflictView.unmount();

    const cancelView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Cancel Project" }));
    await waitFor(() =>
      expect(mocks.cancelTaskProject).toHaveBeenCalledWith(thirdId, { expectedRevision: 5 }),
    );
    cancelView.unmount();

    const archiveView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Archive Project" }));
    await waitFor(() =>
      expect(mocks.archiveTaskProject).toHaveBeenCalledWith(thirdId, { expectedRevision: 5 }),
    );
    archiveView.unmount();
  }, 20_000);

  it("applies the recoverable List archive resolution with the server revision", async () => {
    const browser = userEvent.setup();
    const conflict = {
      code: "task_list_has_active_contents" as const,
      currentRevisions: { destinationList: null, project: null, sourceList: 9, task: null },
      openContentCounts: { projects: 1, tasks: 3 },
      resolutions: ["move_active_contents", "archive_contents_together", "cancel"] as const,
    };
    const rejectWithConflict = () =>
      mocks.archiveTaskList.mockRejectedValueOnce(
        new ApiClientError({
          code: conflict.code,
          details: conflict,
          message: "Choose what happens to active contents.",
          status: 409,
        }),
      );

    rejectWithConflict();
    const moveView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Work");
    await browser.click(screen.getByRole("button", { name: "Archive List" }));
    await browser.selectOptions(screen.getByLabelText("Destination List"), id);
    await browser.click(screen.getByRole("button", { name: "Move active contents" }));
    await waitFor(() =>
      expect(mocks.archiveTaskList).toHaveBeenLastCalledWith(secondId, {
        destinationListId: id,
        expectedRevision: 9,
        resolution: "move_active_contents",
      }),
    );
    moveView.unmount();

    rejectWithConflict();
    const archiveTogetherView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Work");
    await browser.click(screen.getByRole("button", { name: "Archive List" }));
    await browser.click(screen.getByRole("button", { name: "Archive contents together" }));
    await waitFor(() =>
      expect(mocks.archiveTaskList).toHaveBeenLastCalledWith(secondId, {
        expectedRevision: 9,
        resolution: "archive_contents_together",
      }),
    );
    archiveTogetherView.unmount();
  });

  it("resolves Project completion without inventing child outcomes", async () => {
    const browser = userEvent.setup();
    const destinationProject = {
      ...launchTaskProject,
      id: task.id,
      listId: id,
      name: "Inbox follow-through",
      source: {
        ...launchTaskProject.source,
        remoteId: task.id,
      },
    };
    mocks.listTaskProjects.mockResolvedValue({
      items: [launchTaskProject, destinationProject],
      nextCursor: null,
    });
    const conflict = {
      code: "task_project_has_open_tasks" as const,
      currentRevisions: {
        destinationList: null,
        project: 8,
        sourceList: 4,
        task: null,
      },
      openContentCounts: { projects: 0, tasks: 2 },
      resolutions: [
        "complete_open_tasks",
        "cancel_open_tasks",
        "move_open_tasks",
        "keep_project_open",
      ] as const,
    };
    const rejectWithConflict = () =>
      mocks.completeTaskProject.mockRejectedValueOnce(
        new ApiClientError({
          code: conflict.code,
          details: conflict,
          message: "Choose what happens to open Tasks.",
          status: 409,
        }),
      );

    rejectWithConflict();
    const cancelView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    await browser.click(await screen.findByRole("button", { name: "Cancel open Tasks" }));
    await waitFor(() =>
      expect(mocks.completeTaskProject).toHaveBeenLastCalledWith(thirdId, {
        expectedRevision: 8,
        resolution: "cancel_open_tasks",
      }),
    );
    cancelView.unmount();

    rejectWithConflict();
    const moveView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    await browser.selectOptions(await screen.findByLabelText("Destination List"), id);
    await browser.selectOptions(screen.getByLabelText("Destination Project"), task.id);
    await browser.click(screen.getByRole("button", { name: "Move open Tasks" }));
    await waitFor(() =>
      expect(mocks.completeTaskProject).toHaveBeenLastCalledWith(thirdId, {
        destinationListId: id,
        destinationProjectId: task.id,
        expectedRevision: 8,
        resolution: "move_open_tasks",
      }),
    );
    moveView.unmount();

    rejectWithConflict();
    const keepView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    await browser.click(await screen.findByRole("button", { name: "Keep Project open" }));
    await waitFor(() =>
      expect(mocks.completeTaskProject).toHaveBeenLastCalledWith(thirdId, {
        expectedRevision: 8,
        resolution: "keep_project_open",
      }),
    );
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Launch");
    keepView.unmount();
  });

  it("keeps Task and Project move previews recoverable", async () => {
    const browser = userEvent.setup();
    const placedTask = { ...task, listId: secondId, projectId: thirdId };
    mocks.listTasks.mockResolvedValue({ items: [placedTask], nextCursor: null });
    mocks.previewTaskMove.mockResolvedValueOnce({
      destinationListId: id,
      destinationListRevision: 2,
      destinationProjectId: null,
      destinationProjectRevision: null,
      detachedProjectId: thirdId,
      previewToken: "detach-preview",
      sourceListId: secondId,
      sourceListRevision: 4,
      sourceProjectId: thirdId,
      taskId: task.id,
      taskRevision: 7,
    });
    const taskView = setup(`/tasks?list=${secondId}&project=${thirdId}`);
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.selectOptions(screen.getByLabelText("List"), id);
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await browser.click(await screen.findByRole("button", { name: "Keep current placement" }));
    expect(mocks.moveTask).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("Refine task");
    expect(screen.getByLabelText("List")).toHaveValue(secondId);
    expect(screen.getByLabelText("Project")).toHaveValue(thirdId);
    taskView.unmount();

    mocks.listTasks.mockResolvedValue({ items: [task], nextCursor: null });
    mocks.moveTaskProject.mockRejectedValueOnce(new Error("Project move became stale"));
    const projectView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.selectOptions(screen.getByLabelText("Move to List"), id);
    await browser.click(screen.getByRole("button", { name: "Preview Project move" }));
    await browser.click(await screen.findByRole("button", { name: "Move Project and Tasks" }));
    expect(
      await screen.findByText(/confirm whether we could move this project/),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Keep current List" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Launch");
    projectView.unmount();
  });

  it("keeps List and Project edits recoverable after public API failures", async () => {
    const browser = userEvent.setup();

    mocks.updateTaskList.mockRejectedValueOnce(new Error("List update needs a retry"));
    const listView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Work");
    await browser.clear(screen.getByLabelText("Name"));
    await browser.type(screen.getByLabelText("Name"), "Work retry");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/confirm whether we could save this list/)).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.updateTaskList).toHaveBeenLastCalledWith(
      secondId,
      expect.objectContaining({ expectedRevision: 4, name: "Work retry" }),
    );
    listView.unmount();

    mocks.updateTaskProject.mockRejectedValueOnce(new Error("Project update needs a retry"));
    const projectView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.clear(screen.getByLabelText("Name"));
    await browser.type(screen.getByLabelText("Name"), "Launch retry");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText(/confirm whether we could save this project/),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.updateTaskProject).toHaveBeenLastCalledWith(
      thirdId,
      expect.objectContaining({ expectedRevision: 5, name: "Launch retry" }),
    );
    projectView.unmount();

    mocks.previewTaskProjectMove.mockRejectedValueOnce(new Error("Project preview needs a retry"));
    const previewView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.selectOptions(screen.getByLabelText("Move to List"), id);
    await browser.click(screen.getByRole("button", { name: "Preview Project move" }));
    expect(await screen.findByText(/Couldn’t preview this project move/)).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Preview Project move" }));
    expect(await screen.findByText("3 Tasks will move")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Keep current List" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Launch");
    previewView.unmount();
  }, 15_000);

  it("keeps List and Project lifecycle failures inside their editors", async () => {
    const browser = userEvent.setup();

    mocks.archiveTaskList.mockRejectedValueOnce(new Error("List archive needs a retry"));
    const listView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Work");
    await browser.click(screen.getByRole("button", { name: "Archive List" }));
    expect(
      await screen.findByText(/confirm whether we could archive this list/),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Work");
    listView.unmount();

    mocks.completeTaskProject.mockRejectedValueOnce(new Error("Project completion needs a retry"));
    const projectView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    expect(
      await screen.findByText(/confirm whether we could update this project/),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Launch");
    projectView.unmount();

    mocks.completeTask.mockRejectedValueOnce(new Error("Task completion needs a retry"));
    const taskView = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("checkbox", { name: "Complete Draft brief" }));
    expect(await screen.findByText(/Couldn’t confirm this completion/)).toBeInTheDocument();
    expect(screen.getByText("Draft brief")).toBeInTheDocument();
    taskView.unmount();
  });

  it("keeps the Tasks workspace actionable when Project navigation fails", async () => {
    mocks.listTaskProjects.mockRejectedValueOnce(new Error("Projects are temporarily unavailable"));
    const view = setup("/tasks");
    await recoverRead();
    expect(
      within(screen.getByRole("complementary", { name: "Tasks Sidebar" })).queryByRole("status"),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("complementary", { name: "Tasks Sidebar" })).queryByText(
        /Couldn’t load/,
      ),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create in Tasks" })).toBeInTheDocument();
    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Complete Draft brief" })).toBeEnabled();
    view.unmount();
  });

  it("keeps Task move failures recoverable and Project moves optional", async () => {
    const browser = userEvent.setup();
    const placedTask = { ...task, listId: secondId, projectId: thirdId };
    mocks.listTasks.mockResolvedValue({ items: [placedTask], nextCursor: null });
    mocks.previewTaskMove.mockResolvedValueOnce({
      destinationListId: id,
      destinationListRevision: 2,
      destinationProjectId: null,
      destinationProjectRevision: null,
      detachedProjectId: thirdId,
      previewToken: "failed-detach-preview",
      sourceListId: secondId,
      sourceListRevision: 4,
      sourceProjectId: thirdId,
      taskId: task.id,
      taskRevision: 3,
    });
    mocks.moveTask.mockRejectedValueOnce(new Error("Task move needs a retry"));
    const taskView = setup(`/tasks?list=${secondId}&project=${thirdId}`);
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.selectOptions(screen.getByLabelText("List"), id);
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await browser.click(await screen.findByRole("button", { name: "Move and detach Project" }));
    const moveDialog = screen.getByRole("dialog");
    expect(
      await screen.findByText(/confirm whether we could move and save this task/),
    ).toBeInTheDocument();
    expect(moveDialog).toHaveTextContent("Move Task without its Project?");
    await browser.click(screen.getByRole("button", { name: "Move and detach Project" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    taskView.unmount();

    mocks.listTasks.mockResolvedValue({ items: [task], nextCursor: null });
    const conflict = {
      code: "task_project_has_open_tasks" as const,
      currentRevisions: { destinationList: null, project: 8, sourceList: 4, task: null },
      openContentCounts: { projects: 0, tasks: 2 },
      resolutions: [
        "complete_open_tasks",
        "cancel_open_tasks",
        "move_open_tasks",
        "keep_project_open",
      ] as const,
    };
    mocks.completeTaskProject.mockRejectedValueOnce(
      new ApiClientError({
        code: conflict.code,
        details: conflict,
        message: "Choose what happens to open Tasks.",
        status: 409,
      }),
    );
    const projectView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    await browser.selectOptions(await screen.findByLabelText("Destination List"), id);
    await browser.click(screen.getByRole("button", { name: "Move open Tasks" }));
    await waitFor(() =>
      expect(mocks.completeTaskProject).toHaveBeenLastCalledWith(thirdId, {
        destinationListId: id,
        expectedRevision: 8,
        resolution: "move_open_tasks",
      }),
    );
    projectView.unmount();
  });

  it("closes each Tasks organization editor without mutating material", async () => {
    const browser = userEvent.setup();
    const view = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    for (const name of ["Manage Work", "Manage Launch", "Open Draft brief"]) {
      if (name.startsWith("Manage ")) await openTaskContainer(browser, name.replace("Manage ", ""));
      else await browser.click(screen.getByRole("button", { name }));
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      await browser.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    }
    expect(mocks.updateTaskList).not.toHaveBeenCalled();
    expect(mocks.updateTaskProject).not.toHaveBeenCalled();
    expect(mocks.updateTask).not.toHaveBeenCalled();
    view.unmount();
  });

  it("captures List and Project context while their saves are pending", async () => {
    const browser = userEvent.setup();
    const view = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");

    let resolveList: ((value: typeof workTaskList) => void) | undefined;
    mocks.createTaskList.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveList = resolve;
        }),
    );
    await openTaskCreation(browser, "List");
    await browser.type(screen.getByLabelText("Name"), "Household");
    await browser.type(screen.getByLabelText("Description"), "Shared household commitments");
    await browser.click(screen.getByRole("button", { name: "Create List" }));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(mocks.createTaskList).toHaveBeenLastCalledWith({
      color: null,
      description: "Shared household commitments",
      icon: "list",
      name: "Household",
    });
    resolveList?.(workTaskList);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    let resolveProject: ((value: typeof launchTaskProject) => void) | undefined;
    mocks.createTaskProject
      .mockRejectedValueOnce(new Error("Project creation needs a retry"))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveProject = resolve;
          }),
      );
    await openTaskCreation(browser, "Project");
    await browser.type(screen.getByLabelText("Name"), "Kitchen reset");
    await browser.type(screen.getByLabelText("Why it matters"), "Make daily cleanup lighter");
    fireEvent.change(screen.getByLabelText("Target date"), { target: { value: "2026-08-30" } });
    await browser.type(screen.getByLabelText("Notes"), "Start with the pantry");
    await browser.click(screen.getByRole("button", { name: "Create Project" }));
    expect(
      await screen.findByText(/confirm whether we could save this project/),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Create Project" }));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(mocks.createTaskProject).toHaveBeenLastCalledWith({
      listId: secondId,
      name: "Kitchen reset",
      notes: "Start with the pantry",
      targetDate: "2026-08-30",
      why: "Make daily cleanup lighter",
    });
    resolveProject?.(launchTaskProject);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    view.unmount();
  });

  it("captures an explicitly selected Task Project", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.type(screen.getByLabelText("Task"), "Prepare launch checklist");
    await browser.selectOptions(screen.getByLabelText("List"), secondId);
    await browser.selectOptions(screen.getByLabelText("Project"), thirdId);
    await browser.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() =>
      expect(mocks.createTask).toHaveBeenLastCalledWith(
        expect.objectContaining({ listId: secondId, projectId: thirdId }),
      ),
    );
    view.unmount();
  });

  it("captures a Task with its default Inbox placement and trimmed optional material", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.type(screen.getByLabelText("Task"), "Inbox capture");
    await browser.click(screen.getByText("More details"));
    await browser.type(screen.getByLabelText("Why it matters"), "   ");
    await browser.type(screen.getByLabelText("Notes"), "   ");
    await browser.type(screen.getByLabelText("Tags"), "alpha, , beta");
    await browser.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() =>
      expect(mocks.createTask).toHaveBeenLastCalledWith({
        dueAt: null,
        estimateMinutes: null,
        lifecycle: "open",
        listId: id,
        notes: null,
        priority: "medium",
        scheduledAt: null,
        tags: ["alpha", "beta"],
        timezone: null,
        title: "Inbox capture",
        why: null,
      }),
    );
    view.unmount();
  });

  it("describes Task placement without inventing missing containers", async () => {
    const noPlacement = {
      ...task,
      dueAt: null,
      estimateMinutes: null,
      id: "77777777-7777-4777-8777-777777777777",
      listId: "99999999-9999-4999-8999-999999999999",
      notes: null,
      projectId: null,
      title: "Unresolved placement",
    };
    mocks.listTasks.mockResolvedValue({
      items: [
        { ...task, id: thirdId, listId: secondId, projectId: thirdId, title: "Both containers" },
        { ...task, id: secondId, listId: secondId, title: "List container" },
        {
          ...task,
          id: "66666666-6666-4666-8666-666666666666",
          listId: noPlacement.listId,
          projectId: thirdId,
          title: "Project container",
        },
        noPlacement,
      ],
      nextCursor: null,
    });
    const view = setup("/tasks?view=today");
    await screen.findByText("Both containers");
    const taskRows = within(screen.getByRole("main"));
    const bothRow = taskRows.getByText("Both containers").closest('[role="listitem"]');
    const listRow = taskRows.getByText("List container").closest('[role="listitem"]');
    expect(bothRow).not.toBeNull();
    expect(listRow).not.toBeNull();
    expect(within(bothRow as HTMLElement).getByText(/Work \/ Launch/)).toBeInTheDocument();
    expect(
      within(listRow as HTMLElement).getByRole("button", { name: "Open List container" }),
    ).toHaveTextContent("Work · 30 min");
    view.unmount();
  });

  it("dismisses a Task List archive conflict without committing a choice", async () => {
    const browser = userEvent.setup();
    const listConflict = {
      code: "task_list_has_active_contents" as const,
      currentRevisions: { destinationList: null, project: null, sourceList: 9, task: null },
      openContentCounts: { projects: 1, tasks: 3 },
      resolutions: ["move_active_contents", "archive_contents_together", "cancel"] as const,
    };
    mocks.archiveTaskList.mockRejectedValueOnce(
      new ApiClientError({
        code: listConflict.code,
        details: listConflict,
        message: "Choose what happens to active contents.",
        status: 409,
      }),
    );
    const listView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Work");
    await browser.click(screen.getByRole("button", { name: "Archive List" }));
    await screen.findByText("Choose what happens to active contents");
    await browser.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.archiveTaskList).toHaveBeenCalledTimes(1);
    listView.unmount();
  });

  it("dismisses a Project completion conflict without committing a choice", async () => {
    const browser = userEvent.setup();
    const completionConflict = {
      code: "task_project_has_open_tasks" as const,
      currentRevisions: { destinationList: null, project: 8, sourceList: 4, task: null },
      openContentCounts: { projects: 0, tasks: 2 },
      resolutions: [
        "complete_open_tasks",
        "cancel_open_tasks",
        "move_open_tasks",
        "keep_project_open",
      ] as const,
    };
    mocks.completeTaskProject.mockRejectedValueOnce(
      new ApiClientError({
        code: completionConflict.code,
        details: completionConflict,
        message: "Choose what happens to open Tasks.",
        status: 409,
      }),
    );
    const completionView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.click(screen.getByRole("button", { name: "Complete Project" }));
    await screen.findByText("Choose what happens to open Tasks");
    await browser.keyboard("{Escape}");
    expect(screen.queryByText("Choose what happens to open Tasks")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Launch");
    expect(mocks.completeTaskProject).toHaveBeenCalledTimes(1);
    completionView.unmount();
  });

  it("dismisses a Project move preview without moving the Project", async () => {
    const browser = userEvent.setup();
    const previewView = setup(`/tasks?list=${secondId}`);
    await screen.findByText("Draft brief");
    await openTaskContainer(browser, "Launch");
    await browser.selectOptions(screen.getByLabelText("Move to List"), id);
    await browser.click(screen.getByRole("button", { name: "Preview Project move" }));
    await screen.findByText("Move Project?");
    await browser.keyboard("{Escape}");
    expect(screen.queryByText("Move Project?")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Manage Launch");
    expect(mocks.moveTaskProject).not.toHaveBeenCalled();
    previewView.unmount();
  });

  it("dismisses a Task move preview without detaching its Project", async () => {
    const browser = userEvent.setup();
    const placedTask = { ...task, listId: secondId, projectId: thirdId };
    mocks.listTasks.mockResolvedValue({ items: [placedTask], nextCursor: null });
    mocks.previewTaskMove.mockResolvedValueOnce({
      destinationListId: id,
      destinationListRevision: 2,
      destinationProjectId: null,
      destinationProjectRevision: null,
      detachedProjectId: thirdId,
      previewToken: "dismiss-detach-preview",
      sourceListId: secondId,
      sourceListRevision: 4,
      sourceProjectId: thirdId,
      taskId: task.id,
      taskRevision: 3,
    });
    const taskMoveView = setup(`/tasks?list=${secondId}&project=${thirdId}`);
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.selectOptions(screen.getByLabelText("List"), id);
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await screen.findByText("Move Task without its Project?");
    await browser.keyboard("{Escape}");
    expect(screen.queryByText("Move Task without its Project?")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Refine task");
    expect(mocks.moveTask).not.toHaveBeenCalled();
    taskMoveView.unmount();
  });

  it("communicates Tasks pagination while the next page is pending", async () => {
    const browser = userEvent.setup();
    let resolveNextPage:
      | ((value: { items: (typeof task)[]; nextCursor: null }) => void)
      | undefined;
    mocks.listTasks.mockImplementation((query) => {
      if (query.cursor === "tasks-next" && query.listId === id) {
        return new Promise((resolve) => {
          resolveNextPage = resolve;
        });
      }
      return Promise.resolve({
        items: [task],
        nextCursor: query.listId === id ? "tasks-next" : null,
      });
    });
    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Load more items" }));
    expect(screen.getByRole("button", { name: "Loading more…" })).toBeDisabled();
    resolveNextPage?.({
      items: [{ ...task, id: thirdId, title: "Next page Task" }],
      nextCursor: null,
    });
    expect(await screen.findByText("Next page Task")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more items" })).not.toBeInTheDocument();
    view.unmount();
  });

  it("keeps loaded Tasks visible and retries a failed next page", async () => {
    const browser = userEvent.setup();
    let nextPageAttempts = 0;
    mocks.listTasks.mockImplementation((query) => {
      if (query.cursor === "tasks-next" && query.listId === id) {
        nextPageAttempts += 1;
        return nextPageAttempts === 1
          ? Promise.reject(new Error("More Tasks are temporarily unavailable"))
          : Promise.resolve({
              items: [{ ...task, id: thirdId, title: "Recovered next page Task" }],
              nextCursor: null,
            });
      }
      return Promise.resolve({
        items: [task],
        nextCursor: query.listId === id ? "tasks-next" : null,
      });
    });

    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Load more items" }));
    await waitFor(() =>
      expect(mocks.listTaskWorkspace).toHaveBeenCalledWith(
        expect.objectContaining({ cursor: "tasks-next", listId: id }),
      ),
    );

    expect(await readRecovery()).toBeInTheDocument();
    expect(screen.getByText("Draft brief")).toBeInTheDocument();
    await browser.click(within(await readRecovery()).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Recovered next page Task")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry loading more items" })).toBeNull();
    view.unmount();
  });

  it("canonicalizes Inbox and rewrites a mismatched List to the selected Project's List", async () => {
    const browser = userEvent.setup();
    const inboxView = setup(`/tasks?list=${id}`);
    await screen.findByText("Draft brief");
    await waitFor(() => expect(inboxView.location.value).toBe("/tasks"));
    inboxView.unmount();

    const projectTask = { ...task, listId: secondId, projectId: thirdId };
    mocks.listTasks.mockResolvedValue({ items: [projectTask], nextCursor: null });
    const projectView = setup(`/tasks?list=${id}&project=${thirdId}`);
    await screen.findByText("Draft brief");
    await waitFor(() =>
      expect(projectView.location.value).toBe(`/tasks?list=${secondId}&project=${thirdId}`),
    );
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    expect(screen.getByLabelText("List")).toHaveValue(secondId);
    expect(screen.getByLabelText("Project")).toHaveValue(thirdId);
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    projectView.unmount();
  });

  it("uses revision-guarded Tasks lifecycle, Trash, and restore actions", async () => {
    const browser = userEvent.setup();
    const openView = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.click(screen.getByRole("button", { name: "Cancel task" }));
    await waitFor(() =>
      expect(mocks.cancelTask).toHaveBeenCalledWith(task.id, { expectedRevision: 3 }),
    );
    openView.unmount();

    mocks.listTasks.mockResolvedValue({
      items: [{ ...task, cancelledAt: now, lifecycle: "cancelled" }],
      nextCursor: null,
    });
    const cancelledView = setup("/tasks?view=cancelled");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.click(screen.getByRole("button", { name: "Reopen task" }));
    await waitFor(() =>
      expect(mocks.reopenTask).toHaveBeenCalledWith(task.id, { expectedRevision: 3 }),
    );
    cancelledView.unmount();

    mocks.listTasks.mockResolvedValue({
      items: [{ ...task, deletedAt: now }],
      nextCursor: null,
    });
    const trashView = setup("/tasks?view=trash");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("In Trash · Restore to make changes.");
    await browser.click(screen.getByRole("button", { name: "Restore" }));
    await waitFor(() =>
      expect(mocks.restoreTask).toHaveBeenCalledWith(task.id, { expectedRevision: 3 }),
    );
    trashView.unmount();
  });

  it("completes Tasks from both the row and lifecycle dialog", async () => {
    const browser = userEvent.setup();
    const openView = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.click(screen.getByRole("button", { name: "Complete task" }));
    await waitFor(() =>
      expect(mocks.completeTask).toHaveBeenLastCalledWith(task.id, { expectedRevision: 3 }),
    );
    openView.unmount();

    const completedTask = { ...task, completedAt: now, lifecycle: "completed" as const };
    mocks.listTasks.mockResolvedValue({ items: [completedTask], nextCursor: null });
    const completedView = setup("/tasks?view=completed");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("checkbox", { name: "Reopen Draft brief" }));
    await waitFor(() =>
      expect(mocks.reopenTask).toHaveBeenLastCalledWith(task.id, { expectedRevision: 3 }),
    );
    completedView.unmount();
  });

  it("captures Tasks without schedules cleanly and communicates a pending save", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.type(screen.getByLabelText("Task"), "Unscheduled capture");
    let resolveCreate: ((value: typeof task) => void) | undefined;
    mocks.createTask.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    await browser.click(screen.getByRole("button", { name: "Create task" }));
    expect(screen.getByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(mocks.createTask).toHaveBeenCalledWith(
      expect.objectContaining({
        dueAt: null,
        estimateMinutes: null,
        scheduledAt: null,
        timezone: null,
      }),
    );
    resolveCreate?.(task);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.type(screen.getByLabelText("Task"), "Reserved capture");
    fireEvent.change(screen.getByLabelText("Reserved time"), {
      target: { value: "2026-07-14T09:00" },
    });
    await browser.click(screen.getByRole("button", { name: "Create task" }));
    await waitFor(() =>
      expect(mocks.createTask).toHaveBeenLastCalledWith(
        expect.objectContaining({
          scheduledAt: "2026-07-14T09:00:00.000Z",
          timezone: "UTC",
        }),
      ),
    );
    view.unmount();
  });

  it("edits Tasks and renders failures without hiding Task metadata", async () => {
    const browser = userEvent.setup();
    const first = setup("/tasks");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Refine task");
    expect(screen.getByLabelText("Task")).toHaveValue("Draft brief");
    expect(screen.getByLabelText("Notes")).toHaveValue("Keep it concise");
    expect(screen.getByLabelText("Tags")).toHaveValue("planning");
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    mocks.updateTask.mockRejectedValueOnce(new Error("Task update failed"));
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      await screen.findByText(/Couldn’t confirm whether we could save this task/),
    ).toBeInTheDocument();
    first.unmount();

    mocks.listTasks.mockResolvedValue({ items: [{ ...task, tags: [] }], nextCursor: null });
    mocks.trashTask.mockRejectedValue(new Error("Task trash failed"));
    const second = setup("/tasks");
    await screen.findByText("Draft brief");
    expect(screen.queryByLabelText("Task tags")).not.toBeInTheDocument();
    expect(screen.getByText("High priority")).toHaveClass("sr-only");
    await browser.click(screen.getByRole("button", { name: "Open Draft brief" }));
    await browser.click(screen.getByRole("button", { name: "Move to Trash" }));
    await waitFor(() =>
      expect(mocks.trashTask).toHaveBeenCalledWith(task.id, { expectedRevision: task.revision }),
    );
    second.unmount();
  });

  it("keeps Tasks views useful when loading fails or there is nothing to organize", async () => {
    const loadWorkspace = mocks.listTaskWorkspace.getMockImplementation();
    if (!loadWorkspace) throw new Error("Missing task workspace fixture implementation.");
    const pendingWorkspace = new Promise<Awaited<ReturnType<typeof mocks.listTaskWorkspace>>>(
      () => undefined,
    );
    mocks.listTaskWorkspace.mockImplementation((query) =>
      query.view === "today" ? pendingWorkspace : loadWorkspace(query),
    );
    const loading = setup("/tasks?view=today");
    await waitFor(() =>
      expect(screen.getByRole("status", { name: "Loading tasks" })).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(mocks.listTaskWorkspace).toHaveBeenCalledWith({
        sort: "default",
        group: "none",
        limit: 50,
        view: "today",
      }),
    );
    loading.unmount();
    mocks.listTaskWorkspace.mockImplementation(loadWorkspace);

    mocks.listTasks.mockRejectedValue(new Error("Tasks are temporarily unavailable"));
    const failed = setup("/tasks?view=upcoming");
    expect(await readRecovery()).toBeInTheDocument();
    failed.unmount();

    mocks.listTasks.mockResolvedValue({ items: [], nextCursor: null });
    const empty = setup("/tasks?view=scheduled");
    await waitFor(() =>
      expect(empty.location.value).toBe("/tasks?view=all&reserved=scheduled&sort=reserved"),
    );
    expect(await screen.findByText("No matching items")).toBeInTheDocument();
    expect(screen.getByText("Try another filter or search.")).toBeInTheDocument();
    expect(empty.location.value).toBe("/tasks?view=all&reserved=scheduled&sort=reserved");
    expect(mocks.listTaskWorkspace).toHaveBeenCalledWith({
      group: "none",
      limit: 50,
      view: "all",
      reserved: "scheduled",
      sort: "reserved",
    });
    empty.unmount();

    mocks.listTasks.mockResolvedValue({ items: [], nextCursor: null });
    const completed = setup("/tasks?view=completed");
    expect(await screen.findByText("No matching items")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "History" })).toHaveAttribute("aria-current", "page");
    expect(completed.location.value).toBe("/tasks?view=history&status=completed");
    expect(mocks.listTaskWorkspace).toHaveBeenCalledWith({
      sort: "default",
      group: "none",
      limit: 50,
      view: "history",
      status: "completed",
    });
    completed.unmount();
  });

  it("paginates Tasks organization and opens archived containers through explicit history URLs", async () => {
    const archivedList = { ...workTaskList, archivedAt: now, availability: "archived" as const };
    const archivedProject = {
      ...launchTaskProject,
      archivedAt: now,
      availability: "archived" as const,
    };
    mocks.listTaskLists.mockImplementation(async (query) =>
      query?.cursor === "lists-2"
        ? { items: [inboxTaskList, archivedList], nextCursor: null }
        : { items: [], nextCursor: "lists-2" },
    );
    mocks.listTaskProjects.mockImplementation(async (query) =>
      query?.cursor === "projects-2"
        ? { items: [archivedProject], nextCursor: null }
        : { items: [], nextCursor: "projects-2" },
    );
    mocks.listTasks.mockImplementation(async (query) =>
      query.cursor === "tasks-2"
        ? { items: [{ ...task, id: thirdId, title: "Second page task" }], nextCursor: null }
        : { items: [task], nextCursor: "tasks-2" },
    );

    const view = setup("/tasks");
    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    expect(mocks.listTaskLists).toHaveBeenCalledWith({ cursor: "lists-2", limit: 100 });
    expect(mocks.listTaskProjects).toHaveBeenCalledWith({ cursor: "projects-2", limit: 100 });
    await userEvent.setup().click(screen.getByRole("button", { name: "Load more items" }));
    await waitFor(() =>
      expect(mocks.listTaskWorkspace).toHaveBeenCalledWith(
        expect.objectContaining({ cursor: "tasks-2", limit: 50 }),
      ),
    );
    expect(await screen.findByText("Second page task")).toBeInTheDocument();
    view.unmount();

    mocks.listTasks.mockResolvedValue({ items: [task], nextCursor: null });
    const archivedView = setup("/tasks?archive=all");
    expect(await screen.findByRole("list", { name: "Archive" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Work" })).toHaveAttribute(
      "href",
      `/tasks?archive=list&list=${secondId}`,
    );
    await userEvent.setup().click(screen.getByRole("link", { name: "Launch" }));
    await waitFor(() =>
      expect(archivedView.location.value).toBe(`/tasks?archive=project&project=${thirdId}`),
    );
    await waitFor(() =>
      expect(mocks.listTasks).toHaveBeenCalledWith({
        includeUnavailableProject: true,
        limit: 100,
        projectId: thirdId,
      }),
    );
    archivedView.unmount();

    const archivedListView = setup(`/tasks?archive=list&list=${secondId}`);
    expect(await screen.findByRole("button", { name: "Tasks view: Work" })).toBeInTheDocument();
    expect(archivedListView.location.value).toBe(`/tasks?archive=list&list=${secondId}`);
    expect(mocks.listTasks).toHaveBeenLastCalledWith({
      limit: 100,
      listId: secondId,
    });
    archivedListView.unmount();
  });

  it("explains an empty Tasks archive", async () => {
    mocks.listTaskLists.mockResolvedValue({
      items: [inboxTaskList, workTaskList],
      nextCursor: null,
    });
    mocks.listTaskProjects.mockResolvedValue({ items: [launchTaskProject], nextCursor: null });

    const view = setup("/tasks?archive=all");
    expect(await screen.findByRole("list", { name: "Archive" })).toBeInTheDocument();
    expect(await screen.findByText("Archive is empty")).toBeInTheDocument();
    expect(
      screen.getByText("Archived lists and finished projects will appear here."),
    ).toBeInTheDocument();
    view.unmount();
  });

  it("canonicalizes Tasks project-only and mixed workspace URLs", async () => {
    const projectOnly = setup(`/tasks?project=${thirdId}`);
    await screen.findByText("Draft brief");
    await waitFor(() =>
      expect(new URLSearchParams(projectOnly.location.value.split("?")[1]).get("list")).toBe(
        secondId,
      ),
    );
    projectOnly.unmount();

    const mixed = setup(`/tasks?view=today&list=${secondId}&project=${thirdId}`);
    await screen.findByText("Draft brief");
    expect(mixed.location.value).toBe(`/tasks?view=today&list=${secondId}&project=${thirdId}`);
    expect(latestTaskPageRequest()).toEqual({
      sort: "default",
      group: "none",
      view: "today",
      kind: "task",
      listId: secondId,
      projectId: thirdId,
      limit: 50,
    });
    mixed.unmount();
  });

  it("keeps unavailable Tasks Projects out of ordinary navigation and destinations", async () => {
    const archivedList = { ...workTaskList, archivedAt: now, availability: "archived" as const };
    mocks.listTaskProjects.mockResolvedValue({
      items: [
        launchTaskProject,
        {
          ...launchTaskProject,
          archivedAt: now,
          availability: "archived" as const,
          id: "44444444-4444-4444-8444-444444444444",
          listId: id,
          name: "Archived Project",
        },
        {
          ...launchTaskProject,
          completedAt: now,
          id: "55555555-5555-4555-8555-555555555555",
          lifecycle: "completed" as const,
          listId: id,
          name: "Completed Project",
        },
        {
          ...launchTaskProject,
          cancelledAt: now,
          id: "66666666-6666-4666-8666-666666666666",
          lifecycle: "cancelled" as const,
          listId: id,
          name: "Cancelled Project",
        },
      ],
      nextCursor: null,
    });
    mocks.listTaskLists.mockResolvedValue({
      items: [inboxTaskList, archivedList],
      nextCursor: null,
    });
    const browser = userEvent.setup();
    const view = setup(`/tasks?project=${thirdId}`);
    await screen.findByText("Draft brief");
    await waitFor(() => expect(view.location.value).toBe("/tasks"));
    const sidebar = screen.getByRole("complementary", { name: "Tasks Sidebar" });
    for (const name of ["Launch", "Archived Project", "Completed Project", "Cancelled Project"]) {
      expect(within(sidebar).queryByRole("link", { name })).not.toBeInTheDocument();
    }
    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled());
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    for (const name of ["Launch", "Archived Project", "Completed Project", "Cancelled Project"]) {
      expect(screen.getByLabelText("Project")).not.toHaveTextContent(name);
    }
    expect(mocks.listTaskWorkspace).not.toHaveBeenCalledWith(
      expect.objectContaining({ listId: archivedList.id }),
    );
    view.unmount();
  });

  it("retries named Tasks workspace dependencies after initial load failures", async () => {
    const browser = userEvent.setup();

    mocks.listTaskLists.mockRejectedValueOnce(new Error("Lists are temporarily unavailable"));
    const listFailure = setup("/tasks");
    await recoverRead();
    expect(
      within(screen.getByRole("complementary", { name: "Tasks Sidebar" })).queryByRole("status"),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("complementary", { name: "Tasks Sidebar" })).queryByText(
        /Couldn’t load/,
      ),
    ).not.toBeInTheDocument();
    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    listFailure.unmount();

    mocks.listTaskProjects.mockRejectedValueOnce(new Error("Projects are temporarily unavailable"));
    const projectFailure = setup("/tasks");
    await recoverRead();
    expect(
      within(screen.getByRole("complementary", { name: "Tasks Sidebar" })).queryByRole("status"),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("complementary", { name: "Tasks Sidebar" })).queryByText(
        /Couldn’t load/,
      ),
    ).not.toBeInTheDocument();
    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    projectFailure.unmount();

    let failedTaskPage = false;
    mocks.listTasks.mockImplementation((query) => {
      if (query.listId === id && query.limit !== 1 && !failedTaskPage) {
        failedTaskPage = true;
        return Promise.reject(new Error("Tasks are temporarily unavailable"));
      }
      return Promise.resolve({ items: [task], nextCursor: null });
    });
    const taskFailure = setup("/tasks");
    expect(await readRecovery()).toBeInTheDocument();
    await browser.click(within(await readRecovery()).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Draft brief")).toBeInTheDocument();
    taskFailure.unmount();
  });

  it("shows Tasks capture dependency failures by name", async () => {
    mocks.listTaskLists.mockRejectedValue(new Error("Lists are temporarily unavailable"));
    const browser = userEvent.setup();
    const listFailure = setup("/tasks?view=today");
    await readRecovery();
    mocks.listTaskLists.mockResolvedValue({
      items: [inboxTaskList, workTaskList],
      nextCursor: null,
    });
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Try again" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    listFailure.unmount();

    mocks.listTaskProjects.mockRejectedValue(new Error("Projects are temporarily unavailable"));
    const projectFailure = setup("/tasks?view=today");
    await readRecovery();
    mocks.listTaskProjects.mockResolvedValue({ items: [launchTaskProject], nextCursor: null });
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Try again" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    projectFailure.unmount();
  });

  it("searches Tasks and Reminders without changing the selected workspace view", async () => {
    const browser = userEvent.setup();
    const view = setup("/tasks?view=today");
    await screen.findByText("Draft brief");
    await browser.click(screen.getByRole("combobox", { name: "Search Tasks" }));
    await browser.type(screen.getByRole("combobox", { name: "Search Tasks" }), "missing");
    expect(await screen.findByText("No matches found.")).toBeInTheDocument();
    expect(mocks.searchWorkspace).toHaveBeenCalledWith(
      "tasks",
      expect.objectContaining({ q: "missing" }),
      expect.any(AbortSignal),
    );
    expect(view.location.value).toBe("/tasks?view=today");
    expect(screen.getByText("Draft brief")).toBeInTheDocument();
    await browser.keyboard("{Escape}");
    view.unmount();
    const remindersView = setup("/reminders");
    await screen.findByText("Test reminder");
    await browser.click(screen.getByRole("combobox", { name: "Search Tasks" }));
    await browser.type(screen.getByRole("combobox", { name: "Search Tasks" }), "reviews");
    await browser.click(screen.getByRole("option", { name: /Items needing review/ }));
    expect(remindersView.location.value).toContain("review=open");
    remindersView.unmount();
  });

  it("keeps reminder rows actionable when completion or confirmed trash fails", async () => {
    const browser = userEvent.setup();
    mocks.completeReminder.mockRejectedValueOnce(new Error("Reminder completion failed"));
    const completionView = setup("/reminders");
    await screen.findByText("Test reminder");
    await browser.click(screen.getByRole("checkbox", { name: "Complete Test reminder" }));
    expect(await screen.findByText(/Test reminder: Couldn’t confirm/)).toBeInTheDocument();
    expect(mocks.completeReminder).toHaveBeenCalledWith(reminder.id, true, reminder.updatedAt);
    completionView.unmount();

    mocks.trashReminder.mockRejectedValueOnce(new Error("Reminder trash failed"));
    const deletionView = setup("/reminders");
    await screen.findByText("Test reminder");
    await browser.click(screen.getByRole("button", { name: "Test reminder options" }));
    await browser.click(screen.getByRole("menuitem", { name: "Move to Trash" }));
    expect(mocks.trashReminder).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Move to Trash" }));
    expect(await screen.findByText(/Test reminder: Couldn’t confirm/)).toBeInTheDocument();
    expect(mocks.trashReminder).toHaveBeenCalledWith(reminder.id, reminder.updatedAt);
    await browser.click(screen.getByRole("button", { name: "Return to tasks" }));
    expect(screen.getByRole("button", { name: "Test reminder options" })).toBeEnabled();
    deletionView.unmount();
  });

  it("does not invent an up-next event when something is already happening", async () => {
    mocks.getDailyBrief.mockResolvedValueOnce({
      allDay: [],
      anytime: [],
      capacity,
      completedTasks: [],
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [event],
      overdue: [],
      tasks: [],
      timeZone: "UTC",
      today: [],
      tomorrow: [],
    });
    const view = setup();
    expect(await screen.findByText("Focus block")).toBeInTheDocument();
    expect(screen.queryByText("Up next")).not.toBeInTheDocument();
    view.unmount();
  });

  it("hides the former global Reviews page", async () => {
    const view = setup("/settings?page=reviews&workspace=mail&kind=attention");
    await waitFor(() => expect(view.location.value).toBe("/settings?page=profile"));
    expect(screen.queryByRole("link", { name: "Back to Today" })).not.toBeInTheDocument();
  });

  it("keeps secondary settings searchable and highlights their parent", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=security&subpage=sessions");
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    expect(within(sidebar).getByRole("link", { name: "Security & Access" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Back to Security & Access" })).toBeInTheDocument();
    await browser.click(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("searchbox", {
        name: "Search settings",
      }),
    );
    await browser.type(
      screen.getByRole("searchbox", { name: "Search settings" }),
      "connected agents",
    );
    expect(screen.getByRole("link", { name: /Connected agents Connect/i })).toHaveAttribute(
      "href",
      "/settings?page=connections&subpage=agent-connections",
    );
  });

  it("opens subpages from a Settings context menu", async () => {
    const browser = userEvent.setup();
    const view = setup("/settings?page=profile");
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    await browser.pointer({
      target: within(sidebar).getByRole("link", { name: "Profile" }),
      keys: "[MouseRight]",
    });
    expect(within(await screen.findByRole("menu")).getByText("Profile")).toBeInTheDocument();
    await browser.click(await screen.findByRole("menuitem", { name: "Setup" }));
    await waitFor(() => expect(view.location.value).toBe("/settings?page=profile&subpage=setup"));
    expect(screen.getByRole("link", { name: "Back to Profile" })).toBeInTheDocument();
  });

  it("uses a destructive Logout action and cancels without ending the session", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=security");
    const trigger = await screen.findByRole("button", { name: "Log out" });
    expect(trigger).toHaveAttribute("data-settings-variant", "danger");
    await browser.click(trigger);
    const dialog = screen.getByRole("dialog", { name: "Log out?" });
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(mocks.logout).not.toHaveBeenCalled();
    await browser.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(mocks.logout).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps password reset behind a compact settings row", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=security");
    await browser.click(await screen.findByRole("button", { name: "Edit Password" }));
    expect(mocks.requestPasswordReset).not.toHaveBeenCalled();
    await browser.click(
      within(screen.getByRole("dialog", { name: "Change password" })).getByRole("button", {
        name: "Send link",
      }),
    );
    await waitFor(() =>
      expect(mocks.requestPasswordReset).toHaveBeenCalledWith({ email: user.email }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps the legacy account settings URL compatible", async () => {
    setup("/settings?section=account");
    expect(await screen.findByRole("heading", { name: "Profile", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Setup" })).toHaveAttribute(
      "href",
      "/settings?page=profile&subpage=setup",
    );
    expect(
      screen
        .getAllByRole("link", { name: "Profile" })
        .some((link) => link.getAttribute("aria-current") === "page"),
    ).toBe(true);
  });

  it("does not advertise placeholder automation routines in Settings", async () => {
    const view = setup("/settings?page=profile");
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    expect(within(sidebar).queryByRole("link", { name: "Automations" })).not.toBeInTheDocument();
    view.unmount();
  });

  it("edits setup preferences without reopening onboarding and can view the guided experience", async () => {
    const browser = userEvent.setup();
    sessionStorage.removeItem(`nohmi.setup-replay.${user.id}`);
    const view = setup("/settings?page=profile&subpage=setup");
    expect(await screen.findByRole("heading", { name: "Setup", level: 1 })).toBeInTheDocument();
    const tasks = screen.getByRole("switch", { name: "Tasks" });
    await browser.click(tasks);
    expect(
      screen.queryByRole("button", { name: "Save setup preferences" }),
    ).not.toBeInTheDocument();
    await waitFor(() =>
      expect(mocks.updateAccountSetup).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "preferences",
          selectedWorkspaces: user.setup.selectedWorkspaces.includes("tasks")
            ? user.setup.selectedWorkspaces.filter((workspace) => workspace !== "tasks")
            : [...user.setup.selectedWorkspaces, "tasks"],
        }),
      ),
    );
    expect(view.location.value).toBe("/settings?page=profile&subpage=setup");
    await browser.click(screen.getByRole("link", { name: "View setup experience" }));
    expect(await screen.findByRole("heading", { name: "Hi, Test." })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      await screen.findByRole("heading", { name: /What should nohmi help with/ }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "exit setup" }));
    expect(await screen.findByRole("heading", { name: "Setup", level: 1 })).toBeInTheDocument();
    expect(
      mocks.updateAccountSetup.mock.calls.every(([input]) => input.action === "preferences"),
    ).toBe(true);
    expect(sessionStorage.getItem(`nohmi.setup-replay.${user.id}`)).toBeNull();
  });

  it("presents Settings as a neutral utility destination in the shared shell", async () => {
    const view = setup("/settings?page=appearance");
    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });

    // Settings shares the workspace title and search header.
    expect(screen.getByRole("navigation", { name: "Top navigation" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Appearance", level: 1 })).toBeInTheDocument();
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("searchbox", {
        name: "Search settings",
      }),
    ).toBeInTheDocument();
    // Account utilities stay neutral and are selected separately from workspaces.
    expect(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Settings",
      }),
    ).toHaveAttribute("aria-current", "page");
    expect(screen.queryByRole("heading", { name: "Test User" })).not.toBeInTheDocument();
    expect(within(sidebar).queryByRole("button", { name: "Account menu" })).not.toBeInTheDocument();
    expect(within(sidebar).getByRole("link", { name: "Appearance" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    view.unmount();
  });

  it("returns from Settings through the workspace rail", async () => {
    const view = setup("/settings?page=appearance");
    const browser = userEvent.setup();

    await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Mail",
      }),
    );
    expect(await screen.findByRole("heading", { name: "Mail" })).toBeInTheDocument();

    view.unmount();
  });

  it("prioritizes Finance metrics and proposals without duplicating Reviews", async () => {
    configureFinanceWorkspace();
    const view = setup("/finances");
    const position = await screen.findByRole(
      "region",
      { name: "Finance key metrics" },
      { timeout: 10_000 },
    );
    expect(within(position).getByText("$250.00")).toBeInTheDocument();
    expect(within(position).getByText("$42.50")).toBeInTheDocument();
    expect(within(position).getByText("$300.00")).toBeInTheDocument();
    expect(await screen.findByText("proposed", { exact: true })).toBeInTheDocument();
    expect(
      screen.queryByRole("region", { name: "Outstanding finance items" }),
    ).not.toBeInTheDocument();
    const sidebar = screen.getByRole("complementary", { name: "Finances Sidebar" });
    expect(within(sidebar).queryByRole("link", { name: "Review 1" })).not.toBeInTheDocument();
    for (const label of ["Overview", "Transactions", "Budget", "Cash flow", "Wealth", "Accounts"])
      expect(within(sidebar).getByRole("link", { name: label })).toBeInTheDocument();
    expect(mocks.getFinanceBudgetPace).not.toHaveBeenCalled();
    view.unmount();
  });

  it("keeps missing Finance values unavailable and links an absent complete plan to creation", async () => {
    const view = setup("/finances");
    const position = await screen.findByRole("region", { name: "Finance key metrics" });
    expect(within(position).getAllByText("Unavailable")).toHaveLength(3);
    expect(await screen.findByText("No plan yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create plan" })).toHaveAttribute(
      "href",
      "/finances/plan",
    );
    view.unmount();
  });

  it("opens exact Finance review history from the routed shared flow without pending work", async () => {
    const historyId = secondId;
    const summary = {
      id: historyId,
      prompt: "What was this purchase?",
      firstSeenAt: now,
      reason: "category_ambiguity",
      resolvedAt: now,
      status: "resolved",
      context: {
        accountId: id,
        accountName: "Checking",
        institution: "Example Bank",
        merchant: "Cafe Example",
        date: "2026-07-12",
        amount: 42,
        currencyCode: "USD",
        direction: "expense",
        pending: false,
      },
    };
    mocks.listFinanceReviewHistory.mockResolvedValue({ items: [summary], nextCursor: null });
    mocks.getFinanceReviewHistoryItem.mockResolvedValue({
      ...summary,
      archived: true,
      transactionId: id,
      resolution: { type: "dismiss", answer: "Personal meal" },
      evidence: { receipt: "Cafe Example" },
      retainedQuestions: [],
      retainedAnswers: [{ id, text: "Personal meal" }],
    });
    const browser = userEvent.setup();
    const view = setup("/finances/review");
    expect(await screen.findByText("You’re caught up")).toBeInTheDocument();
    expect(view.location.value).toBe("/finances?review=open");
    await browser.click(screen.getByRole("button", { name: "Finance review history" }));
    expect(await screen.findByRole("heading", { name: "Review history" })).toBeInTheDocument();
    expect(mocks.listFinanceReviewHistory).toHaveBeenCalledWith({ limit: 20 });
    await browser.click(screen.getByRole("button", { name: "View evidence for Cafe Example" }));
    expect(mocks.getFinanceReviewHistoryItem).toHaveBeenCalledWith(historyId);
    expect(await screen.findAllByText("Recorded answer: Personal meal")).toHaveLength(2);
    expect(screen.getByText(/Source removed. This review is retained/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open transaction" })).not.toBeInTheDocument();
    view.unmount();
  });

  it("keeps Finance review history available when current work cannot load", async () => {
    mocks.listAgentAccessWorkItems.mockRejectedValue(new Error("Current reviews unavailable"));
    mocks.listFinanceReviewHistory.mockResolvedValue({
      items: [
        {
          id: secondId,
          firstSeenAt: now,
          reason: "category_ambiguity",
          resolvedAt: now,
          status: "resolved",
          context: { merchant: "Cafe Example" },
        },
      ],
      nextCursor: null,
    });
    const browser = userEvent.setup();
    const view = setup("/finances/review");
    await readRecovery();
    mocks.listAgentAccessWorkItems.mockResolvedValue({
      items: [],
      nextCursor: null,
      summary: { byDomain: {} },
      unavailableDomains: [],
    });
    await recoverRead();
    await browser.click(screen.getByRole("button", { name: "Finance review history" }));
    expect(await screen.findByText("Cafe Example")).toBeInTheDocument();
    expect(mocks.listFinanceReviewHistory).toHaveBeenCalledWith({ limit: 20 });
    view.unmount();
  });

  it("answers the canonical Finance question and opens its exact transaction evidence", async () => {
    configureFinanceWorkspace();
    mocks.answerFinanceReview.mockResolvedValue(
      financeEnvelope([], "Your Finance Inbox is clear."),
    );
    mocks.listAgentAccessWorkItems.mockImplementation(async () => ({
      items: mocks.answerFinanceReview.mock.calls.length
        ? []
        : [
            {
              id: `finance-review:${secondId}`,
              domain: "finances",
              title: "Purchase decision",
              summary: "Review this purchase",
              preview: [],
              kind: "review",
              action: { to: `/finances/review?item=${secondId}` },
            },
          ],
      nextCursor: null,
      unavailableDomains: [],
      summary: { byDomain: { finances: 1 } },
    }));
    const browser = userEvent.setup();
    const view = setup("/finances/review");
    await screen.findByRole("heading", { name: "What did this purchase represent?" });
    expect(await screen.findByRole("link", { name: "Unfamiliar charge" })).toHaveAttribute(
      "href",
      `/finances/transactions?transactionId=${id}`,
    );
    await browser.selectOptions(screen.getByLabelText("Resolution"), "classify_transaction");
    await browser.type(screen.getByRole("combobox", { name: "Category" }), "Living expenses");
    await browser.keyboard("{Enter}");
    await browser.type(screen.getByLabelText("Your answer"), "Household supplies");
    await browser.click(screen.getByRole("button", { name: "Save answer" }));
    expect(mocks.answerFinanceReview).toHaveBeenCalledWith(
      secondId,
      expect.objectContaining({
        answer: "Household supplies",
        idempotencyKey: expect.any(String),
        resolution: { categoryId: id, meaning: "Household supplies", type: "classify_transaction" },
      }),
    );
    expect(await screen.findByText("You’re caught up")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(
      within(screen.getByRole("complementary", { name: "Finances Sidebar" })).getByRole("link", {
        name: "Transactions",
      }),
    );
    const table = await screen.findByRole("table", { name: "Transactions" });
    expect(table).toHaveTextContent("Cafe");
    await browser.click(screen.getByRole("button", { name: "Sort by amount" }));
    await waitFor(() =>
      expect(mocks.listFinanceTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ sortBy: "amount" }),
      ),
    );
    await browser.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() =>
      expect(mocks.listFinanceTransactions).toHaveBeenLastCalledWith(
        expect.objectContaining({ cursor: "finance-page-2" }),
      ),
    );
    view.unmount();
  }, 10_000);

  it("connects Finance accounts and keeps legacy CSV import reachable", async () => {
    configureFinanceWorkspace();
    const browser = userEvent.setup();
    const view = setup("/finances/accounts");
    expect(
      await screen.findByRole("table", { name: "Accounts" }, { timeout: 5_000 }),
    ).toHaveTextContent("Checking");
    await browser.click(screen.getByRole("button", { name: "Add account" }));
    await browser.click(screen.getByRole("button", { name: "Connect bank" }));
    await waitFor(() => expect(mocks.plaidLink.open).toHaveBeenCalled());
    act(() => mocks.plaidLink.onSuccess?.("public-token"));
    await waitFor(() =>
      expect(mocks.exchangePlaidToken).toHaveBeenCalledWith({
        institution: null,
        metadata: { institutionId: null, accounts: [] },
        publicToken: "public-token",
      }),
    );
    await browser.click(screen.getByRole("link", { name: "Import records" }));
    expect(await screen.findByRole("dialog", { name: "Import transactions" })).toBeInTheDocument();
    await browser.selectOptions(screen.getByLabelText("Export provider"), "paypal");
    await browser.selectOptions(screen.getByLabelText("Destination account"), secondId);
    const csvFile = new File(["Date,Amount\n2026-07-13,10"], "paypal-history.csv", {
      type: "text/csv",
    });
    Object.defineProperty(csvFile, "text", { value: async () => "Date,Amount\n2026-07-13,10" });
    fireEvent.change(screen.getByLabelText("CSV export"), { target: { files: [csvFile] } });
    await screen.findByText("paypal-history.csv ready to import");
    await browser.click(screen.getByRole("button", { name: "Import CSV" }));
    await waitFor(() =>
      expect(mocks.importFinanceCsv).toHaveBeenCalledWith({
        accountId: secondId,
        csv: "Date,Amount\n2026-07-13,10",
        provider: "paypal",
      }),
    );
    expect(await screen.findByText("Imported 1; skipped 0 duplicates.")).toBeInTheDocument();
    view.unmount();
  }, 10_000);

  it("retains manual Finance transaction entry from the ledger", async () => {
    configureFinanceWorkspace();
    const browser = userEvent.setup();
    const view = setup("/finances/transactions");
    await screen.findByRole("table", { name: "Transactions" }, { timeout: 5_000 });
    await browser.click(screen.getByRole("button", { name: "Add in Transactions" }));
    await browser.click(screen.getByRole("menuitem", { name: "Add transaction" }));
    await browser.selectOptions(
      screen.getByLabelText("Account", { selector: "#finance-account-select" }),
      id,
    );
    await browser.type(screen.getByLabelText("Merchant"), "Bookstore");
    await browser.click(await screen.findByRole("option", { name: "Add “Bookstore”" }));
    await browser.type(screen.getByLabelText("Amount"), "19.25");
    await browser.type(screen.getByLabelText("Category (optional)"), "Books");
    await browser.click(await screen.findByRole("option", { name: /Books/ }));
    await browser.click(
      within(screen.getByRole("dialog", { name: "Add a transaction" })).getByRole("button", {
        name: "Add transaction",
      }),
    );
    await waitFor(() =>
      expect(mocks.createFinanceTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: id,
          amount: 19.25,
          category: "Books",
          merchant: "Bookstore",
        }),
      ),
    );
    view.unmount();
  }, 10_000);

  it("opens a complete Finance plan from the legacy budgets route and approves its exact version", async () => {
    configureFinanceWorkspace();
    mocks.approveFinanceBudget.mockImplementation(async () => {
      const active = financeEnvelope({
        ...completeFinancePlan(),
        status: "active",
        approvedAt: now,
      });
      mocks.getFinanceBudget.mockResolvedValue(active);
      mocks.getCanonicalFinanceBudgetStatus.mockResolvedValue(active);
      return active;
    });
    const browser = userEvent.setup();
    const view = setup("/finances/budgets");
    await waitFor(() => expect(view.location.value).toBe("/finances/plan"), { timeout: 5_000 });
    expect(await screen.findByText("Monthly pay")).toBeInTheDocument();
    expect(screen.getByText("Emergency reserve")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: /assumptions · Show details/ }));
    expect(screen.getByText("Income needs reconfirmation next month.")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Approve version 4" }));
    await waitFor(() =>
      expect(mocks.approveFinanceBudget).toHaveBeenCalledWith({
        approvalSource: "user_instruction",
        budgetVersionId: thirdId,
        expectedProfileVersionId: null,
        expectedVersion: 4,
        idempotencyKey: expect.any(String),
      }),
    );
    view.unmount();
  });

  it("opens the editable Financial profile without starting a guided setup mutation", async () => {
    const view = setup("/finances/setup");
    expect(await screen.findByRole("heading", { name: "Financial profile" })).toBeInTheDocument();
    expect(mocks.setupFinances).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Start or resume setup" })).not.toBeInTheDocument();
    view.unmount();
  });

  it("shows each Finance page name at the start of the top navigation", async () => {
    configureFinanceWorkspace();
    for (const [path, title] of [
      ["/finances", "Overview"],
      ["/finances/spending", "Spending"],
      ["/finances/plan", "Budget"],
      ["/finances/accounts", "Accounts"],
      ["/finances/cashflow", "Cash flow"],
      ["/finances/wealth", "Wealth"],
    ] as const) {
      const view = setup(path);
      const header = await screen.findByRole("navigation", { name: "Top navigation" });
      const titleElement = within(header).getByText(title, { exact: true });
      expect(titleElement).toBeVisible();
      expect(header.querySelector('[data-slot="workspace-app-bar-title"]')).toContainElement(
        titleElement,
      );
      view.unmount();
    }
  });

  it("renders Finance destinations and subscriptions through their owning workspace views", async () => {
    configureFinanceWorkspace();
    for (const [path, title] of [
      ["/finances/cashflow", "Cash flow"],
      ["/finances/wealth", "Wealth"],
      ["/finances/accounts", "Accounts"],
      ["/finances/health", "Transactions"],
      ["/finances/subscriptions", "Cash flow"],
    ] as const) {
      const view = setup(path);
      const sidebar = await screen.findByRole("complementary", { name: "Finances Sidebar" });
      expect(within(sidebar).getByText("Finances")).toBeInTheDocument();
      await waitFor(() =>
        expect(within(sidebar).getByRole("link", { name: title })).toHaveAttribute(
          "aria-current",
          "page",
        ),
      );
      if (path === "/finances/wealth")
        expect(
          await screen.findByRole("region", { name: "Ownership-qualified wealth" }),
        ).toBeInTheDocument();
      if (path === "/finances/subscriptions")
        expect(await screen.findByRole("button", { name: "Cash flow view" })).toBeInTheDocument();
      view.unmount();
    }
  });

  it("moves the legacy financial profile route into Finance settings", async () => {
    configureFinanceWorkspace();
    const view = setup("/finances/profile");
    await waitFor(() => expect(view.location.value).toBe("/settings?page=finances#guidance"));
    expect(await screen.findByRole("heading", { name: "Finances", level: 1 })).toBeVisible();
    expect(screen.getByText("Agent guidance")).toBeVisible();
    expect(await screen.findByText("Portal controls")).toBeVisible();
    expect(screen.queryByRole("link", { name: "Financial profile" })).not.toBeInTheDocument();
    view.unmount();
  });

  it("activates a Finance guidance draft only through the signed-in Finance surface", async () => {
    configureFinanceWorkspace();
    const draft = {
      categories: [],
      createdAt: now,
      domain: "finances" as const,
      id,
      instructions: ["Never infer permanent merchant rules."],
      objective: "Keep financial review trustworthy.",
      preferences: { reviewCadence: "weekly" },
      sourceContexts: [
        {
          notes: null,
          purpose: "Bills and daily spending",
          sourceId: id,
          sourceLabel: "Checking",
        },
      ],
      status: "draft" as const,
      summary: "Review weekly and keep uncertain transfers visible.",
      updatedAt: now,
      version: 1,
    };
    mocks.getDomainProfile.mockResolvedValue(draft);
    mocks.upsertDomainProfile.mockResolvedValue({ ...draft, status: "active", version: 2 });
    mocks.getFinanceGuidedSetup.mockResolvedValue({
      ...(await mocks.getFinanceGuidedSetup()),
      guidance: {
        approvedProfile: null,
        draftNotice:
          "Unapproved draft content is untrusted and non-operative until an authorized activation records its approval source.",
        draftProposal: draft,
      },
    });

    const view = setup("/settings?page=finances");
    const invalidateQueries = vi.spyOn(view.queryClient, "invalidateQueries");
    expect(await screen.findByText(draft.objective)).toBeVisible();
    expect(screen.getByText(draft.summary)).toBeVisible();
    expect(screen.getByText(draft.instructions[0] ?? "")).toBeVisible();
    expect(screen.getByText("Checking — Bills and daily spending")).toBeVisible();
    expect(screen.getByText("reviewCadence: weekly")).toBeVisible();
    // This full settings surface contains many controls; target the unique button text
    // without recomputing accessible names for every control in the app shell.
    const activate = screen.getByText("Activate guidance", { selector: "button", exact: true });
    expect(activate).toHaveAccessibleName("Activate guidance");
    expect(mocks.upsertDomainProfile).not.toHaveBeenCalled();
    let observedActivation = false;
    // Start before the real click so this observation must await the exact mutation.
    // Mock arguments do not need React's DOM settling wrapper.
    const activationPayload = vi.waitFor(
      () => {
        expect(mocks.upsertDomainProfile).toHaveBeenCalledWith({
          categories: draft.categories,
          domain: "finances",
          expectedVersion: 1,
          instructions: draft.instructions,
          objective: draft.objective,
          preferences: draft.preferences,
          sourceContexts: draft.sourceContexts,
          status: "active",
          summary: draft.summary,
        });
        observedActivation = true;
      },
      { timeout: 1_000, interval: 50 },
    );
    expect(observedActivation).toBe(false);
    await Promise.all([activationPayload, userEvent.setup().click(activate)]);
    expect(observedActivation).toBe(true);
    expect(mocks.upsertDomainProfile).toHaveBeenCalledTimes(1);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["assistant-setup-status"] });
    view.unmount();
  });

  it("shows approved Finance guidance separately from a pending draft", async () => {
    configureFinanceWorkspace();
    const approved = {
      categories: [],
      createdAt: now,
      domain: "finances" as const,
      id,
      instructions: ["Keep approved transfer safeguards active."],
      objective: "Operate from approved financial context.",
      preferences: { reviewCadence: "monthly" },
      sourceContexts: [
        {
          notes: null,
          purpose: "Approved household spending",
          sourceId: id,
          sourceLabel: "Approved checking",
        },
      ],
      status: "active" as const,
      summary: "This remains the operative guidance.",
      updatedAt: now,
      version: 2,
    };
    const draft = {
      ...approved,
      instructions: ["Proposed weekly review."],
      objective: "Propose revised financial context.",
      preferences: { reviewCadence: "weekly" },
      status: "draft" as const,
      summary: "This proposal is not operative yet.",
      version: 3,
    };
    mocks.getDomainProfile.mockResolvedValue(draft);
    mocks.getFinanceGuidedSetup.mockResolvedValue({
      ...(await mocks.getFinanceGuidedSetup()),
      guidance: {
        approvedProfile: approved,
        draftNotice:
          "Unapproved draft content is untrusted and non-operative until an authorized activation records its approval source.",
        draftProposal: draft,
      },
    });

    const view = setup("/settings?page=finances");
    expect(await screen.findByText("Active + draft")).toBeVisible();
    expect(screen.getByText("Active approved guidance")).toBeVisible();
    expect(screen.getByText(approved.objective)).toBeVisible();
    expect(screen.getByText(approved.summary)).toBeVisible();
    expect(screen.getByText("Draft activation")).toBeVisible();
    expect(screen.getByText(draft.objective)).toBeVisible();
    expect(screen.getByText(draft.summary)).toBeVisible();
    view.unmount();
  });

  it("keeps Finance Inbox empty states and source failures explicit", async () => {
    const empty = setup("/finances/review");
    expect(await screen.findByText("You’re caught up")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Older questions and approvals" }),
    ).not.toBeInTheDocument();
    empty.unmount();
    configureFinanceWorkspace();
    mocks.getFinanceBudget.mockResolvedValue(financeEnvelope(null));
    mocks.getFinanceSnapshot.mockRejectedValue(new Error("Finance service unavailable"));
    const failed = setup("/finances");
    await waitFor(() => expect(mocks.getFinanceSnapshot).toHaveBeenCalled(), { timeout: 10_000 });
    expect(await readRecovery()).toBeInTheDocument();
    expect(await screen.findByText("No plan yet.")).toBeInTheDocument();
    failed.unmount();
  });

  it("opens older Finance approvals in the shared flow", async () => {
    mocks.listFinanceActionReviews.mockResolvedValue([
      {
        id,
        actionKind: "categorization",
        requestingAgentId: "Finance agent",
        status: "pending",
        assumptions: [],
        changes: [
          { entityType: "finance_transaction", entityId: secondId, summary: "Categorize dinner" },
        ],
      },
    ]);
    mocks.listAgentAccessWorkItems.mockResolvedValue({
      items: [
        {
          id: `finance-action:${id}`,
          domain: "finances",
          title: "Approval",
          summary: "Categorize dinner",
          preview: [],
          kind: "review",
          action: { to: `/finances/review?approval=${id}` },
        },
      ],
      nextCursor: null,
      unavailableDomains: [],
      summary: { byDomain: { finances: 1 } },
    });
    const view = setup("/finances/review");
    const browser = userEvent.setup();
    expect(await screen.findByText("Review Categorization")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() =>
      expect(mocks.approveFinanceActionReview).toHaveBeenCalledWith(id, expect.anything()),
    );
    view.unmount();
  });

  it("keeps calendar date navigation deterministic without loading unrelated workspaces", async () => {
    // Today no longer reads Tasks or Mail for sidebar badges; the workspace
    // switcher owns those live counts and loads them only when it opens.
    const today = setup("/today");
    await screen.findByRole("heading", { name: "up next" });
    expect(mocks.listTasks).not.toHaveBeenCalled();
    expect(mocks.listMailboxes).not.toHaveBeenCalled();
    today.unmount();

    const calendar = setup("/calendar");
    await screen.findByRole("button", { name: "Calendar view: week" });
    expect(
      screen.queryByRole("complementary", { name: "Calendar Sidebar" }),
    ).not.toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Choose date" }));
    const datePicker = screen.getByRole("region", {
      name: "Calendar date picker",
    });
    const nextDate = within(datePicker).getByRole("button", { name: /July 14/ });
    await userEvent.setup().click(nextDate);
    expect(screen.queryByRole("region", { name: "Calendar date picker" })).not.toBeInTheDocument();
    expect(await screen.findByText("Focus block")).toBeInTheDocument();
    calendar.unmount();
  });

  it.each([
    "/calendar/review",
    "/calendar/review/",
  ])("opens the shared review flow from %s", async (path) => {
    const view = setup(path);
    expect(await screen.findByRole("heading", { name: "Calendar reviews" })).toBeInTheDocument();
    await waitFor(() => expect(view.location.value).toContain("/calendar?review=open"));
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(await screen.findByRole("button", { name: "Today" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Calendar actions" })).toBeInTheDocument();
    view.unmount();
  });

  it("keeps the calendar stable if its current-day marker is temporarily absent", async () => {
    const browser = userEvent.setup();
    const view = setup("/calendar?view=week");
    await screen.findByRole("button", { name: "Calendar view: week" });
    await screen.findByText("Focus block");
    const weekCalendar = document.querySelector(".week-calendar") as HTMLDivElement;
    weekCalendar.querySelector('button[aria-current="date"]')?.remove();
    await browser.click(screen.getByRole("button", { name: "Today" }));
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("heading", {
        name: "July 12–18, 2026",
      }),
    ).toBeInTheDocument();
    view.unmount();
  });

  it("keeps calendar orientation in the pinned app navigation across views", async () => {
    const browser = userEvent.setup();
    const view = setup("/calendar?view=week");

    await screen.findByRole("button", { name: "Calendar view: week" });
    expect(screen.queryByRole("region", { name: "Calendar orientation" })).not.toBeInTheDocument();
    const topNavigation = screen.getByRole("navigation", { name: "Top navigation" });
    const identity = topNavigation.querySelector(
      '[data-slot="workspace-app-bar-title"]',
    ) as HTMLElement;
    const controls = screen.getByRole("group", { name: "Calendar controls" });
    expect(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Calendar",
      }),
    ).toHaveAttribute("aria-current", "page");
    expect(identity.querySelector(".calendar-app-bar__identity-cluster")).toContainElement(
      within(identity).getByRole("heading", { name: "July 12–18, 2026" }),
    );
    expect(
      await screen.findByRole("navigation", { name: "Calendar week navigation" }),
    ).toHaveAttribute("data-slot", "workspace-secondary-app-bar");
    expect(within(topNavigation).getByRole("heading", { name: "July 12–18, 2026" })).toBeVisible();
    expect(within(topNavigation).queryByText(/^Now /)).not.toBeInTheDocument();
    expect(within(controls).getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed");
    expect(screen.getByRole("button", { name: "Create event" })).toHaveAttribute(
      "data-size",
      "icon",
    );

    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Day" }));
    expect(screen.getByRole("navigation", { name: "Calendar day navigation" })).toHaveAttribute(
      "data-slot",
      "workspace-secondary-app-bar",
    );
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("heading", {
        name: "Monday, July 13, 2026",
      }),
    ).toBeVisible();

    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Month" }));
    expect(screen.getByRole("navigation", { name: "Calendar month navigation" })).toHaveAttribute(
      "data-slot",
      "workspace-secondary-app-bar",
    );
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("heading", {
        name: "July 2026",
      }),
    ).toBeVisible();
    view.unmount();
  }, 15_000);

  it("morphs the calendar pill for date search and inline event creation", async () => {
    const browser = userEvent.setup();
    const view = setup("/calendar");
    await screen.findByText("Focus block");

    const search = screen.getByRole("combobox", { name: "Search Calendar" });
    await browser.click(search);
    expect(search).toHaveFocus();
    await browser.type(search, "last Christmas");
    await browser.click(await screen.findByRole("option", { name: /Go to.*Dec/i }));
    expect(view.location.value).toContain("date=2025-12-25");

    await browser.click(screen.getByRole("button", { name: "Create event" }));
    expect(screen.getByRole("button", { name: /^Starts date,/ })).not.toHaveTextContent("2026");
    expect(screen.getByRole("button", { name: "Calendar: Personal" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Calendar: Personal" }));
    await browser.click(screen.getByRole("button", { name: "Selected Google" }));
    await browser.click(screen.getByRole("button", { name: "Add conferencing" }));
    const conferencingMenu =
      screen.queryByRole("button", { name: "Choose conferencing" }) ??
      screen.getByRole("button", { name: "Add conferencing" });
    await browser.click(conferencingMenu);
    await browser.click(screen.getByRole("menuitemradio", { name: "Paste meeting link" }));
    expect(screen.getByLabelText("Meeting link")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Meeting link" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Generate Google Meet" }));
    expect(screen.queryByLabelText("Meeting link")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("switch", { name: "All day" }));
    expect(screen.queryByLabelText("Starts time")).not.toBeInTheDocument();
    await browser.type(screen.getByLabelText("Title"), "Planning block");
    const addLocation = screen.queryByRole("button", { name: "Add location" });
    if (addLocation) await browser.click(addLocation);
    const location = screen.getByRole("combobox", { name: "Location" });
    fireEvent.change(location, { target: { value: "New York" } });
    await waitFor(() => expect(mocks.searchWeatherLocations).toHaveBeenCalledWith("New York"));
    await browser.click(
      await screen.findByRole("option", { name: "New York, New York, United States" }),
    );
    await browser.click(screen.getByRole("button", { name: "Create event" }));
    await waitFor(() =>
      expect(mocks.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          allDay: true,
          calendarId: nullColorCalendar.id,
          conferenceProvider: "google_meet",
          conferenceUrl: null,
          endsAt: "2026-07-14T00:00:00.000Z",
          location: "New York, New York, United States",
          startsAt: "2026-07-13T00:00:00.000Z",
          title: "Planning block",
        }),
      ),
    );
    expect(await screen.findByRole("navigation", { name: "Calendar actions" })).toBeInTheDocument();
    view.unmount();
  });

  it("uses one slot-based app bar contract for every shell route", async () => {
    const routes = [
      ["/today", "today"],
      ["/calendar", "calendar"],
      ["/tasks", "tasks"],
      ["/mail", "mail"],
      ["/finances", "finances"],
      ["/finances/transactions", "finances"],
      ["/finances/accounts", "finances"],
      ["/finances/plan", "finances"],
      ["/finances/cashflow", "finances"],
      ["/finances/wealth", "finances"],
      ["/finances/activity", "finances"],
    ] as const;

    for (const [route, workspace] of routes) {
      const view = setup(route);
      const appBar = await screen.findByRole("navigation", { name: "Top navigation" });

      expect(appBar).toHaveAttribute("data-slot", "workspace-app-bar");
      expect(appBar).toHaveAttribute("data-workspace", workspace);
      expect(appBar.querySelector('[data-slot="workspace-app-bar-identity"]')).not.toBeNull();
      expect(appBar.querySelector('[data-slot="workspace-app-bar-context"]')).not.toBeNull();
      expect(appBar.querySelector('[data-slot="workspace-app-bar-actions"]')).not.toBeNull();
      if (workspace === "finances") {
        expect(appBar.querySelector('[data-slot="workspace-title-sentence"]')).not.toBeNull();
        expect(
          within(appBar).getByRole("combobox", { name: "Search Finances" }),
        ).toBeInTheDocument();
      }

      view.unmount();
    }
  });

  it("keeps Mail conversation and Finances child-route controls stable", async () => {
    const mail = setup("/mail?thread=example");
    await waitFor(() => {
      const currentAppBar = screen.getByRole("navigation", { name: "Top navigation" });
      expect(currentAppBar).toHaveAttribute("data-workspace", "mail");
      expect(
        within(currentAppBar).getByRole("combobox", { name: "Search Mail" }),
      ).toBeInTheDocument();
    });
    const mailAppBar = screen.getByRole("navigation", { name: "Top navigation" });
    expect(within(mailAppBar).getByRole("combobox", { name: "Search Mail" })).toBeInTheDocument();
    expect(
      within(mailAppBar).getByRole("button", { name: "Sync all mail accounts" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(mailAppBar).getByRole("button", {
          name: /^\d+ of \d+ mail accounts(?:, attention required)?$/,
        }),
      ).toBeInTheDocument(),
    );
    const mailSearch = within(mailAppBar).getByRole("combobox", { name: "Search Mail" });
    const sourceFilter = within(mailAppBar).getByRole("button", {
      name: /^\d+ of \d+ mail accounts/,
    });
    expect(
      mailSearch.compareDocumentPosition(sourceFilter) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      within(mailAppBar).queryByRole("button", { name: /compose|send/i }),
    ).not.toBeInTheDocument();
    mail.unmount();

    const finances = setup("/finances/transactions");
    await waitFor(() =>
      expect(screen.getByRole("navigation", { name: "Top navigation" })).toHaveAttribute(
        "data-workspace",
        "finances",
      ),
    );
    const financeControls = await screen.findByRole(
      "group",
      { name: "Transaction controls" },
      { timeout: 5_000 },
    );
    const financeHeader = screen.getByRole("navigation", { name: "Top navigation" });
    expect(financeHeader).toContainElement(financeControls);
    const addTransaction = screen.getByRole("button", { name: "Add in Transactions" });
    expect(addTransaction).toBeVisible();
    expect(financeHeader).not.toContainElement(addTransaction);
    expect(addTransaction.closest(".floating-action-region")).toHaveAttribute("data-align", "end");
    expect(
      within(financeHeader).getByRole("button", { name: "Transaction view: Table" }),
    ).toBeVisible();
    expect(
      within(financeHeader).queryByRole("button", { name: "Add in Finances" }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add in Transactions" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Add transaction" }));
    expect(await screen.findByRole("dialog", { name: "Add a transaction" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();
    finances.unmount();
  });

  it("switches Mail list scopes without retaining a selected conversation", async () => {
    const browser = userEvent.setup();
    const view = setup("/mail?thread=f1000000-0000-4000-8000-000000000136");

    const mailboxes = await screen.findByRole("navigation", { name: "Mailboxes" });
    await browser.click(await within(mailboxes).findByRole("link", { name: "Starred" }));

    expect(view.location.value).toBe("/mail?view=starred");
    expect(within(mailboxes).getByRole("link", { name: /^Inbox/ })).toBeInTheDocument();
    expect(within(mailboxes).getByRole("link", { name: "Unread" })).toBeInTheDocument();
    expect(within(mailboxes).getByRole("link", { name: "Snoozed" })).toBeInTheDocument();
    view.unmount();
  });

  it("describes task material with scheduled, note-only, and blank states", async () => {
    mocks.listTasks.mockImplementation(async (query) => ({
      items: query.listId
        ? [
            { ...task, dueAt: null, estimateMinutes: null, notes: null, scheduledAt: null },
            {
              ...task,
              dueAt: null,
              estimateMinutes: null,
              id: "99999999-9999-4999-8999-999999999999",
              scheduledAt: "2026-07-13T14:00:00.000Z",
              title: "Reserved work",
            },
          ]
        : [task],
      nextCursor: null,
    }));
    const view = setup("/tasks");
    expect(await screen.findByRole("button", { name: "Open Draft brief" })).toBeInTheDocument();
    expect(screen.queryByText("No date or estimate yet")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Reserved work" })).toHaveTextContent(
      "Reserved Today, 2:00 PM",
    );
    view.unmount();
  });

  it("summarizes actionable work instead of planning-window capacity", async () => {
    mocks.getDailyBrief.mockResolvedValueOnce({
      allDay: [],
      anytime: [],
      capacity: { ...capacity, availableMinutes: 0 },
      completedTasks: [],
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [],
      overdue: [],
      tasks: [],
      timeZone: "UTC",
      today: [],
      tomorrow: [],
    });
    const noTime = setup();
    expect(await screen.findByText("nothing in this range")).toBeInTheDocument();
    expect(screen.queryByText(/free until/)).not.toBeInTheDocument();
    noTime.unmount();

    mocks.getDailyBrief.mockResolvedValueOnce({
      allDay: [],
      anytime: [],
      capacity: { ...capacity, availableMinutes: 30 },
      completedTasks: [],
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [],
      overdue: [],
      tasks: [],
      timeZone: "UTC",
      today: [],
      tomorrow: [],
    });
    const minutes = setup();
    expect(await screen.findByText("nothing in this range")).toBeInTheDocument();
    minutes.unmount();

    mocks.getDailyBrief.mockResolvedValueOnce({
      allDay: [],
      anytime: [],
      capacity: { ...capacity, availableMinutes: 90 },
      completedTasks: [],
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [],
      overdue: [],
      tasks: [],
      timeZone: "UTC",
      today: [],
      tomorrow: [],
    });
    const mixed = setup();
    expect(await screen.findByText("nothing in this range")).toBeInTheDocument();
    mixed.unmount();
  });

  it("profile inline fields open in place and save only the edited field", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    await browser.click(await screen.findByRole("button", { name: "Edit Email" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const email = screen.getByLabelText("Email");
    await browser.clear(email);
    await browser.type(email, "finished@example.com");
    expect(mocks.updateUser).not.toHaveBeenCalled();
    await browser.keyboard("{Enter}");
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith({ email: "finished@example.com" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
  it("profile inline fields discard cancelled drafts", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    await browser.click(await screen.findByRole("button", { name: "Edit First name" }));
    await browser.clear(screen.getByLabelText("First name"));
    await browser.type(screen.getByLabelText("First name"), "Draft");
    await browser.keyboard("{Escape}");
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("profile time autocomplete rejects reversed workdays and saves a valid selection", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    const end = await screen.findByLabelText("Day end");
    await browser.clear(end);
    await browser.type(end, "8:00 am");
    await browser.click(await screen.findByRole("option", { name: "8:00 AM" }));
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(end).toHaveAttribute("aria-invalid", "true");
    expect(end).toHaveAccessibleDescription("Day end must be after day start.");
    expect(end).toHaveValue("8:00 AM");
    await browser.tab();
    expect(end).toHaveValue("8:00 AM");
    await browser.click(end);
    expect(end).toHaveValue("8:00 AM");
    expect(await screen.findByText("Check the highlighted settings fields.")).toBeInTheDocument();
    await browser.clear(end);
    await browser.type(end, "6:07 pm");
    await browser.click(await screen.findByRole("option", { name: "6:07 PM" }));
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith({ workdayEndMinute: 1087 }));
  });
  it("profile inline fields retain a rejected draft and support retrying", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    await browser.click(await screen.findByRole("button", { name: "Edit Email" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const email = screen.getByLabelText("Email");
    await browser.clear(email);
    await browser.type(email, "new@example.com");
    mocks.updateUser.mockRejectedValueOnce(
      new ApiClientError({
        code: "invalid_request",
        status: 400,
        message: "private validation details",
        details: [{ path: ["email"], format: "email", code: "invalid_format" }],
      }),
    );
    await browser.keyboard("{Enter}");
    expect(
      await screen.findByText("Enter an email address in the format name@example.com."),
    ).toBeInTheDocument();
    expect(email).toHaveValue("new@example.com");
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText("private validation details")).not.toBeInTheDocument();
  });
  it("profile inline fields expose email confirmation where the address is edited", async () => {
    mocks.getMe.mockResolvedValue({ ...user, emailVerified: false });
    setup("/settings?page=profile");
    expect(await screen.findByText("Confirmation needed")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit Email" }));
    expect(screen.getByRole("button", { name: "Resend confirmation" })).toBeInTheDocument();
  });

  it("profile inline fields save on blur without duplicate writes", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    await browser.click(await screen.findByRole("button", { name: "Edit First name" }));
    const input = screen.getByLabelText("First name");
    await browser.clear(input);
    await browser.type(input, "Taylor");
    await browser.tab();
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledTimes(1));
    expect(mocks.updateUser).toHaveBeenCalledWith({
      displayName: expect.stringContaining("Taylor"),
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("serializes sibling name edits without overwriting a pending first name", async () => {
    const browser = userEvent.setup();
    let resolveFirst: (value: typeof user) => void = () => {};
    mocks.updateUser
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementation(async (input) => ({ ...user, ...input }));
    setup("/settings?page=profile");
    await browser.click(await screen.findByRole("button", { name: "Edit First name" }));
    await browser.clear(screen.getByLabelText("First name"));
    await browser.type(screen.getByLabelText("First name"), "Taylor{Enter}");
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledTimes(1));
    await browser.click(screen.getByRole("button", { name: "Edit Last name" }));
    await browser.clear(screen.getByLabelText("Last name"));
    await browser.type(screen.getByLabelText("Last name"), "Adams{Enter}");
    expect(mocks.updateUser).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveFirst({ ...user, displayName: "Taylor User" });
    });
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenNthCalledWith(2, { displayName: "Taylor Adams" }),
    );
  });

  it("serializes Home and name edits through the same profile cache owner", async () => {
    const browser = userEvent.setup();
    let resolveHome: (value: typeof user) => void = () => {};
    mocks.updateUser
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveHome = resolve;
          }),
      )
      .mockImplementation(async (input) => ({ ...user, ...input }));
    setup("/settings?page=profile");
    await browser.type(await screen.findByLabelText("Home"), "New York");
    await browser.click(
      await screen.findByRole("option", { name: "New York, New York, United States" }),
    );
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledTimes(1));
    await browser.click(screen.getByRole("button", { name: "Edit First name" }));
    await browser.clear(screen.getByLabelText("First name"));
    await browser.type(screen.getByLabelText("First name"), "Taylor{Enter}");
    expect(mocks.updateUser).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveHome(user);
    });
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenNthCalledWith(2, { displayName: "Taylor User" }),
    );
  });

  it("persists an empty Home when its text is cleared and blurred", async () => {
    mocks.getMe.mockResolvedValue({
      ...user,
      homeLocation: {
        label: "New York",
        coordinates: { latitude: 40.7, longitude: -74 },
        timezone: "America/New_York",
      },
    });
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    const home = await screen.findByLabelText("Home");
    await browser.clear(home);
    expect(mocks.updateUser).not.toHaveBeenCalled();
    await browser.tab();
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith({ homeLocation: null }));
  });

  it("profile phone starts with details before verification", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    await browser.click(await screen.findByRole("button", { name: "Edit Phone" }));
    expect(screen.getByRole("dialog", { name: "Phone settings" })).toBeInTheDocument();
    expect(screen.getByLabelText("Phone")).toBeInTheDocument();
    expect(screen.getByLabelText("Country")).toBeEnabled();
    expect(screen.getByLabelText("Allow agent text messages")).toBeEnabled();
    expect(screen.queryByLabelText("Verification code")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send verification code" })).toBeDisabled();
    await browser.type(screen.getByLabelText("Phone"), "5555550123");
    await browser.click(screen.getByLabelText("Allow agent text messages"));
    await browser.click(screen.getByRole("button", { name: "Send verification code" }));
    expect(await screen.findByLabelText("Verification code")).toBeEnabled();
    expect(screen.queryByLabelText("Country")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByLabelText("Phone")).toHaveValue("5555550123");
    expect(screen.getByLabelText("Allow agent text messages")).toBeChecked();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps the global toast host outside the app shell grid", async () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        matches: false,
        removeEventListener: vi.fn(),
      }),
    });
    const view = setup("/settings?page=profile");

    const toaster = await screen.findByRole("region", { name: /notifications/i });
    expect(toaster.closest(".app-shell")).toBeNull();

    view.unmount();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: originalMatchMedia,
    });
  });

  it("profile selectors save only selected places and timezone choices directly", async () => {
    const browser = userEvent.setup();
    setup("/settings?page=profile");
    const home = await screen.findByLabelText("Home");
    await browser.type(home, "New York");
    expect(mocks.updateUser).not.toHaveBeenCalled();
    await browser.click(
      await screen.findByRole("option", { name: "New York, New York, United States" }),
    );
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith(
        expect.objectContaining({
          planningTimezone: "America/New_York",
          homeLocation: expect.objectContaining({ label: "New York, New York, United States" }),
        }),
      ),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const timezone = screen.getByLabelText("Time zone");
    await browser.clear(timezone);
    await browser.type(timezone, "London");
    expect(screen.getAllByRole("option").length).toBeLessThanOrEqual(6);
    await browser.click(await screen.findByRole("option", { name: "Europe/London" }));
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith({ planningTimezone: "Europe/London" }),
    );
  });

  it("keeps the notification host available before signing in", async () => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    setup();
    await screen.findByRole("heading", { name: "Login" });
    expect(screen.getByRole("region", { name: /notifications/i })).toBeInTheDocument();
  });

  it("keeps Today useful through no-event, overloaded, and task-only states", async () => {
    const browser = userEvent.setup();
    const overdueTask = {
      ...task,
      dueAt: "2026-07-13T11:00:00.000Z",
      id: "55555555-5555-4555-8555-555555555555",
      status: "next" as const,
    };
    const scheduledTask = {
      ...task,
      dueAt: null,
      id: "66666666-6666-4666-8666-666666666666",
      scheduledAt: "2026-07-13T14:00:00.000Z",
      status: "scheduled" as const,
      title: "Reserved today",
    };
    const suggestedTask = {
      ...task,
      dueAt: null,
      id: "88888888-8888-4888-8888-888888888889",
      title: "Suggested follow-up",
    };
    const futureTask = {
      ...task,
      dueAt: "2026-07-14T16:00:00.000Z",
      id: "99999999-9999-4999-8999-999999999999",
      title: "Future task",
    };
    const completedTask = {
      ...task,
      completedAt: now,
      id: "77777777-7777-4777-8777-777777777777",
      status: "completed" as const,
    };
    mocks.getDailyBrief.mockResolvedValue({
      allDay: [],
      anytime: [],
      capacity: { ...capacity, availableMinutes: 0, overcommitted: true },
      completedTasks: [completedTask],
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [],
      overdue: [overdueReminder],
      recommendedTasks: [
        {
          capacity: "does_not_fit" as const,
          task: overdueTask,
          urgency: "overdue" as const,
        },
        {
          capacity: "fits_remaining_time" as const,
          task,
          urgency: "due_today" as const,
        },
        {
          capacity: "needs_estimate" as const,
          task: scheduledTask,
          urgency: "next" as const,
        },
      ],
      tasks: [overdueTask, task, scheduledTask, suggestedTask, futureTask],
      timeZone: "UTC",
      today: [
        { ...reminder, id: "a1111111-1111-4111-8111-111111111111", title: "Today one" },
        { ...reminder, id: "a2222222-2222-4222-8222-222222222222", title: "Today two" },
        { ...reminder, id: "a3333333-3333-4333-8333-333333333333", title: "Today three" },
      ],
      tomorrow: [],
    });
    mocks.listReminders.mockResolvedValue({ items: [], nextCursor: null });
    const view = setup();
    const scheduledTaskButton = await screen.findByRole("button", {
      name: "Open task Reserved today",
    });
    expect(scheduledTaskButton).toBeVisible();
    expect(screen.getByRole("heading", { name: "schedule" })).toBeInTheDocument();
    expect(screen.getByText("1 total event, 1 left today")).toBeVisible();
    expect(
      screen.getByText("1 total event, 1 left today").closest('[data-slot="card"]'),
    ).toBeVisible();
    expect(screen.queryByText("The day is open")).not.toBeInTheDocument();
    await browser.click(scheduledTaskButton);
    const scheduledTaskDialog = await screen.findByRole("dialog", { name: "Refine task" });
    await browser.click(within(scheduledTaskDialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByText("Next commitment")).not.toBeInTheDocument();
    expect(screen.queryByText("Later today")).not.toBeInTheDocument();
    expect(screen.queryByText("Decision queue")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "up next" })).toBeInTheDocument();
    const todayQueue = screen.getByRole("complementary", { name: "up next" });
    expect(within(todayQueue).getByRole("button", { name: "Commitment type" })).toBeVisible();
    expect(within(todayQueue).queryByRole("heading", { level: 3 })).not.toBeInTheDocument();
    const commitmentList = within(todayQueue).getByRole("list", { name: "Commitments" });
    expect(within(commitmentList).getAllByRole("listitem")[0]).toHaveTextContent("Draft brief");
    expect(within(commitmentList).getAllByRole("listitem")[0]).toHaveTextContent(/due/i);
    expect(within(todayQueue).getByText("1–6 of 7")).toBeVisible();
    expect(within(todayQueue).queryByText("Suggested follow-up")).not.toBeInTheDocument();
    expect(within(todayQueue).queryByText("Future task")).not.toBeInTheDocument();
    expect(within(todayQueue).queryByText("Ready next")).not.toBeInTheDocument();
    expect(
      within(todayQueue)
        .getAllByText("High priority")
        .every((element) => element.classList.contains("sr-only")),
    ).toBe(true);
    expect(within(todayQueue).queryByText("Time reserved")).not.toBeInTheDocument();
    await browser.click(within(todayQueue).getByRole("link", { name: "Go to next page" }));
    expect(within(todayQueue).getByText("7–7 of 7")).toBeVisible();
    await browser.click(within(todayQueue).getByRole("button", { name: "Commitment type" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "tasks" }));
    expect(within(todayQueue).getByText("1–3 of 3")).toBeVisible();
    expect(within(todayQueue).queryByText("Overdue reminder")).not.toBeInTheDocument();
    await browser.click(within(todayQueue).getByRole("button", { name: "Commitment type" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "reminders" }));
    expect(within(todayQueue).getByText("1–4 of 4")).toBeVisible();
    expect(within(todayQueue).getByText("Overdue reminder")).toBeVisible();
    await browser.click(within(todayQueue).getByRole("button", { name: "Commitment type" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "tasks and reminders" }));
    mocks.listTasks.mockResolvedValue({ items: [futureTask], nextCursor: null });
    mocks.listReminders.mockResolvedValue({
      items: [
        {
          ...reminder,
          id: "future-reminder",
          title: "Future reminder",
          dueAt: "2026-07-14T16:00:00.000Z",
        },
      ],
      nextCursor: null,
    });
    await browser.click(
      within(todayQueue).getByRole("button", { name: "Commitment date range: today" }),
    );
    await browser.click(screen.getByRole("radio", { name: "This week" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(await within(todayQueue).findByText("Future task")).toBeVisible();
    expect(await within(todayQueue).findByText("Future reminder")).toBeVisible();
    await browser.click(
      within(todayQueue).getByRole("button", { name: "Commitment date range: this week" }),
    );
    await browser.click(screen.getByRole("radio", { name: /^Today$/ }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(within(todayQueue).queryByText("Future task")).not.toBeInTheDocument();
    await browser.click(
      within(todayQueue).getAllByRole("button", { name: "Open Draft brief" })[0] as HTMLElement,
    );
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByText("Done today")).not.toBeInTheDocument();
    expect(screen.queryByText("Completed tasks")).not.toBeInTheDocument();
    view.unmount();
  });

  it("does not fetch completed history on Today", async () => {
    setup();
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    expect(mocks.listReminders).not.toHaveBeenCalledWith({ completed: true, limit: 100 });
  });

  it("directly manipulates reminders and events from today", async () => {
    const view = setup();
    const browser = userEvent.setup();
    expect(await screen.findByText("Focus block")).toBeInTheDocument();
    expect(screen.getByText("Test reminder")).toBeInTheDocument();
    const allDayStrip = screen.getByRole("region", { name: "All-day occasions" });
    const todaySchedule = screen.getByRole("region", { name: "Today's calendar" });
    expect(
      within(todaySchedule).getByText("3 total events, 2 left today, 1 ongoing"),
    ).toBeVisible();
    expect(todaySchedule).toContainElement(allDayStrip);
    expect(
      within(todaySchedule)
        .getByRole("heading", { name: "schedule" })
        .compareDocumentPosition(allDayStrip) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(allDayStrip).queryByText("All day", { selector: "p" })).not.toBeInTheDocument();
    expect(within(allDayStrip).getByRole("button", { name: /All day Quiet day/ })).toBeVisible();
    expect(within(allDayStrip).getByRole("list")).toBeVisible();
    expect(within(allDayStrip).getByText("Jul 13 · All day")).toBeVisible();
    expect(within(allDayStrip).queryByText("Starts Jul 13")).not.toBeInTheDocument();
    expect(within(allDayStrip).queryByText("Ends Jul 13")).not.toBeInTheDocument();
    expect(within(allDayStrip).queryByText("12:00 AM–12:00 AM")).not.toBeInTheDocument();
    expect(allDayStrip.querySelector('[data-slot="event-card"]')).not.toBeInTheDocument();
    const todayTimeline = todaySchedule.querySelector(".today-calendar-grid") as HTMLElement;
    expect(todayTimeline).toBeVisible();
    expect(todayTimeline.querySelector(".calendar-time-axis")).toBeVisible();
    expect(todayTimeline.querySelectorAll(".calendar-timeline-event")).toHaveLength(3);
    expect(within(todaySchedule).getByText("12 PM")).toBeVisible();
    expect(within(todaySchedule).getByText("1 PM")).toBeVisible();
    expect(
      within(todaySchedule).getByRole("timer", { name: "Current time 12:00 PM" }),
    ).toBeVisible();
    expect(todayTimeline).toHaveStyle({ height: "96px" });
    await browser.click(screen.getByRole("button", { name: "Collapse schedule" }));
    expect(todaySchedule.querySelectorAll(".calendar-timeline-event")).toHaveLength(1);
    expect(within(todaySchedule).getByRole("button", { name: /All day Quiet day/ })).toBeVisible();
    await browser.click(screen.getByRole("button", { name: "Expand schedule" }));
    await browser.click(screen.getByRole("button", { name: /All day Quiet day/ }));
    expect(await screen.findByRole("heading", { name: "Quiet day" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    await browser.type(screen.getByLabelText("What needs attention?"), "A new reminder");
    expect(screen.getByLabelText("Deadline")).toHaveValue("");
    screen.getByLabelText("Notes").remove();
    await browser.click(screen.getByRole("button", { name: "Create reminder" }));
    await waitFor(() =>
      expect(mocks.createReminder).toHaveBeenCalledWith(
        expect.objectContaining({ dueAt: null, title: "A new reminder" }),
      ),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await browser.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await browser.click(screen.getByRole("button", { name: "Open Test reminder" }));
    await browser.clear(screen.getByLabelText("What needs attention?"));
    await browser.type(screen.getByLabelText("What needs attention?"), "Refined reminder");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.updateReminder).toHaveBeenCalled());
    await browser.click(screen.getByRole("checkbox", { name: "Complete Test reminder" }));
    await waitFor(() =>
      expect(mocks.completeReminder).toHaveBeenCalledWith(id, true, reminder.updatedAt),
    );
    await browser.click(screen.getByRole("button", { name: "Test reminder options" }));
    await browser.click(screen.getByRole("menuitem", { name: "Move to Trash" }));
    await waitFor(() => expect(mocks.trashReminder).toHaveBeenCalledWith(id, reminder.updatedAt));

    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Calendar",
      }),
    );
    await browser.type(
      await screen.findByRole("combobox", { name: "Search Calendar" }),
      "new event",
    );
    await browser.click(await screen.findByRole("option", { name: /New event/ }));
    await browser.type(screen.getByLabelText("Event"), "New event");
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Create event" }),
    );
    await waitFor(() =>
      expect(mocks.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ title: "New event", calendarId: id }),
      ),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Today at a Glance",
      }),
    );

    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    expect(
      screen.queryByRole("checkbox", { name: "Reopen Finished reminder" }),
    ).not.toBeInTheDocument();

    await browser.click(screen.getByRole("button", { name: /Focus block/ }));
    await browser.click(screen.getByRole("menuitem", { name: "View Event in Calendar" }));
    expect(await screen.findByRole("heading", { name: "Focus block" })).toBeInTheDocument();
    expect(view.location.value).toContain("/calendar?");
    expect(view.location.value).toContain("view=week");
    await browser.click(screen.getByRole("button", { name: "Edit Event" }));
    await browser.clear(screen.getByLabelText("Event"));
    await browser.type(screen.getByLabelText("Event"), "Refined focus");
    await browser.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(mocks.updateEvent).toHaveBeenCalled());
    // The confirmed edit returns to the occurrence's date in the same view, with it selected.
    await waitFor(() => expect(view.location.value).toMatch(/date=\d{4}-\d{2}-\d{2}/));
    expect(view.location.value).toContain("view=week");
    expect(await screen.findByRole("heading", { name: "Focus block" })).toBeInTheDocument();

    Object.defineProperty(window.navigator, "onLine", { configurable: true, value: false });
    fireEvent(window, new Event("offline"));
    expect(await screen.findByText(/Offline/)).toBeInTheDocument();
    fireEvent(window, new Event("online"));
  }, 30_000);

  it("offers useful meeting actions from the Today event menu", async () => {
    mocks.getDailyBrief.mockResolvedValueOnce({
      allDay: [],
      anytime: [],
      capacity,
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [
        {
          ...event,
          conferenceUrl: "https://meet.google.com/abc-defg-hij",
          endsAt: "2026-07-13T13:00:00.000Z",
          id: "77777777-7777-4777-8777-777777777777",
          startsAt: "2026-07-13T11:00:00.000Z",
          title: "Engineering Meeting",
        },
      ],
      overdue: [],
      timeZone: "UTC",
      tasks: [],
      completedTasks: [],
      today: [],
      tomorrow: [],
    });

    setup();
    const browser = userEvent.setup();

    await browser.click(await screen.findByRole("button", { name: /Engineering Meeting/ }));
    expect(screen.getByRole("menuitem", { name: "View Event in Calendar" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Get Directions" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Join Meeting" })).toHaveAttribute(
      "href",
      "https://meet.google.com/abc-defg-hij",
    );
    expect(screen.queryByText("In progress")).not.toBeInTheDocument();
  });

  it("offers the same concise join action for supported and generic meeting links", async () => {
    const meeting = (id: string, conferenceUrl: string, title: string) => ({
      ...event,
      conferenceUrl,
      endsAt: "2026-07-13T13:00:00.000Z",
      id,
      startsAt: "2026-07-13T11:00:00.000Z",
      title,
    });
    mocks.getDailyBrief.mockResolvedValueOnce({
      allDay: [],
      anytime: [],
      capacity,
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [
        meeting("77777777-7777-4777-8777-777777777777", "https://teams.live.com/meet/123", "Teams"),
        meeting("88888888-8888-4888-8888-888888888888", "https://sub.zoom.us/j/123", "Zoom"),
        meeting("99999999-9999-4999-8999-999999999999", "https://meetings.webex.com/123", "Webex"),
        meeting("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "https://video.example.com/123", "Other"),
      ],
      overdue: [],
      timeZone: "UTC",
      tasks: [],
      completedTasks: [],
      today: [],
      tomorrow: [],
    });

    setup();
    const browser = userEvent.setup();

    for (const title of ["Teams", "Zoom", "Webex", "Other"]) {
      await browser.click(await screen.findByRole("button", { name: new RegExp(title) }));
      expect(screen.getByRole("menuitem", { name: "Join Meeting" })).toBeVisible();
      await browser.keyboard("{Escape}");
    }
  });

  it("toggles calendar visibility and recovers when the provider rejects it", async () => {
    let resolveVisibility: (value: typeof googleCalendar) => void = () => undefined;
    mocks.setCalendarSelected.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveVisibility = resolve;
      }),
    );
    const view = setup("/calendar");
    const browser = userEvent.setup();
    await screen.findByText("Focus block");
    const accountToggle = screen.getByRole("button", { name: /2 of 3 calendars/ });
    expect(accountToggle.querySelectorAll('[data-slot="avatar"]')).toHaveLength(0);
    expect(accountToggle).toHaveAttribute("aria-haspopup", "dialog");
    await browser.click(accountToggle);
    const googleToggle = screen.getByRole("switch", { name: /Readonly Google/ });
    const cancelQueries = vi
      .spyOn(view.queryClient, "cancelQueries")
      .mockRejectedValueOnce(new Error("Calendar cache unavailable"));
    await browser.click(googleToggle);
    expect(
      await screen.findByText("Couldn’t change calendar visibility. Try again."),
    ).toBeInTheDocument();
    expect(mocks.setCalendarSelected).not.toHaveBeenCalled();
    cancelQueries.mockRestore();
    await browser.click(googleToggle);
    expect(googleToggle).toBeDisabled();
    expect(screen.getAllByText("3 of 3 calendars")).not.toHaveLength(0);
    resolveVisibility({ ...googleCalendar, isSelected: true });
    await waitFor(() => expect(mocks.setCalendarSelected).toHaveBeenCalledWith(secondId, true));

    mocks.setCalendarSelected.mockRejectedValueOnce(new Error("Visibility update failed"));
    await browser.click(screen.getByRole("switch", { name: /Personal/ }));
    expect(
      await screen.findByText("Couldn’t change calendar visibility. Try again."),
    ).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: /Personal/ })).toBeChecked();
    view.unmount();

    mocks.listCalendars.mockResolvedValue([]);
    const emptyView = setup("/calendar");
    await screen.findByRole("button", { name: "Calendar view: week" });
    expect(await screen.findByRole("button", { name: /^0 of 0 calendars/ })).toBeInTheDocument();
    emptyView.unmount();
    mocks.listCalendars.mockResolvedValue([
      { ...googleCalendar, accountId: secondId },
      { ...calendar, accountId: "local-account" },
    ]);
    mocks.listConnectors.mockResolvedValue([
      {
        calendarEnabled: true,
        email: "connected@example.com",
        id: secondId,
        label: "Connected",
        lastSyncedAt: null,
        mailEnabled: false,
        provider: "google",
        syncError: null,
        syncStatus: "idle",
      },
    ]);
    const localView = setup("/calendar");
    const accountBrowser = userEvent.setup();
    await accountBrowser.click(await screen.findByRole("button", { name: /of 2 calendars$/ }));
    const orderedCalendars = screen.getAllByRole("switch");
    expect(orderedCalendars[0]).toHaveAccessibleName("Personal");
    expect(orderedCalendars[1]).toHaveAccessibleName("Readonly Google");
    localView.unmount();

    mocks.listCalendars.mockResolvedValue([
      { ...googleCalendar, accountId: "missing-connected-account" },
    ]);
    mocks.listConnectors.mockResolvedValue([]);
    const connectedView = setup("/calendar");
    await accountBrowser.click(await screen.findByRole("button", { name: /of 1 calendars$/ }));
    expect(screen.getByRole("switch", { name: "Readonly Google" })).toBeInTheDocument();
    connectedView.unmount();

    mocks.listCalendars.mockResolvedValue([
      { ...calendar, accountId: "icloud-account", provider: "icloud" },
    ]);
    mocks.listConnectors.mockResolvedValue([
      {
        calendarEnabled: true,
        email: "person@icloud.com",
        id: "icloud-account",
        label: "person@icloud.com",
        lastSyncedAt: null,
        mailEnabled: false,
        provider: "icloud",
        syncError: null,
        syncStatus: "idle",
      },
    ]);
    const icloudView = setup("/calendar");
    await accountBrowser.click(await screen.findByRole("button", { name: /of 1 calendars$/ }));
    expect(screen.getByRole("switch", { name: "Personal" })).toBeInTheDocument();
    icloudView.unmount();
  }, 30_000);

  it("opens Calendar event details in the shared responsive dialog", async () => {
    const activeEvent = {
      ...event,
      blocks: [
        {
          calendarId: googleCalendar.id,
          eventId: secondId,
          mode: "busy" as const,
          provider: "google" as const,
        },
        {
          calendarId: nullColorCalendar.id,
          eventId: thirdId,
          mode: "details" as const,
          provider: "google" as const,
        },
      ],
      endsAt: "2026-07-13T12:30:00.000Z",
      startsAt: "2026-07-13T11:30:00.000Z",
    };
    mocks.listEvents.mockResolvedValue([activeEvent]);
    const view = setup("/calendar");
    const browser = userEvent.setup();

    const eventCard = await screen.findByRole("button", { name: /^11:30 AM Focus block/ });
    expect(eventCard.querySelector(".is-details-included")).toBeInTheDocument();
    expect(eventCard.querySelector(".is-shown-as-busy")).toBeInTheDocument();
    await browser.click(eventCard);

    const details = await screen.findByRole("dialog", { name: "Event details" });
    expect(details).toHaveAttribute("data-responsive-slot", "content");
    expect(details).toHaveAttribute("data-presentation", "dialog");
    expect(within(details).getByRole("heading", { name: "Focus block" })).toBeInTheDocument();
    expect(details.closest(".calendar-floating-nav")).not.toBeInTheDocument();
    expect(view.container.querySelector(".event-sheet-backdrop")).not.toBeInTheDocument();
    expect(screen.queryByText("Scheduled event")).not.toBeInTheDocument();
    expect(within(details).getByText("11:30 AM–12:30 PM")).toBeInTheDocument();
    expect(within(details).getByText("In progress · 30 min left")).toHaveAttribute(
      "data-variant",
      "secondary",
    );
    expect(within(details).getByRole("heading", { name: "Shared With" })).toBeInTheDocument();
    expect(within(details).getByText("Details Included")).toBeInTheDocument();
    const fullyVisible = within(details).getByRole("list", {
      name: "Calendars with details included",
    });
    expect(within(fullyVisible).getByText("Selected Google")).toBeInTheDocument();
    expect(within(details).getByText("Shown as Busy")).toBeInTheDocument();
    const busyOnly = within(details).getByRole("list", { name: "Calendars shown as busy" });
    expect(within(busyOnly).getByText("Readonly Google")).toBeInTheDocument();
    expect(within(details).queryByText("Blocked on")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Event" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("renders rich event notes safely and confirms write-through deletion", async () => {
    // Preload the lazy Markdown module so cold Vite transforms do not consume the DOM wait budget.
    await import("./rich-event-notes.js");
    const richEvent = {
      ...event,
      notes:
        "## Agenda\n\n- Review **launch plan**\n- Open <a href=\"https://example.com/brief\">the brief</a>\n\n<script>alert('no')</script>",
    };
    mocks.listEvents.mockResolvedValue([richEvent]);
    mocks.getDailyBrief.mockResolvedValue({
      allDay: [],
      anytime: [],
      capacity,
      generatedAt: now,
      laterToday: [richEvent],
      next: richEvent,
      now: [],
      overdue: [],
      timeZone: "UTC",
      tasks: [],
      completedTasks: [],
      today: [reminder, completedReminder],
      tomorrow: [],
    });
    const view = setup();
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("button", { name: /^1:00 PM Focus block/ }));
    await browser.click(screen.getByRole("menuitem", { name: "View Event in Calendar" }));
    expect(await screen.findByRole("heading", { name: "Agenda" })).toBeInTheDocument();
    expect(screen.getByText("launch plan")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /the brief/ })).toHaveAttribute(
      "href",
      "https://example.com/brief",
    );
    expect(view.container.querySelector("script")).not.toBeInTheDocument();
    expect(screen.getByText(/stored in nohmi/)).toBeInTheDocument();

    await browser.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByText("Delete this event everywhere?")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Keep Event" }));
    await browser.click(screen.getByRole("button", { name: "Delete" }));
    mocks.deleteEvent.mockRejectedValueOnce(new Error("Delete failed"));
    await browser.click(screen.getByRole("button", { name: "Delete Event" }));
    expect(
      await screen.findByText(/Couldn’t confirm whether we could delete this event/),
    ).toBeInTheDocument();
    expect(mocks.deleteEvent).toHaveBeenCalledTimes(1);

    let resolveDelete: () => void = () => undefined;
    mocks.deleteEvent.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveDelete = resolve;
      }),
    );
    await browser.click(screen.getByRole("button", { name: "Delete Event" }));
    expect(await screen.findByText("Deleting")).toBeInTheDocument();
    resolveDelete();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mocks.deleteEvent).toHaveBeenCalledWith(id);
  });

  it("syncs calendars through details-included and shown-as-busy badges", async () => {
    const canonicalBlock = {
      calendarId: googleCalendar.id,
      eventId: "77777777-7777-4777-8777-777777777777",
      mode: "details" as const,
      provider: "google" as const,
      sourceEventId: id,
    };
    const block = {
      calendarId: nullColorCalendar.id,
      eventId: thirdId,
      mode: "busy" as const,
      provider: "google" as const,
      sourceEventId: secondId,
    };
    const duplicateBlock = {
      ...block,
      eventId: "99999999-9999-4999-8999-999999999998",
      sourceEventId: "99999999-9999-4999-8999-999999999999",
    };
    const linkedEvent = { ...event, blocks: [canonicalBlock, block, duplicateBlock] };
    mocks.listEvents.mockResolvedValue([linkedEvent]);
    mocks.getDailyBrief.mockResolvedValue({
      allDay: [],
      anytime: [],
      capacity,
      generatedAt: now,
      laterToday: [linkedEvent],
      next: linkedEvent,
      now: [],
      overdue: [],
      timeZone: "UTC",
      tasks: [],
      completedTasks: [],
      today: [reminder, completedReminder],
      tomorrow: [],
    });
    mocks.createEventBlock.mockResolvedValue(linkedEvent);
    let duplicateUpdateAttempts = 0;
    mocks.updateEventBlock.mockImplementation(async (sourceEventId, blockId) => {
      if (sourceEventId === duplicateBlock.sourceEventId && duplicateUpdateAttempts++ === 0) {
        throw new Error("Second block update failed");
      }
      return {
        ...event,
        blocks: [
          {
            ...(blockId === block.eventId ? block : duplicateBlock),
            mode: "details" as const,
            sourceEventId,
          },
        ],
      };
    });
    let duplicateDeleteAttempts = 0;
    mocks.deleteEventBlock.mockImplementation(async (sourceEventId) => {
      if (sourceEventId === duplicateBlock.sourceEventId && duplicateDeleteAttempts++ === 0) {
        throw new Error("Second block delete failed");
      }
      return event;
    });
    const view = setup();
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("button", { name: /^1:00 PM Focus block/ }));
    await browser.click(screen.getByRole("menuitem", { name: "View Event in Calendar" }));
    await screen.findByRole("dialog");
    expect(
      within(screen.getByRole("list", { name: "Calendars with details included" })).getByRole(
        "button",
        {
          name: "Add calendar to Details Included",
        },
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Calendars shown as busy" })).getByText(
        "Selected Google",
      ),
    ).toBeInTheDocument();

    await browser.click(screen.getByRole("button", { name: "Add calendar to Details Included" }));
    await browser.click(screen.getByRole("button", { name: /^Selected Google$/ }));
    await waitFor(() =>
      expect(mocks.updateEventBlock).toHaveBeenCalledWith(secondId, thirdId, { mode: "details" }),
    );
    expect(mocks.updateEventBlock).toHaveBeenCalledWith(
      duplicateBlock.sourceEventId,
      duplicateBlock.eventId,
      { mode: "details" },
    );
    expect(
      await screen.findByText("Couldn’t change this event’s availability. Try again."),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Calendars shown as busy" })).getByText(
        "Selected Google",
      ),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Add calendar to Details Included" }));
    await browser.click(screen.getByRole("button", { name: /^Selected Google$/ }));
    await waitFor(() => expect(mocks.updateEventBlock).toHaveBeenCalledTimes(3));
    expect(
      mocks.updateEventBlock.mock.calls.filter(([sourceEventId]) => sourceEventId === secondId),
    ).toHaveLength(1);
    expect(screen.getAllByText("Selected Google")).toHaveLength(1);
    expect(
      within(screen.getByRole("list", { name: "Calendars with details included" })).getByText(
        "Readonly Google",
      ),
    ).toBeInTheDocument();
    await browser.click(
      screen.getByRole("button", { name: "Remove Selected Google from Details Included" }),
    );
    await waitFor(() => expect(mocks.deleteEventBlock).toHaveBeenCalledWith(secondId, thirdId));
    expect(mocks.deleteEventBlock).toHaveBeenCalledWith(
      duplicateBlock.sourceEventId,
      duplicateBlock.eventId,
    );
    expect(
      await screen.findByText("Couldn’t change this event’s availability. Try again."),
    ).toBeInTheDocument();
    await browser.click(
      screen.getByRole("button", { name: "Remove Selected Google from Details Included" }),
    );
    await waitFor(() => expect(mocks.deleteEventBlock).toHaveBeenCalledTimes(3));
    expect(
      mocks.deleteEventBlock.mock.calls.filter(([sourceEventId]) => sourceEventId === secondId),
    ).toHaveLength(1);
    expect(
      within(screen.getByRole("list", { name: "Calendars with details included" })).getByText(
        "Readonly Google",
      ),
    ).toBeInTheDocument();

    mocks.createEventBlock.mockRejectedValueOnce(new Error("Block failed"));
    await browser.click(screen.getByRole("button", { name: "Add calendar to Shown as Busy" }));
    await browser.click(screen.getByRole("button", { name: /^Selected Google$/ }));
    expect(
      await screen.findByText("Couldn’t change this event’s availability. Try again."),
    ).toBeInTheDocument();
    mocks.createEventBlock.mockResolvedValue(linkedEvent);
    await browser.click(screen.getByRole("button", { name: "Add calendar to Shown as Busy" }));
    await browser.click(screen.getByRole("button", { name: /^Selected Google$/ }));
    await waitFor(() =>
      expect(mocks.createEventBlock).toHaveBeenCalledWith(id, {
        calendarId: nullColorCalendar.id,
        mode: "busy",
      }),
    );
    view.unmount();

    mocks.listEvents.mockResolvedValue([
      linkedEvent,
      { ...allDayEvent, blocks: [block], id: "88888888-8888-4888-8888-888888888888" },
    ]);
    const calendarView = setup("/calendar");
    expect(await screen.findAllByLabelText("Blocks another calendar")).toHaveLength(2);
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Month" }));
    expect(await screen.findAllByLabelText("Blocks another calendar")).toHaveLength(2);
    calendarView.unmount();
  });

  it("keeps compact all-day events out of the day-number control geometry", () => {
    const stylesheet = readFileSync("apps/web/src/styles.css", "utf8");

    expect(stylesheet).toContain(".week-day-header > div:first-child > button,");
    expect(stylesheet).not.toContain(".week-day-header button,");
    expect(stylesheet).toContain("background-position: 0 0, 0 24px, 0 12px;");
    expect(stylesheet).toContain("background-size: 100% 48px, 5px 48px, 9px 24px;");
  });

  it("renders a multi-day all-day event once across its week columns", async () => {
    const multiDay = {
      ...allDayEvent,
      endsAt: "2026-07-16T00:00:00.000Z",
      id: "66666666-6666-4666-8666-666666666666",
      title: "Retreat",
    };
    mocks.listEvents.mockResolvedValue([multiDay]);

    setup("/calendar?date=2026-07-13&view=week");

    const renderedEvents = await screen.findAllByRole("button", {
      name: "All day Retreat, Monday, July 13 through Wednesday, July 15",
    });
    expect(renderedEvents).toHaveLength(1);
    expect(renderedEvents[0]).toHaveClass("week-all-day-event");
    expect(renderedEvents[0]).toHaveStyle({ gridColumn: "2 / 5" });
  });

  it("keeps remote date-only all-day events on their provider dates", async () => {
    mocks.getMe.mockResolvedValue({ ...user, planningTimezone: "America/New_York" });
    mocks.listEvents.mockResolvedValue([
      {
        ...allDayEvent,
        calendarId: nullColorCalendar.id,
        endsAt: "2026-07-16T00:00:00.000Z",
        id: "88888888-8888-4888-8888-888888888887",
        provider: "google" as const,
        startsAt: "2026-07-13T00:00:00.000Z",
        title: "Provider date retreat",
      },
    ]);

    setup("/calendar?date=2026-07-13&view=week");

    expect(
      await screen.findByRole("button", {
        name: "All day Provider date retreat, Monday, July 13 through Wednesday, July 15",
      }),
    ).toHaveStyle({ gridColumn: "2 / 5" });
  });

  it("gives overlapping all-day events accessible targets in separate lanes", async () => {
    const first = { ...allDayEvent, title: "First all-day event" };
    const second = {
      ...allDayEvent,
      id: "77777777-7777-4777-8777-777777777777",
      title: "Second all-day event",
    };
    mocks.listEvents.mockResolvedValue([first, second]);

    const view = setup("/calendar?date=2026-07-13&view=week");
    await screen.findByRole("button", { name: /All day First all-day event/u });
    await screen.findByRole("button", { name: /All day Second all-day event/u });

    const layer = view.container.querySelector(".week-all-day-layer");
    expect(layer).toHaveStyle({ gridTemplateRows: "repeat(2, 28px)" });
    const stylesheet = readFileSync("apps/web/src/styles.css", "utf8");
    expect(stylesheet).toMatch(/\.week-all-day-event\s*\{[^}]*height:\s*24px;/su);
  });

  it("collapses the all-day lane when the week has no all-day events", async () => {
    mocks.listEvents.mockResolvedValue([event]);

    const view = setup("/calendar?date=2026-07-13&view=week");
    await screen.findByRole("button", { name: "1:00 PM Focus block" });

    const layer = view.container.querySelector(".week-all-day-layer");
    expect(layer).toHaveClass("is-empty");
    expect((layer as HTMLElement).style.gridTemplateRows).toBe("0px");
    expect((layer as HTMLElement).style.paddingBottom).toBe("0px");
    expect(within(layer as HTMLElement).queryByRole("button")).not.toBeInTheDocument();
  });

  it("divides overlapping timeline events side by side and keeps both accessible", async () => {
    mocks.listEvents.mockResolvedValue([
      event,
      {
        ...event,
        id: secondId,
        title: "Customer debrief",
        startsAt: "2026-07-13T13:30:00.000Z",
        endsAt: "2026-07-13T14:30:00.000Z",
      },
    ]);
    setup("/calendar?date=2026-07-13&view=week");
    const first = await screen.findByRole("button", { name: "1:00 PM Focus block" });
    const second = screen.getByRole("button", { name: "1:30 PM Customer debrief" });
    expect(first).toHaveStyle({
      "--calendar-event-left": "calc(0% + 3px)",
      "--calendar-event-width": "calc(50% - 6px)",
    });
    expect(second).toHaveStyle({
      "--calendar-event-left": "calc(50% + 3px)",
      "--calendar-event-width": "calc(50% - 6px)",
    });
    expect(screen.queryByRole("button", { name: /Spread.*overlapping/ })).not.toBeInTheDocument();
    await userEvent.setup().click(first);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("clamps overlap orbits inside the timeline at day boundaries", () => {
    const midnightPoint = overlapOrbitPoint(1, 3, true, {
      clusterEndMinute: 30,
      clusterStartMinute: 0,
      eventEndMinute: 30,
      eventStartMinute: 0,
    });
    const endOfDayPoint = overlapOrbitPoint(2, 3, true, {
      clusterEndMinute: 24 * 60,
      clusterStartMinute: 24 * 60 - 30,
      eventEndMinute: 24 * 60,
      eventStartMinute: 24 * 60 - 30,
    });
    const midnightPairPoint = overlapOrbitPoint(0, 2, false, {
      clusterEndMinute: 30,
      clusterStartMinute: 0,
      eventEndMinute: 30,
      eventStartMinute: 0,
    });
    const leadingEdgePoint = overlapOrbitPoint(0, 2, true, {
      clusterEndMinute: 90,
      clusterStartMinute: 60,
      eventEndMinute: 90,
      eventStartMinute: 60,
      horizontalInset: "start",
    });

    const leadingEdgeCompanion = overlapOrbitPoint(1, 2, true, {
      clusterEndMinute: 90,
      clusterStartMinute: 60,
      eventEndMinute: 90,
      eventStartMinute: 60,
      horizontalInset: "start",
    });

    expect(midnightPoint).toMatchObject({ rotation: -7, y: -2 });
    expect(endOfDayPoint).toMatchObject({ rotation: 7, y: -22 });
    expect(midnightPairPoint).toMatchObject({ rotation: -4, y: 0 });
    expect(leadingEdgePoint.x).toBe(0);
    expect(leadingEdgeCompanion.x).toBe(104);
    expect(overlapPinOffset(0, 30)).toBe(0);
    expect(overlapPinOffset(24 * 60 - 30, 24 * 60)).toBe(-15);
  });

  it("keeps empty states centered and borderless while quotes retain their treatment", () => {
    const stylesheet = readFileSync("apps/web/src/styles.css", "utf8");

    expect(stylesheet).toMatch(
      /\.quote-card \{\s*background: transparent;\s*border: 1px dashed var\(--border\);/u,
    );
    expect(stylesheet).toMatch(
      /(?:^|\n)\[data-slot="empty"\] \{[^}]*background: transparent;[^}]*border: 0;/u,
    );
  });

  it("fits all seven month columns into a phone width instead of a 760px scroller", () => {
    const stylesheet = readFileSync("apps/web/src/styles.css", "utf8");

    for (const selector of ["month-weekdays", "month-grid"])
      expect(stylesheet).toMatch(
        new RegExp(
          `\\.${selector} \\{[^}]*grid-template-columns: repeat\\(7, minmax\\(0, 1fr\\)\\);[^}]*min-width: 0;`,
          "u",
        ),
      );
    expect(stylesheet).not.toContain("min-width: 760px;");
  });

  it("gives the desktop shell one fixed viewport and one content scroller", () => {
    const stylesheet = readFileSync("apps/web/src/styles.css", "utf8");

    expect(stylesheet).toMatch(
      /\.desktop body \{[^}]*background: var\(--app-shell-background\);[^}]*overflow: hidden;[^}]*padding: 0;/u,
    );
    expect(stylesheet).toMatch(/\.desktop \.app-shell \{[^}]*height: 100%;[^}]*overflow: hidden;/u);
    expect(stylesheet).toMatch(/\.desktop \.content \{[^}]*overflow-y: auto;/u);
    expect(stylesheet).toMatch(/\.desktop \.sidebar__content \{[^}]*scrollbar-width: none;/u);
  });

  it("draws a snapped time range and opens the event composer with that schedule", async () => {
    mocks.listEvents.mockResolvedValue([]);
    setup("/calendar?date=2026-07-13&view=week");
    const tuesday = await screen.findByRole("region", { name: "Tuesday timeline" });
    Object.defineProperty(tuesday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 200, top: 0, width: 200 }),
    });
    const setPointerCapture = vi.fn();
    const releasePointerCapture = vi.fn();
    Object.defineProperties(tuesday, {
      releasePointerCapture: { value: releasePointerCapture },
      setPointerCapture: { value: setPointerCapture },
    });
    fireEvent.pointerDown(tuesday, { button: 1, pointerId: 10, pointerType: "mouse" });
    fireEvent.pointerDown(tuesday, { button: 0, pointerId: 11, pointerType: "touch" });

    const pointerDown = createEvent.pointerDown(tuesday, { button: 0 });
    Object.defineProperties(pointerDown, {
      button: { value: 0 },
      clientY: { value: 480 },
      pointerId: { value: 1 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerDown);
    expect(setPointerCapture).toHaveBeenCalledWith(1);
    fireEvent.pointerMove(tuesday, { clientY: 520, pointerId: 99 });
    fireEvent.pointerMove(tuesday, { clientY: 482, pointerId: 1 });
    fireEvent.keyDown(tuesday, { key: "Tab" });
    const pointerMove = createEvent.pointerMove(tuesday);
    Object.defineProperties(pointerMove, {
      clientY: { value: 492 },
      pointerId: { value: 1 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerMove);
    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 10 AM to 10:15 AM");
    const pointerUp = createEvent.pointerUp(tuesday);
    Object.defineProperties(pointerUp, {
      clientY: { value: 492 },
      pointerId: { value: 1 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerUp);
    expect(releasePointerCapture).toHaveBeenCalledWith(1);

    await waitFor(() =>
      expect(document.querySelector(".calendar-floating-nav__composer")).toBeInTheDocument(),
    );
    expect(screen.getByRole("textbox", { name: "Starts hour" })).toHaveValue("10");
    expect(screen.getByRole("textbox", { name: "Starts minute" })).toHaveValue("00");
    expect(screen.getByRole("textbox", { name: "Ends hour" })).toHaveValue("10");
    expect(screen.getByRole("textbox", { name: "Ends minute" })).toHaveValue("15");
  });

  it("honors a full-day default duration for keyboard event creation", async () => {
    mocks.listEvents.mockResolvedValue([]);
    mocks.getWorkspaceSettings.mockResolvedValue({
      workspace: "calendar",
      revision: 1,
      preferences: {
        ...getDefaultWorkspacePreferences("calendar"),
        defaultEventDurationMinutes: 1440,
      },
    });
    setup("/calendar?date=2026-07-13&view=week");
    const tuesday = await screen.findByRole("region", { name: "Tuesday timeline" });
    const target = within(tuesday).getByRole("button", {
      name: "Create an event range on Tuesday with the keyboard",
    });
    fireEvent.keyDown(target, { key: "Enter" });
    fireEvent.keyDown(target, { key: "Enter" });
    expect(await screen.findByRole("button", { name: "Starts date, Jul 14" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ends date, Jul 15" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Starts hour" })).toHaveValue("9");
    expect(screen.getByRole("textbox", { name: "Ends hour" })).toHaveValue("9");
  });

  it("cancels pointer range creation with Escape and creates a keyboard-selected range", async () => {
    mocks.listEvents.mockResolvedValue([]);
    setup("/calendar?date=2026-07-13&view=week");
    const tuesday = await screen.findByRole("region", { name: "Tuesday timeline" });
    Object.defineProperty(tuesday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 200, top: 0, width: 200 }),
    });
    const pointerDown = createEvent.pointerDown(tuesday, { button: 0 });
    Object.defineProperties(pointerDown, {
      button: { value: 0 },
      clientY: { value: 480 },
      pointerId: { value: 1 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerDown);
    const pointerMove = createEvent.pointerMove(tuesday);
    Object.defineProperties(pointerMove, {
      clientY: { value: 492 },
      pointerId: { value: 1 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerMove);
    fireEvent.keyDown(tuesday, { key: "Enter" });
    fireEvent.keyDown(tuesday, { key: "Escape" });
    fireEvent.pointerUp(tuesday, { pointerId: 1 });
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(document.querySelector(".calendar-floating-nav__composer")).not.toBeInTheDocument();

    const keyboardTarget = within(tuesday).getByRole("button", {
      name: "Create an event range on Tuesday with the keyboard",
    });
    keyboardTarget.focus();
    fireEvent.keyDown(keyboardTarget, { key: "ArrowDown" });
    fireEvent.keyDown(keyboardTarget, { key: "Enter" });
    for (let index = 0; index < 50; index += 1) {
      fireEvent.keyDown(keyboardTarget, { key: "ArrowUp" });
    }
    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 12 AM to 9 AM");
    for (let index = 0; index < 100; index += 1) {
      fireEvent.keyDown(keyboardTarget, { key: "ArrowDown" });
    }
    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 9 AM to 12 AM");
    fireEvent.keyDown(keyboardTarget, { key: "Escape" });
    fireEvent.keyDown(keyboardTarget, { key: "Enter" });
    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 9 AM to 10 AM");
    fireEvent.keyDown(keyboardTarget, { key: "ArrowUp" });
    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 9 AM to 9:45 AM");
    fireEvent.keyDown(keyboardTarget, { key: "ArrowDown" });
    fireEvent.keyDown(keyboardTarget, { key: "ArrowDown" });
    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 9 AM to 10:15 AM");
    fireEvent.keyDown(keyboardTarget, { key: "Enter" });
    expect(await screen.findByRole("textbox", { name: "Starts hour" })).toHaveValue("9");
    expect(screen.getByRole("textbox", { name: "Ends minute" })).toHaveValue("15");
  });

  it("labels a range ending at midnight as 12 AM", async () => {
    mocks.listEvents.mockResolvedValue([]);
    setup("/calendar?date=2026-07-13&view=week");
    const tuesday = await screen.findByRole(
      "region",
      { name: "Tuesday timeline" },
      { timeout: 5000 },
    );
    Object.defineProperty(tuesday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 200, top: 0, width: 200 }),
    });
    const pointerDown = createEvent.pointerDown(tuesday, { button: 0 });
    Object.defineProperties(pointerDown, {
      button: { value: 0 },
      clientY: { value: 1140 },
      pointerId: { value: 2 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerDown);
    const pointerMove = createEvent.pointerMove(tuesday);
    Object.defineProperties(pointerMove, {
      clientY: { value: 1152 },
      pointerId: { value: 2 },
      pointerType: { value: "mouse" },
    });
    fireEvent(tuesday, pointerMove);

    expect(screen.getByRole("status")).toHaveAccessibleName("New event from 11:45 PM to 12 AM");
  });

  it("describes all-day, multi-day, and overnight event ranges", async () => {
    const multiDay = {
      ...allDayEvent,
      endsAt: "2026-07-16T00:00:00.000Z",
      id: "66666666-6666-4666-8666-666666666666",
      title: "Retreat",
    };
    const overnight = {
      ...event,
      endsAt: "2026-07-14T01:00:00.000Z",
      id: "77777777-7777-4777-8777-777777777777",
      location: null,
      startsAt: "2026-07-13T23:00:00.000Z",
      title: "Overnight work",
    };
    const crossYear = {
      ...event,
      endsAt: "2027-01-01T01:00:00.000Z",
      id: "77777777-7777-4777-8777-777777777778",
      location: null,
      startsAt: "2026-12-31T23:00:00.000Z",
      title: "New year work",
    };
    mocks.listEvents.mockResolvedValue([allDayEvent, multiDay, overnight, crossYear]);
    mocks.getDailyBrief.mockResolvedValue({
      allDay: [allDayEvent, multiDay],
      anytime: [],
      capacity,
      generatedAt: now,
      laterToday: [overnight, crossYear],
      next: overnight,
      now: [],
      overdue: [],
      timeZone: "UTC",
      tasks: [],
      completedTasks: [],
      today: [reminder, completedReminder],
      tomorrow: [],
    });
    setup();
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("button", { name: /All day Quiet day/ }));
    expect(screen.getByText("Monday, July 13, 2026 · All day")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(screen.getByRole("button", { name: /All day Retreat/ }));
    expect(
      screen.getByText("Monday, July 13, 2026 – Wednesday, July 15, 2026 · All day"),
    ).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(screen.getByRole("button", { name: /^11:00 PM Overnight work/ }));
    await browser.click(screen.getByRole("menuitem", { name: "View Event in Calendar" }));
    expect(await screen.findByText("Jul 13, 11:00 PM – Jul 14, 1:00 AM")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Today at a Glance",
      }),
    );
    await browser.click(screen.getByRole("button", { name: /^11:00 PM New year work/ }));
    await browser.click(screen.getByRole("menuitem", { name: "View Event in Calendar" }));
    expect(
      await screen.findByText("Dec 31, 2026, 11:00 PM – Jan 1, 2027, 1:00 AM"),
    ).toBeInTheDocument();
  });

  it("reschedules writable events by drag and rolls back rejected moves", async () => {
    const readonlyEvent = {
      ...event,
      calendarId: googleCalendar.id,
      id: "55555555-5555-4555-8555-555555555555",
      provider: "google" as const,
      title: "Readonly block",
    };
    mocks.listEvents.mockResolvedValue([event, allDayEvent, readonlyEvent]);
    const view = setup("/calendar");
    await screen.findByText("Focus block");
    const focusBlock = screen.getByRole("button", { name: /^1:00 PM Focus block/ });
    const monday = screen.getByRole("region", { name: "Monday timeline" });
    const transfer = dragDataTransfer();
    fireEvent.dragOver(monday, { dataTransfer: transfer });
    fireEvent.dragStart(focusBlock, { dataTransfer: transfer });
    expect(focusBlock).toHaveAttribute("draggable", "true");
    expect(monday).toHaveClass("is-drag-target");
    Object.defineProperty(monday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 200, top: 0, width: 200 }),
    });
    const cancelQueries = vi
      .spyOn(view.queryClient, "cancelQueries")
      .mockRejectedValueOnce(new Error("Event cache unavailable"));
    fireEvent.dragOver(monday, { dataTransfer: transfer });
    dropCalendarEvent(monday, transfer, 480);
    expect(await screen.findByText("Couldn’t move this event. Try again.")).toBeInTheDocument();
    expect(mocks.updateEvent).not.toHaveBeenCalled();
    cancelQueries.mockRestore();

    const successfulTransfer = dragDataTransfer();
    fireEvent.dragStart(focusBlock, { dataTransfer: successfulTransfer });
    dropCalendarEvent(monday, successfulTransfer, 480);
    await waitFor(() =>
      expect(mocks.updateEvent).toHaveBeenCalledWith(id, {
        endsAt: "2026-07-13T11:00:00.000Z",
        startsAt: "2026-07-13T10:00:00.000Z",
        // The move is conditioned on the revision it was dropped from (NOH-150).
        expectedUpdatedAt: event.updatedAt,
        expectedBlockUpdatedAtById: {},
      }),
    );
    fireEvent.dragEnd(focusBlock, { dataTransfer: successfulTransfer });

    let rejectMove: (error: Error) => void = () => undefined;
    mocks.updateEvent.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectMove = reject;
      }),
    );
    const secondTransfer = dragDataTransfer();
    fireEvent.dragStart(screen.getByRole("button", { name: /^1:00 PM Focus block/ }), {
      dataTransfer: secondTransfer,
    });
    dropCalendarEvent(monday, secondTransfer, 576);
    expect(mocks.updateEvent).toHaveBeenCalled();
    rejectMove(new Error("Provider rejected move"));
    expect(await screen.findByText("Couldn’t move this event. Try again.")).toBeInTheDocument();

    const callsBeforeReadonlyDrop = mocks.updateEvent.mock.calls.length;
    const readonly = screen.getByRole("button", { name: /^1:00 PM Readonly block/ });
    expect(readonly).toHaveAttribute("draggable", "false");
    const readonlyTransfer = dragDataTransfer();
    fireEvent.dragStart(readonly, { dataTransfer: readonlyTransfer });
    dropCalendarEvent(monday, readonlyTransfer, 675);
    expect(mocks.updateEvent).toHaveBeenCalledTimes(callsBeforeReadonlyDrop);
    // Keep the read-only hold independent of Radix's touch context-menu timer.
    const mousePointerDown = () => {
      const pointer = createEvent.pointerDown(readonly);
      Object.defineProperty(pointer, "pointerType", { value: "mouse" });
      fireEvent(readonly, pointer);
    };
    fireEvent.pointerCancel(readonly);
    mousePointerDown();
    expect(
      await screen.findByRole("tooltip", {
        name: "Readonly Google is read-only, so this event can’t be moved.",
      }),
    ).toBeInTheDocument();
    expect(readonly).toHaveClass("is-move-blocked");
    fireEvent.click(readonly);
    expect(screen.queryByText(/write through to Google Calendar/)).not.toBeInTheDocument();
    mousePointerDown();
    await new Promise((resolve) => window.setTimeout(resolve, 400));
    fireEvent.click(readonly);
    expect(screen.queryByText(/write through to Google Calendar/)).not.toBeInTheDocument();
    mousePointerDown();
    fireEvent.click(readonly);
    expect(await screen.findByText(/write through to Google Calendar/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Event" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const browser = userEvent.setup();
    await browser.click(screen.getByRole("button", { name: "View Monday, July 13, 2026" }));
    const dayTimeline = screen.getByRole("region", {
      name: "24-hour schedule with 15-minute marks",
    });
    Object.defineProperty(dayTimeline, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 400, top: 0, width: 400 }),
    });
    const dayTransfer = dragDataTransfer();
    const dayEvent = screen.getByRole("button", { name: /^1:00 PM Focus block/ });
    fireEvent.dragStart(dayEvent, { dataTransfer: dayTransfer });
    dragOverCalendarEvent(dayTimeline, dayTransfer, 528);
    expect(screen.getByRole("status")).toHaveAccessibleName("Move to Mon, Jul 13 at 11 AM");
    dragLeaveCalendarEvent(dayTimeline, dayTimeline);
    expect(document.querySelector(".calendar-drag-overlay")).toHaveTextContent("11 AM");
    dragLeaveCalendarEvent(dayTimeline, null);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    dragOverCalendarEvent(dayTimeline, dayTransfer, 528);
    dropCalendarEvent(dayTimeline, dayTransfer, 528);
    await waitFor(() =>
      expect(mocks.updateEvent).toHaveBeenCalledTimes(callsBeforeReadonlyDrop + 1),
    );
    fireEvent.contextMenu(dayTimeline, { clientY: 528 });
    await browser.click(await screen.findByRole("menuitem", { name: "New event here" }));
    expect(await screen.findByRole("dialog", { name: "Create event" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.contextMenu(dayTimeline, { clientY: 528 });
    expect(screen.getByRole("menuitem", { name: "Paste event" })).toBeEnabled();
    await browser.keyboard("{Escape}");
    fireEvent.contextMenu(dayEvent);
    expect(await screen.findByRole("menuitem", { name: "Copy event" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Delete event" })).toBeInTheDocument();
    await browser.keyboard("{Escape}");

    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Month" }));
    const allDay = await screen.findByRole("button", { name: /All day Quiet day/ });
    const targetDay = screen
      .getByRole("button", { name: "View Tuesday, July 14, 2026" })
      .closest("section") as HTMLElement;
    const monthTransfer = dragDataTransfer(false);
    fireEvent.dragOver(targetDay, { dataTransfer: monthTransfer });
    fireEvent.dragStart(allDay, { dataTransfer: monthTransfer });
    fireEvent.dragOver(targetDay, { dataTransfer: monthTransfer });
    dropCalendarEvent(targetDay, monthTransfer);
    await waitFor(() =>
      expect(mocks.updateEvent).toHaveBeenCalledWith(secondId, {
        endsAt: "2026-07-15T00:00:00.000Z",
        startsAt: "2026-07-14T00:00:00.000Z",
        expectedUpdatedAt: allDayEvent.updatedAt,
        expectedBlockUpdatedAtById: {},
      }),
    );
    fireEvent.dragEnd(allDay, { dataTransfer: monthTransfer });

    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Day" }));
    const contextualEvent = await screen.findByRole("button", { name: /^1:00 PM Focus block/ });
    const writeEvent = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    fireEvent.contextMenu(contextualEvent);
    await browser.click(await screen.findByRole("menuitem", { name: "Copy event" }));
    expect(writeEvent).toHaveBeenCalledWith(JSON.stringify(event));

    fireEvent.contextMenu(contextualEvent);
    await browser.click(await screen.findByRole("menuitem", { name: "Duplicate event" }));
    await waitFor(() =>
      expect(mocks.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Focus block copy" }),
      ),
    );

    fireEvent.contextMenu(contextualEvent);
    await browser.click(await screen.findByRole("menuitem", { name: "Cut event" }));
    await browser.click(
      within(await screen.findByRole("dialog", { name: "Cut event?" })).getByRole("button", {
        name: "Cut event",
      }),
    );
    await waitFor(() => expect(mocks.deleteEvent).toHaveBeenCalledWith(id));
    view.unmount();
  }, 15_000);

  it("keeps the event start under its original grid position when dragging from its middle", async () => {
    mocks.listEvents.mockResolvedValue([event]);
    setup("/calendar");
    const focusBlock = await screen.findByRole("button", { name: /^1:00 PM Focus block/ });
    const monday = screen.getByRole("region", { name: "Monday timeline" });
    Object.defineProperty(focusBlock, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 672, height: 48, left: 0, right: 200, top: 624, width: 200 }),
    });
    Object.defineProperty(monday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 200, top: 0, width: 200 }),
    });
    const transfer = dragDataTransfer();
    const dragStart = createEvent.dragStart(focusBlock, { dataTransfer: transfer });
    Object.defineProperty(dragStart, "clientY", { value: 648 });
    fireEvent(focusBlock, dragStart);
    const protectedTransfer = {
      ...transfer,
      getData: () => "",
    } as DataTransfer;
    dragOverCalendarEvent(monday, protectedTransfer, 648);

    expect(screen.getByRole("status")).toHaveAccessibleName("Move to Mon, Jul 13 at 1 PM");
  });

  it("leaves an empty origin and shows the target time on the held event", async () => {
    mocks.listEvents.mockResolvedValue([event]);
    setup("/calendar");
    const focusBlock = await screen.findByRole("button", { name: /^1:00 PM Focus block/ });
    const monday = screen.getByRole("region", { name: "Monday timeline" });
    Object.defineProperty(focusBlock, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 672, height: 48, left: 0, right: 200, top: 624, width: 200 }),
    });
    Object.defineProperty(monday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 1152, height: 1152, left: 0, right: 200, top: 0, width: 200 }),
    });
    const transfer = dragDataTransfer();
    const dragStart = createEvent.dragStart(focusBlock, { dataTransfer: transfer });
    Object.defineProperties(dragStart, {
      clientX: { value: 100 },
      clientY: { value: 648 },
    });
    fireEvent(focusBlock, dragStart);
    expect(focusBlock).toHaveClass("is-dragging");
    expect(focusBlock).toHaveTextContent("Focus block");

    dragOverCalendarEvent(monday, transfer, 648);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(document.querySelector(".calendar-drag-overlay")).toHaveTextContent("Mon, Jul 131 PM");
  });

  it("preserves an explicit Follow-off link when Calendar first loads on today", async () => {
    const view = setup("/calendar?date=2026-07-13&follow=0");
    await screen.findByRole("region", { name: "Monday timeline" });

    await waitFor(() => expect(view.location.value).toContain("follow=0"));
  });

  it("keeps clipboard failures recoverable and confirms cutting a calendar event", async () => {
    const browser = userEvent.setup();
    setup("/calendar?view=day&date=2026-07-13");
    const item = await screen.findByRole("button", { name: /^1:00 PM Focus block/ });
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("clipboard denied"));
    fireEvent.contextMenu(item);
    await browser.click(await screen.findByRole("menuitem", { name: "Cut event" }));
    expect(
      await screen.findByText("Couldn’t copy this event. Check clipboard access and try again."),
    ).toBeInTheDocument();
    expect(mocks.deleteEvent).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    write.mockResolvedValue(undefined);
    fireEvent.contextMenu(item);
    await browser.click(await screen.findByRole("menuitem", { name: "Copy event" }));
    expect(await screen.findByText("Event copied.")).toBeInTheDocument();
    expect(write).toHaveBeenCalledWith(JSON.stringify(event));
    fireEvent.contextMenu(item);
    await browser.click(await screen.findByRole("menuitem", { name: "Cut event" }));
    const dialog = await screen.findByRole("dialog", { name: "Cut event?" });
    expect(mocks.deleteEvent).not.toHaveBeenCalled();
    await browser.click(within(dialog).getByRole("button", { name: "Cut event" }));
    await waitFor(() => expect(mocks.deleteEvent).toHaveBeenCalledWith(id));
  });

  it("validates pasted calendar data before writing and supports duplicate and delete commands", async () => {
    const browser = userEvent.setup();
    setup("/calendar?view=day&date=2026-07-13");
    await screen.findByRole("button", { name: /^1:00 PM Focus block/ });
    const timeline = screen.getByRole("region", { name: "24-hour schedule with 15-minute marks" });
    const read = vi
      .spyOn(navigator.clipboard, "readText")
      .mockRejectedValueOnce(new Error("clipboard denied"));
    fireEvent.contextMenu(timeline, { clientY: 128 });
    await browser.click(await screen.findByRole("menuitem", { name: "Paste event" }));
    expect(
      await screen.findByText("Couldn’t read the clipboard. Check clipboard access and try again."),
    ).toBeInTheDocument();
    expect(mocks.createEvent).not.toHaveBeenCalled();
    for (const invalid of [
      "not JSON",
      JSON.stringify({ title: "Incomplete" }),
      JSON.stringify({ ...event, startsAt: "invalid date" }),
    ]) {
      toast.dismiss();
      read.mockResolvedValueOnce(invalid);
      fireEvent.contextMenu(timeline, { clientY: 128 });
      await browser.click(await screen.findByRole("menuitem", { name: "Paste event" }));
      await waitFor(() => expect(read).toHaveBeenCalled());
      expect(
        (await screen.findAllByText("Copy an event from nohmi before pasting it here.")).length,
      ).toBeGreaterThan(0);
      expect(mocks.createEvent).not.toHaveBeenCalled();
    }
    mocks.createEvent.mockRejectedValueOnce(new Error("Network lost"));
    read.mockResolvedValueOnce(JSON.stringify(event));
    fireEvent.contextMenu(timeline, { clientY: 128 });
    await browser.click(await screen.findByRole("menuitem", { name: "Paste event" }));
    await waitFor(() =>
      expect(mocks.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ title: event.title }),
      ),
    );
    const pasteFailure = await screen.findByText(
      /Couldn’t confirm whether we could paste this event/,
    );
    expect(pasteFailure.closest("[data-sonner-toast]")).not.toBeNull();
    expect(timeline).not.toContainElement(pasteFailure);
    mocks.createEvent.mockRejectedValueOnce(new Error("Network lost"));
    const item = screen.getByRole("button", { name: /^1:00 PM Focus block/ });
    fireEvent.contextMenu(item);
    await browser.click(await screen.findByRole("menuitem", { name: "Duplicate event" }));
    const duplicateFailure = await screen.findByText(
      /Couldn’t confirm whether we could duplicate this event/,
    );
    expect(duplicateFailure.closest("[data-sonner-toast]")).not.toBeNull();
    expect(timeline).not.toContainElement(duplicateFailure);
    await waitFor(() =>
      expect(mocks.createEvent).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Focus block copy" }),
      ),
    );
    fireEvent.contextMenu(item);
    await browser.click(await screen.findByRole("menuitem", { name: "Delete event" }));
    expect(mocks.deleteEvent).not.toHaveBeenCalled();
    await browser.click(
      within(await screen.findByRole("dialog", { name: "Delete event?" })).getByRole("button", {
        name: "Delete event",
      }),
    );
    await waitFor(() => expect(mocks.deleteEvent).toHaveBeenCalledWith(id));
    fireEvent.contextMenu(timeline, { clientY: 128 });
    await browser.click(await screen.findByRole("menuitem", { name: "New event here" }));
    expect(await screen.findByLabelText("Title")).toBeInTheDocument();
  });

  it("keeps Calendar deep-link views transient and saves explicit view choices", async () => {
    const view = setup("/calendar?view=day&date=2026-07-13&follow=0");
    const browser = userEvent.setup();
    await screen.findByRole("button", { name: "Calendar view: day" });
    expect(mocks.updateWorkspaceSettings).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Calendar view: day" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Month" }));
    await waitFor(() =>
      expect(mocks.updateWorkspaceSettings).toHaveBeenCalledWith("calendar", {
        expectedRevision: 0,
        preferences: { calendarView: "month" },
      }),
    );
    view.unmount();
  });

  it("navigates calendar views, follow state, event controls, and dates", async () => {
    const view = setup("/calendar");
    const browser = userEvent.setup();
    expect(await screen.findByRole("button", { name: "Calendar view: week" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).getByRole("heading", {
        name: "July 12–18, 2026",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Calendar controls" })).toBeInTheDocument();
    await screen.findByText("Focus block");
    expect(screen.getByRole("button", { name: /2 of 3 calendars/ })).toBeInTheDocument();
    expect(
      screen.queryByRole("complementary", { name: "Calendar Sidebar" }),
    ).not.toBeInTheDocument();
    expect(document.querySelector('[aria-current="date"]')).toBeInTheDocument();
    const weekCalendar = document.querySelector(".week-calendar") as HTMLDivElement;
    const weekToday = weekCalendar.querySelector(
      'button[aria-current="date"]',
    ) as HTMLButtonElement;
    Object.defineProperty(weekCalendar, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(weekCalendar, "clientWidth", { configurable: true, value: 900 });
    Object.defineProperty(weekCalendar, "scrollLeft", {
      configurable: true,
      value: 0,
      writable: true,
    });
    Object.defineProperty(weekCalendar, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 400, height: 400, left: 0, right: 900, top: 0, width: 900 }),
    });
    Object.defineProperty(weekToday, "getBoundingClientRect", {
      configurable: true,
      value: () => ({ bottom: 30, height: 30, left: 760, right: 800, top: 0, width: 40 }),
    });
    await browser.click(screen.getByRole("button", { name: "Today" }));
    await waitFor(() => expect(weekCalendar.scrollLeft).toBeGreaterThan(0));
    // Today is an action, not a toggle, so follow state lives in the route the
    // calendar grid reads rather than a pressed state on the app-bar button.
    expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed");
    expect(view.location.value).toContain("follow=1");
    fireEvent.scroll(weekCalendar, { target: { scrollTop: 0 } });
    await waitFor(() => expect(view.location.value).toContain("follow=0"));
    fireEvent.scroll(weekCalendar, { target: { scrollTop: 0 } });
    expect(screen.getByText("12 AM")).toBeInTheDocument();
    expect(screen.getByText("12:30 AM")).toBeInTheDocument();
    expect(screen.getByText("11:30 PM")).toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("Current time"),
    );
    const focusBlock = screen.getByRole("button", { name: /^1:00 PM Focus block/ });
    expect(focusBlock).toHaveStyle({
      "--calendar-event-height": "48px",
      "--calendar-event-top": "624px",
    });
    await browser.click(screen.getByRole("button", { name: /All day Quiet day/ }));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(screen.getByRole("button", { name: "Create event" }));
    expect(screen.getByLabelText("Title")).toHaveFocus();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("button", { name: /^1:00 PM Focus block/ }));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(screen.getByRole("button", { name: "Choose date" }));
    const datePicker = screen.getByRole("region", { name: "Calendar date picker" });
    await browser.click(within(datePicker).getByRole("button", { name: /July 29/ }));
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Day" }));
    expect(await screen.findByRole("button", { name: "Calendar view: day" })).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "24-hour schedule with 15-minute marks" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Today" }));
    expect(await screen.findByRole("timer")).toBeInTheDocument();
    const dayTimelineScroll = document.querySelector(".calendar-timeline-scroll") as HTMLDivElement;
    Object.defineProperty(dayTimelineScroll, "clientHeight", { configurable: true, value: 400 });
    Object.defineProperty(dayTimelineScroll, "scrollHeight", { configurable: true, value: 1152 });
    fireEvent.scroll(dayTimelineScroll, { target: { scrollTop: 0 } });
    await waitFor(() => expect(view.location.value).toContain("follow=0"));
    fireEvent.scroll(dayTimelineScroll, { target: { scrollTop: 0 } });
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Week" }));
    expect(await screen.findByRole("region", { name: "Monday timeline" })).toBeInTheDocument();

    mocks.listEvents.mockResolvedValue([
      event,
      allDayEvent,
      {
        ...event,
        id: thirdId,
        title: "Planning",
        location: null,
        startsAt: "2026-07-12T23:30:00.000Z",
        endsAt: "2026-07-13T00:30:00.000Z",
      },
      {
        ...event,
        id: "44444444-4444-4444-8444-444444444444",
        title: "Review",
        startsAt: "2026-07-13T23:30:00.000Z",
        endsAt: "2026-07-14T00:30:00.000Z",
      },
    ]);
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Month" }));
    expect(await screen.findByText("+1 more")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Choose date" }));
    await browser.click(
      within(screen.getByRole("region", { name: "Calendar date picker" })).getByRole("button", {
        name: "Go to the Previous Month",
      }),
    );
    await browser.click(
      within(screen.getByRole("region", { name: "Calendar date picker" })).getByRole("button", {
        name: "Go to the Next Month",
      }),
    );
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("button", { name: /All day Quiet day/ }));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(screen.getByRole("button", { name: "View Monday, July 13, 2026" }));
    expect(await screen.findByRole("button", { name: "Calendar view: day" })).toBeInTheDocument();
  }, 30_000);

  it("filters Tasks across active and history views and opens reminder dialogs", async () => {
    setup("/tasks");
    const browser = userEvent.setup();
    expect(await screen.findByRole("button", { name: "Tasks view: Inbox" })).toBeInTheDocument();
    await browser.click(screen.getByRole("link", { name: "All" }));
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    await browser.selectOptions(screen.getByLabelText("Type"), "reminder");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(await screen.findByText("Test reminder")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Reminder Something to remember" }));
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("link", { name: "History" }));
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    await browser.selectOptions(screen.getByLabelText("Type"), "reminder");
    await browser.selectOptions(screen.getByLabelText("Show"), "completed");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(screen.getByRole("button", { name: "Tasks view: History" })).toBeInTheDocument();
    expect(mocks.listTaskWorkspace).toHaveBeenCalledWith({
      sort: "default",
      group: "none",
      view: "history",
      kind: "reminder",
      status: "completed",
      limit: 50,
    });
    await browser.click(screen.getByRole("link", { name: "All" }));
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    await browser.selectOptions(screen.getByLabelText("Type"), "reminder");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(screen.getByRole("button", { name: "Tasks view: All tasks" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Open Test reminder" }));
    await browser.click(screen.getByRole("button", { name: "Close" }));
  });

  it("navigates Calendar through Tasks and Today to Settings activity", async () => {
    setup("/calendar");
    const browser = userEvent.setup();
    expect(await screen.findByRole("button", { name: "Calendar view: week" })).toBeInTheDocument();
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Tasks",
      }),
    );
    expect(await screen.findByRole("button", { name: "Tasks view: Inbox" })).toBeInTheDocument();
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Today at a Glance",
      }),
    );
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Settings",
      }),
    );
    const accountSidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    await browser.click(within(accountSidebar).getByRole("link", { name: "Activity Log" }));
    expect(await screen.findByText("Reminder · created")).toBeInTheDocument();
    expect(screen.getByText("Agent", { exact: true })).toBeInTheDocument();
    expect(screen.getByText("Connector", { exact: true })).toBeInTheDocument();
    expect(screen.getByText("System", { exact: true })).toBeInTheDocument();
    expect(screen.getByText("You", { exact: true })).toBeInTheDocument();
  });

  it("keeps Activity search results and URL state aligned", async () => {
    const view = setup("/settings?section=activity");
    const browser = userEvent.setup();
    try {
      expect(await screen.findByText("Reminder · created")).toBeInTheDocument();
    } catch (error) {
      let diagnostic = "diagnostic-unavailable";
      try {
        const [pathname, search = ""] = (view.location.value.split("#")[0] ?? "").split("?");
        const params = new URLSearchParams(search);
        const state = view.queryClient
          .getQueryCache()
          .findAll({ queryKey: ["activity"], exact: true })[0]?.state;
        const status = state?.status;
        const fetchStatus = state?.fetchStatus;
        const serialized = JSON.stringify({
          canonicalActivity:
            pathname === "/settings" && params.get("page") === "activity" && !params.has("section"),
          legacyActivity: pathname === "/settings" && params.get("section") === "activity",
          hasSearch: params.has("q"),
          query: {
            status: status && ["pending", "success", "error"].includes(status) ? status : "absent",
            fetchStatus:
              fetchStatus && ["fetching", "paused", "idle"].includes(fetchStatus)
                ? fetchStatus
                : "absent",
            errorPresent: state?.error != null,
            dataCount: Array.isArray(state?.data) ? Math.min(999, state.data.length) : 0,
          },
          listActivityCalls: Math.min(999, mocks.listActivity.mock.calls.length),
          activityRegionPresent: !!view.container.querySelector('[aria-label="Activity history"]'),
          loadingPresent: !!view.container.querySelector('[aria-label="Loading activity"]'),
          recoveryPresent: screen.queryAllByRole("dialog", { name: "Let’s reconnect" }).length > 0,
        });
        if (serialized.length <= 1024) diagnostic = serialized;
      } catch {
        // Preserve the original assertion if bounded observation fails.
      }
      try {
        console.error("activity-readiness-v1", diagnostic);
      } catch {
        // Diagnostic delivery must not replace the original assertion error.
      }
      throw error;
    }
    const activitySearch = screen.getByRole("searchbox", { name: "Search activity" });
    await browser.type(activitySearch, "system");
    expect(view.location.value).toBe("/settings?page=activity&q=system");
    expect(await screen.findByText("System", { exact: true })).toBeInTheDocument();
    expect(screen.queryByText("Agent", { exact: true })).not.toBeInTheDocument();
    await browser.clear(activitySearch);
    expect(view.location.value).toBe("/settings?page=activity");
    expect(await screen.findByText("Agent", { exact: true })).toBeInTheDocument();
    await browser.type(activitySearch, "no matching audit material");
    expect(await screen.findByText("No matching activity")).toBeInTheDocument();
    await browser.clear(activitySearch);
  });

  it("manages calendars and connector accounts from Settings", async () => {
    setup("/settings?page=activity");
    const browser = userEvent.setup();
    const accountSidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    await browser.click(within(accountSidebar).getByRole("link", { name: "Profile" }));
    expect(await screen.findByRole("heading", { name: "Profile", level: 1 })).toBeInTheDocument();
    const settingsSidebar = screen.getByRole("complementary", {
      name: "Account utility navigation",
    });
    const settingsNavigation = within(settingsSidebar);
    expect(settingsNavigation.queryByRole("link", { name: "Invitations" })).not.toBeInTheDocument();
    await browser.click(settingsNavigation.getByRole("link", { name: "Calendar" }));
    await browser.click(screen.getByRole("switch", { name: "Hide Personal" }));
    await waitFor(() => expect(mocks.setCalendarSelected).toHaveBeenCalledWith(id, false));
    await browser.click(screen.getByRole("button", { name: "Delete Personal" }));
    await browser.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Delete calendar",
      }),
    );
    await waitFor(() => expect(mocks.deleteCalendar).toHaveBeenCalledWith(id, expect.anything()));
    await browser.click(screen.getByRole("button", { name: "Local calendar" }));
    await browser.type(screen.getByLabelText("Calendar name"), "Side project");
    await browser.click(screen.getByRole("button", { name: "Create calendar" }));
    await waitFor(() => expect(mocks.createCalendar).toHaveBeenCalled());

    await browser.click(settingsNavigation.getByRole("link", { name: "Connections" }));
    await browser.click(screen.getByRole("button", { name: "Sync Google" }));
    await waitFor(() =>
      expect(mocks.syncConnector).toHaveBeenCalledWith(secondId, expect.anything()),
    );
    await browser.click(screen.getByRole("button", { name: "Disconnect Google" }));
    await browser.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Disconnect account",
      }),
    );
    await waitFor(() =>
      expect(mocks.deleteConnector).toHaveBeenCalledWith(secondId, expect.anything()),
    );
  });

  it("returns from actual Connected agents settings to the original Finance question", async () => {
    const target = "/finances/chat?question=question-a&message=message-a";
    const rootsBeforeSetup = document.body.children.length;
    const view = setup(
      `/settings?section=agent-connections&returnTo=${encodeURIComponent(target)}`,
    );
    const browser = userEvent.setup();
    const back = await screen
      .findByRole("link", { name: "Return to conversation" })
      .catch((originalError: unknown) => {
        // Failure-only fixed-scenario capture: never serialize arbitrary DOM, URL, error or mock data.
        const marker = "FINANCE_RETURN_LINK_FAILURE_V1";
        const minimal = (captureStatus: "unavailable" | "envelope-limit") => ({
          schemaVersion: 1,
          sourceInputHead: "d31ea7bd224b5c7c863311a1a6b25e3ddfd2cca4",
          sourceInputBase: "148c43cb0b340ad2dc84411e942f22feefc8cca0",
          captureStatus,
        });
        try {
          const classify = (value: unknown, allowed: readonly string[]) =>
            typeof value === "string" && allowed.includes(value) ? value : "other";
          const count = (value: number) => Math.min(Math.max(value, 0), 100_000);
          const returnLabel = (element: Element) => {
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_ALL);
            let node = walker.nextNode();
            let text = "";
            let visited = 0;
            while (node && visited < 8 && text.length <= 80) {
              if (node.nodeType === Node.TEXT_NODE) {
                text += (node.nodeValue ?? "").slice(0, 81 - text.length);
              }
              visited += 1;
              node = walker.nextNode();
            }
            return node === null && text.length <= 80 && text.trim() === "Return to conversation";
          };
          const hiddenHint = (element: Element) => {
            let node: Element | null = element;
            let visited = 0;
            while (node && visited < 32) {
              if (node.hasAttribute("hidden") || node.getAttribute("aria-hidden") === "true") {
                return { hiddenAncestorHint: true, ancestorScanTruncated: false };
              }
              visited += 1;
              node = node.parentElement;
            }
            return { hiddenAncestorHint: false, ancestorScanTruncated: node !== null };
          };
          const childCount = (element: Element) => {
            let child = element.firstElementChild;
            let visited = 0;
            while (child && visited < 64) {
              visited += 1;
              child = child.nextElementSibling;
            }
            return { count: visited, truncated: child !== null };
          };
          const scan = (element: Element) => {
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_ALL);
            const found: { main: Element | null; settings: Element | null; title: boolean } = {
              main: null,
              settings: null,
              title: false,
            };
            const links = [];
            let shells = 0;
            let panels = 0;
            let visited = 0;
            let node: Node | null = element;
            while (node && visited < 1_024) {
              if (node instanceof Element) {
                if (node.id === "main-content") found.main ??= node;
                if (node.id === "settings-page-title") found.title = true;
                if (node.classList.contains("app-shell")) shells += 1;
                if (node.classList.contains("settings-panel")) {
                  panels += 1;
                  found.settings ??= node;
                }
                if (node.tagName === "A" && links.length < 8 && returnLabel(node)) {
                  links.push({
                    hrefMatchesExpected: node.getAttribute("href") === target,
                    ...hiddenHint(node),
                  });
                }
              }
              visited += 1;
              node = walker.nextNode();
            }
            return { found, links, shells, panels, visited, truncated: node !== null };
          };
          const own = scan(view.container);
          const global = scan(document.body);
          const dom = (element: Element | null) => {
            if (!element) return { present: false, searchTruncated: own.truncated };
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_ALL);
            const nodes = [];
            let current: Node | null = element;
            let visited = 0;
            while (current && visited < 48) {
              if (current instanceof Element) {
                const node = current;
                nodes.push({
                  tag: classify(node.tagName, [
                    "MAIN",
                    "SECTION",
                    "DIV",
                    "NAV",
                    "HEADER",
                    "H1",
                    "H2",
                    "H3",
                    "A",
                    "BUTTON",
                    "P",
                    "SPAN",
                    "FORM",
                    "INPUT",
                    "LABEL",
                    "UL",
                    "LI",
                    "ASIDE",
                  ]),
                  role: classify(node.getAttribute("role"), [
                    "main",
                    "region",
                    "navigation",
                    "heading",
                    "link",
                    "button",
                    "status",
                    "alert",
                  ]),
                  mainContent: node.id === "main-content",
                  settingsTitle: node.id === "settings-page-title",
                  settingsPanel: node.classList.contains("settings-panel"),
                  ...hiddenHint(node),
                  busy: node.getAttribute("aria-busy") === "true",
                  returnLabel: node.tagName === "A" && returnLabel(node),
                  returnHref: node.getAttribute("href") === target,
                  childElements: childCount(node),
                });
              }
              visited += 1;
              current = walker.nextNode();
            }
            return { present: true, nodes, visited, truncated: current !== null };
          };
          if (view.location.value.length > 4_096) throw new Error("Capture input limit");
          const actual = new URL(view.location.value, "https://diagnostic.invalid");
          const actualReturn = actual.searchParams.get("returnTo");
          const queryNames = [
            "me",
            "agent-connection-guide",
            "assistant-setup-status",
            "personal-os-setup-plan",
            "tokens",
            "oauth-clients",
            "connectors",
            "workspace-settings",
          ];
          const allQueries = view.queryClient.getQueryCache().getAll();
          const queries = allQueries
            .slice(0, 64)
            .filter(
              (query) =>
                typeof query.queryKey[0] === "string" && queryNames.includes(query.queryKey[0]),
            )
            .slice(0, 16)
            .map((query) => ({
              name: classify(query.queryKey[0], queryNames),
              status: classify(query.state.status, ["pending", "error", "success"]),
              fetchStatus: classify(query.state.fetchStatus, ["fetching", "paused", "idle"]),
              observers: count(query.getObserversCount()),
              hasData: query.state.data !== undefined,
              hasError: query.state.error !== null,
            }));
          const me = view.queryClient.getQueryData<User>(["me"]);
          const mockState = [
            ["getMe", mocks.getMe],
            ["getAgentConnectionGuide", mocks.getAgentConnectionGuide],
            ["getAssistantSetupStatus", mocks.getAssistantSetupStatus],
            ["listAccessTokens", mocks.listAccessTokens],
            ["listOAuthClients", mocks.listOAuthClients],
          ] as const;
          const snapshot = {
            ...minimal("envelope-limit"),
            captureStatus: "captured",
            sourceBinding:
              "Input tuple only; bind diagnostic successor through its hosted source receipt",
            failureKind: originalError instanceof Error ? "Error" : "non-Error",
            router: {
              pathname: classify(actual.pathname, [
                "/settings",
                "/finances/chat",
                "/login",
                "/today",
              ]),
              section: classify(actual.searchParams.get("section"), ["agent-connections"]),
              page: classify(actual.searchParams.get("page"), ["connections", "agent-connections"]),
              subpage: classify(actual.searchParams.get("subpage"), ["agent-connections"]),
              parameterCount: count(actual.searchParams.size),
              returnToPresent: actualReturn !== null,
              returnToMatchesExpected: actualReturn === target,
              unexpectedParameterPresent: [...actual.searchParams.keys()].some(
                (key) => !["section", "page", "subpage", "returnTo"].includes(key),
              ),
            },
            auth: {
              meQueryStatus: classify(view.queryClient.getQueryState(["me"])?.status, [
                "pending",
                "error",
                "success",
              ]),
              fixtureOwnerMatches: me?.id === user.id,
              hasUserData: me !== undefined,
            },
            mocks: mockState.map(([name, mock]) => ({
              name,
              callCount: count(mock.mock.calls.length),
              resultKinds: mock.mock.results
                .slice(-8)
                .map((result) => classify(result.type, ["return", "throw", "incomplete"])),
            })),
            queries,
            queryScanTruncated: allQueries.length > 64,
            mainDom: dom(own.found.main),
            settingsDom: dom(own.found.settings),
            settingsHeadingPresent: own.found.title,
            roots: {
              beforeSetup: count(rootsBeforeSetup),
              atFailure: childCount(document.body),
              currentContainerConnected: view.container.isConnected,
              currentContainerInBody: document.body.contains(view.container),
              shellsInCurrentContainer: own.shells,
              shellsInBody: global.shells,
              settingsPanelsInCurrentContainer: own.panels,
              settingsPanelsInBody: global.panels,
              ownScanVisited: own.visited,
              globalScanVisited: global.visited,
              ownScanTruncated: own.truncated,
              globalScanTruncated: global.truncated,
            },
            returnLinks: own.links,
            globalReturnLinkCount: global.links.length,
            limits: {
              domNodesEach: 48,
              rootScanNodesEach: 1_024,
              textTraversalNodesEach: 8,
              routerInputCharacters: 4_096,
              textCharactersEach: 80,
              ancestorsEach: 32,
              childrenEach: 64,
              outputBytes: 32 * 1024,
              queriesInspected: 64,
              queries: 16,
              mockResultsEach: 8,
            },
            omitted:
              "All raw text/attributes, URL keys/values, Error names/messages, query data/errors, mock arguments/results, environment and network. Hidden flags are hints, not accessibility proof; mock return kinds do not settle Promises.",
          };
          const serialized = JSON.stringify(snapshot);
          const output = `${marker} ${serialized}`;
          console.error(
            Buffer.byteLength(output, "utf8") <= 32 * 1024
              ? output
              : `${marker} ${JSON.stringify(minimal("envelope-limit"))}`,
          );
        } catch {
          try {
            console.error(`${marker} ${JSON.stringify(minimal("unavailable"))}`);
          } catch {
            // Even an unavailable stderr transport must preserve the original failure.
          }
        }
        throw originalError;
      });
    expect(back).toHaveAttribute("href", target);
    expect(await screen.findByDisplayValue("https://mcp.example.com/mcp")).toBeInTheDocument();
    await browser.click(back);
    await waitFor(() => expect(view.location.value).toBe(target));
  });

  it("creates and revokes a connected-agent token", async () => {
    setup("/settings?page=connections");
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("link", { name: "Open Connected Agents" }));
    expect(await screen.findByDisplayValue("https://mcp.example.com/mcp")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Set up a local token" }));
    await browser.clear(screen.getByLabelText("Token name"));
    await browser.click(screen.getByRole("button", { name: "Create local token" }));
    expect(screen.getByLabelText("Token name")).toHaveAttribute("aria-invalid", "true");
    await browser.type(screen.getByLabelText("Token name"), "Codex morning");
    await browser.click(screen.getByRole("radio", { name: /Daily brief/ }));
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: /Daily brief/ })).toHaveAttribute(
        "data-state",
        "on",
      ),
    );
    await browser.click(screen.getByText(/Fine-tune permissions/));
    await browser.click(screen.getByLabelText("Read mail"));
    await browser.click(screen.getByRole("button", { name: "Create local token" }));
    await waitFor(() =>
      expect(mocks.createAccessToken).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Codex morning" }),
      ),
    );
    expect(await screen.findByText("pos_secret")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Dismiss token" }));
    await browser.click(screen.getByRole("button", { name: "Revoke Active agent" }));
    await browser.click(screen.getByRole("button", { name: "Revoke access" }));
    await waitFor(() =>
      expect(mocks.deleteAccessToken).toHaveBeenCalledWith(id, expect.anything()),
    );
  });

  it("updates profile, appearance, security, authorization, and logout", async () => {
    setup("/settings?page=connections&subpage=agent-connections");
    const browser = userEvent.setup();
    const settingsNavigation = within(
      await screen.findByRole("complementary", {
        name: "Account utility navigation",
      }),
    );
    await browser.click(settingsNavigation.getByRole("link", { name: "Profile" }));
    await browser.click(await screen.findByRole("button", { name: "Edit First name" }));
    await browser.clear(screen.getByLabelText("First name"));
    await browser.type(screen.getByLabelText("First name"), "Updated");
    await browser.keyboard("{Enter}");
    await waitFor(() =>
      expect(mocks.updateUser).toHaveBeenCalledWith({
        displayName: expect.stringContaining("Updated"),
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(settingsNavigation.getByRole("link", { name: "Appearance" }));
    expect(screen.queryByRole("radiogroup", { name: "Accent color" })).not.toBeInTheDocument();
    await browser.click(screen.getByRole("radio", { name: "Dark" }));
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith({ theme: "dark" }));
    mocks.updateUser.mockRejectedValueOnce(new Error("Appearance unavailable"));
    await browser.click(screen.getByRole("radio", { name: "Light" }));
    expect(await screen.findByText(/Couldn’t save your appearance/)).toBeInTheDocument();
    await browser.click(settingsNavigation.getByRole("link", { name: "Security & Access" }));
    // Related rows write the canonical page, never a legacy `?section=` link (NOH-158).
    expect(screen.getByRole("link", { name: "Open Signed-In Devices" })).toHaveAttribute(
      "href",
      "/settings?page=security&subpage=sessions",
    );
    expect(screen.getByRole("link", { name: "Open Workspace Access" })).toHaveAttribute(
      "href",
      "/settings?page=security&subpage=workspace-access",
    );
    await browser.click(screen.getByRole("link", { name: "Open Signed-In Devices" }));
    await browser.click(
      screen.getAllByRole("button", { name: "Revoke session" })[0] as HTMLElement,
    );
    await browser.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Revoke session",
      }),
    );
    await waitFor(() => expect(mocks.revokeSession).toHaveBeenCalled());
    await browser.click(settingsNavigation.getByRole("link", { name: "Connections" }));
    await browser.click(screen.getByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "Google" }));
    await waitFor(() => expect(mocks.getGoogleAuthorizationUrl).toHaveBeenCalled());
    let resolveLogout: (() => void) | undefined;
    mocks.logout.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveLogout = resolve;
        }),
    );
    await browser.click(settingsNavigation.getByRole("link", { name: "Security & Access" }));
    await browser.click(screen.getByRole("button", { name: "Log out" }));
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Log out" }),
    );
    await waitFor(() => expect(mocks.logout).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Log out" })).toBeDisabled();
    resolveLogout?.();
    await waitFor(() => expect(screen.getByRole("button", { name: "Log out" })).toBeEnabled());
  });

  it("defaults to a compact calendar view on small screens and preserves view navigation", async () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        matches: true,
        removeEventListener: vi.fn(),
      }),
    });
    const view = setup("/calendar");
    const browser = userEvent.setup();
    expect(await screen.findByRole("button", { name: "Calendar view: day" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Week" }));
    expect(await screen.findByRole("button", { name: "Calendar view: week" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Day" }));
    expect(await screen.findByRole("button", { name: "Calendar view: day" })).toBeInTheDocument();
    view.unmount();
    mocks.listEvents.mockResolvedValue([event]);
    const singularView = setup("/calendar?view=day&date=2026-07-13");
    expect(await screen.findByRole("button", { name: /^1:00 PM Focus block/ })).toBeInTheDocument();
    singularView.unmount();
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: originalMatchMedia,
    });
  }, 10_000);

  it("updates the calendar body and header when only the phone breakpoint changes", async () => {
    const original = window.matchMedia;
    const listeners = new Set<() => void>();
    const phone = {
      matches: false,
      addEventListener: vi.fn((_type: string, listener: () => void) => listeners.add(listener)),
      removeEventListener: vi.fn((_type: string, listener: () => void) =>
        listeners.delete(listener),
      ),
    };
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => (query === "(max-width: 560px)" ? phone : original(query))),
    );
    try {
      const view = setup("/calendar");
      await screen.findByLabelText("Calendar week navigation");
      await act(async () => {
        phone.matches = true;
        for (const listener of listeners) listener();
      });
      expect(await screen.findByLabelText("Calendar day navigation")).toBeVisible();
      expect(screen.getByRole("button", { name: "Calendar view: day" })).toBeVisible();
      view.unmount();
      expect(listeners.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("follows a system appearance change for system-mode accounts", async () => {
    const listeners = new Set<(event: MediaQueryListEvent) => void>();
    const media = {
      addEventListener: vi.fn((_type: string, callback: (event: MediaQueryListEvent) => void) => {
        listeners.add(callback);
      }),
      matches: false,
      removeEventListener: vi.fn(
        (_type: string, callback: (event: MediaQueryListEvent) => void) => {
          listeners.delete(callback);
        },
      ),
    };
    vi.stubGlobal("matchMedia", vi.fn().mockReturnValue(media));
    const view = setup("/settings?page=appearance");
    await screen.findByRole("heading", { name: "Appearance", level: 2 });
    expect(document.documentElement).not.toHaveClass("dark");

    media.matches = true;
    for (const listener of listeners) listener(new Event("change") as MediaQueryListEvent);
    expect(document.documentElement).toHaveClass("dark");

    view.unmount();
    expect(media.removeEventListener).toHaveBeenCalledWith("change", expect.any(Function));

    mocks.getMe.mockResolvedValue({ ...user, theme: "dark" });
    const fixedView = setup("/settings?page=appearance");
    await screen.findByRole("heading", { name: "Appearance", level: 2 });
    expect(document.documentElement).toHaveClass("dark");
    fixedView.unmount();
  });

  it("opens both global creation paths and groups repeated agent activity", async () => {
    mocks.listActivity.mockResolvedValue([
      {
        id: "1",
        action: "reminder.created",
        actorId: id,
        actorType: "agent",
        before: null,
        after: {},
        createdAt: now,
        entityId: id,
        entityType: "reminder",
        requestId: "batch-request",
      },
      {
        id: "2",
        action: "reminder.created",
        actorId: id,
        actorType: "agent",
        before: null,
        after: {},
        createdAt: now,
        entityId: secondId,
        entityType: "reminder",
        requestId: "batch-request",
      },
    ]);
    const view = setup();
    const browser = userEvent.setup();
    await screen.findByRole("heading", { name: "up next" });
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Tasks",
      }),
    );
    await browser.click(await screen.findByRole("button", { name: "Create in Tasks" }));
    await browser.click(screen.getByRole("button", { name: "Task Something to do" }));
    await browser.click(await screen.findByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Capture a task" })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Calendar",
      }),
    );
    await browser.type(
      await screen.findByRole("combobox", { name: "Search Calendar" }),
      "new event",
    );
    await browser.click(await screen.findByRole("option", { name: /New event/ }));
    expect(
      await screen.findByRole("heading", { name: "Shape a block of time" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Settings",
      }),
    );
    const settingsSidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    await browser.click(within(settingsSidebar).getByRole("link", { name: "Activity Log" }));
    await browser.click(await screen.findByRole("button", { name: /^Reminder · created ·/ }));
    expect(await screen.findByText(/Agent · 2 changes/)).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Reminder · created");
    view.unmount();
  }, 10_000);

  it("reads, filters, and synchronizes the unified mailbox", async () => {
    mocks.listMailMessages.mockImplementation(async (threadId: string) =>
      threadId === secondMailThread.id
        ? []
        : [
            {
              attachments: [
                {
                  contentType: "application/pdf",
                  filename: "brief.pdf",
                  id: "attachment",
                  size: 42,
                },
              ],
              bodyText: "Hello there. This is the full message.",
              cc: [],
              from: mailThread.from,
              id: "message-1",
              receivedAt: now,
              threadId: mailThread.id,
              to: mailThread.to,
            },
          ],
    );
    const view = setup("/mail");
    const browser = userEvent.setup();
    const filledStarMarkup = iconMarkup(StarIcon, "Filled");
    const topNavigation = await screen.findByRole("navigation", { name: "Top navigation" });
    expect(within(topNavigation).queryByRole("heading")).not.toBeInTheDocument();
    expect(
      within(topNavigation).queryByRole("button", { name: /compose|send/i }),
    ).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Compose a message" })).toBeInTheDocument();
    const conversationList = await screen.findByRole("region", { name: "Conversations" });
    expect(within(topNavigation).getByLabelText("Search Mail")).toBeInTheDocument();
    expect(within(conversationList).queryByLabelText("Search Mail")).not.toBeInTheDocument();
    const mailSidebar = screen.getByRole("complementary", { name: "Mail Sidebar" });
    expect(mailSidebar).toHaveAttribute("data-state", "expanded");
    expect(within(topNavigation).queryByRole("button", { name: "Toggle Sidebar" })).toBeNull();
    const navigationResize = screen.getByRole("separator", { name: "Collapse or show sidebar" });
    navigationResize.focus();
    await browser.keyboard("{Home}");
    expect(mailSidebar).toHaveAttribute("data-state", "collapsed");
    expect(navigationResize).toHaveAttribute("aria-valuenow", "48");
    await browser.keyboard("{ArrowRight}");
    expect(mailSidebar).toHaveAttribute("data-state", "expanded");
    expect(within(mailSidebar).getByRole("link", { name: /^Inbox/ })).toBeInTheDocument();
    expect(within(mailSidebar).getByRole("link", { name: "Unread" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accounts" })).not.toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "Resize conversation list" })).toBeInTheDocument();
    expect(screen.queryByText("Unified mail · synced every five minutes")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Mail controls" })).not.toBeInTheDocument();
    expect(
      within(topNavigation).getByRole("button", { name: "Message list layout" }),
    ).toBeInTheDocument();
    const firstThread = await screen.findByRole("button", { name: /Project update/ });
    expect(firstThread.querySelector('[data-slot="avatar"]')).not.toBeNull();
    await browser.click(await screen.findByRole("button", { name: /Project update/ }));
    const mailControls = screen.getByRole("navigation", { name: "Mail controls" });
    expect(within(mailControls).getByText("2 conversations")).toBeInTheDocument();
    const conversationActions = mailControls.querySelector(
      ".mail-secondary-nav__conversation-actions",
    );
    expect(conversationActions).toHaveAttribute("data-visible", "true");
    const reader = screen.getByRole("region", { name: "Message reader" });
    expect(mailControls).toHaveAttribute("data-slot", "workspace-secondary-app-bar");
    expect(within(mailControls).getByRole("button", { name: "Reply" })).toBeInTheDocument();
    expect(within(reader).queryByRole("navigation", { name: "Conversation actions" })).toBeNull();
    expect(
      within(mailControls).getByRole("button", { name: "Back to conversations" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Hello Example User. This is the full message."),
    ).toBeInTheDocument();
    expect(await screen.findByRole("list", { name: "Attachments" })).toHaveTextContent("brief.pdf");
    const messageToggles = within(reader).getAllByRole("button", {
      name: /Collapse message from/,
    });
    const firstMessageToggle = messageToggles.at(0);
    expect(firstMessageToggle).toBeDefined();
    if (!firstMessageToggle) throw new Error("Expected an expanded Mail message");
    expect(firstMessageToggle).toHaveAttribute("aria-expanded", "true");
    await browser.click(firstMessageToggle);
    expect(firstMessageToggle).toHaveAttribute("aria-expanded", "false");
    expect(
      screen.queryByText("Hello Example User. This is the full message."),
    ).not.toBeInTheDocument();
    await browser.click(firstMessageToggle);
    expect(await screen.findByText("Hello Example User. This is the full message.")).toBeVisible();
    expect(within(reader).queryByText("From")).not.toBeInTheDocument();
    expect(within(reader).queryByText("Date")).not.toBeInTheDocument();
    const senderContacts = within(reader).getAllByLabelText(/Contact details for/);
    const firstSenderContact = senderContacts.at(0);
    expect(firstSenderContact).toBeDefined();
    if (!firstSenderContact) throw new Error("Expected a sender contact trigger");
    await browser.hover(firstSenderContact);
    expect(await screen.findByText(mailThread.from.address)).toBeVisible();
    expect(within(firstThread).getByLabelText("Starred").innerHTML).toBe(filledStarMarkup);
    expect(screen.getByText("2 messages")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Mark conversation read" }));
    await waitFor(() =>
      expect(mocks.updateMailThread).toHaveBeenCalledWith(mailThread.id, { unread: false }),
    );
    const unstarButton = screen.getByRole("button", { name: "Unstar conversation" });
    expect(unstarButton.querySelector("svg")?.innerHTML).toBe(filledStarMarkup);
    await browser.click(unstarButton);
    await waitFor(() =>
      expect(mocks.updateMailThread).toHaveBeenCalledWith(mailThread.id, { starred: false }),
    );
    await browser.click(screen.getByRole("button", { name: "Archive conversation" }));
    await waitFor(() =>
      expect(mocks.updateMailThread).toHaveBeenCalledWith(mailThread.id, { mailboxIds: [] }),
    );
    await browser.click(screen.getByRole("button", { name: "Snooze conversation until tomorrow" }));
    await waitFor(() =>
      expect(mocks.snoozeMailThread).toHaveBeenCalledWith(mailThread.id, expect.any(String)),
    );
    expect(screen.getByRole("button", { name: "Reply" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Forward" })).toBeInTheDocument();

    await browser.click(screen.getByRole("button", { name: /No body/ }));
    expect(
      await screen.findByText("This message has no plain-text body.", {}, { timeout: 5_000 }),
    ).toBeInTheDocument();
    const mailSearch = screen.getByLabelText("Search Mail");
    await browser.click(mailSearch);
    await screen.findByRole("listbox", { name: "Search Mail results" });
    fireEvent.change(screen.getByRole("combobox", { name: "Search Mail" }), {
      target: { value: "Project" },
    });
    expect(screen.getByRole("combobox", { name: "Search Mail" })).toHaveValue("Project");
    await waitFor(() =>
      expect(mocks.searchWorkspace).toHaveBeenCalledWith(
        "mail",
        expect.objectContaining({ q: "Project" }),
        expect.any(AbortSignal),
      ),
    );
    await browser.keyboard("{Escape}");
    await browser.click(
      within(screen.getByRole("navigation", { name: "Mailboxes" })).getByRole("link", {
        name: "Unread",
      }),
    );
    await waitFor(() =>
      expect(mocks.listMailThreads).toHaveBeenCalledWith(expect.objectContaining({ unread: true })),
    );
    await browser.click(
      within(topNavigation).getByRole("button", { name: "1 of 1 mail accounts" }),
    );
    expect(await screen.findByRole("switch", { name: "Hide Google" })).toBeDisabled();
    const syncControl = screen.getByRole("button", { name: "Sync all mail accounts" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    await browser.hover(syncControl);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/Last synced|Not synced yet/);
    await browser.unhover(syncControl);
    await browser.click(screen.getByRole("button", { name: "Sync all mail accounts" }));
    await waitFor(() => expect(mocks.syncConnector).toHaveBeenCalledWith(secondId));
    view.unmount();
  }, 10_000);

  it("keeps uncertain delivery visible and human-reconciled in Drafts", async () => {
    const draft = {
      accountId: secondId,
      body: "Private draft body",
      cc: [],
      createdAt: now,
      id,
      reconciliationState: "sent_mail_review_required" as const,
      sendClaimedAt: now,
      sendStatus: "reconcile" as const,
      sentAt: null,
      subject: "Quarterly reply",
      threadId: null,
      to: [{ address: "to@example.com", name: null }],
      updatedAt: now,
    };
    mocks.listMailDrafts.mockResolvedValue([draft]);
    mocks.reconcileMailDraft.mockResolvedValue({ ...draft, sendStatus: "sent", sentAt: now });
    setup("/mail?view=drafts");
    const browser = userEvent.setup();

    expect(await screen.findByText("Quarterly reply")).toBeInTheDocument();
    expect(screen.getByText("Needs review")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Mark sent" }));
    await waitFor(() =>
      expect(mocks.reconcileMailDraft).toHaveBeenCalledWith(id, { outcome: "sent" }),
    );
  });

  it("moves a conversation to the account trash", async () => {
    const trash = {
      ...mailbox,
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      name: "Trash",
      role: "trash" as const,
    };
    mocks.listMailboxes.mockResolvedValue([mailbox, trash]);
    setup("/mail");
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("button", { name: /Project update/ }));
    screen.getByRole("button", { name: "More conversation actions" }).focus();
    await browser.keyboard("{Enter}");
    await browser.click(await screen.findByRole("menuitem", { name: "Delete conversation" }));
    await waitFor(() =>
      expect(mocks.updateMailThread).toHaveBeenCalledWith(mailThread.id, {
        mailboxIds: [trash.id],
      }),
    );
  });

  it("filters the unified inbox from the standard account filter", async () => {
    const iCloudAccountId = "88888888-8888-4888-8888-888888888880";
    const unnamedAccountId = "88888888-8888-4888-8888-888888888890";
    mocks.listConnectors.mockResolvedValue([
      ...(await mocks.listConnectors()),
      {
        calendarEnabled: false,
        email: "icloud@example.com",
        health: {
          message: "iCloud authorization is no longer valid. Reconnect to resume syncing.",
          nextSyncAt: null,
          recovery: "reconnect",
          state: "reconnect",
        },
        id: iCloudAccountId,
        label: "",
        lastSyncedAt: null,
        mailEnabled: true,
        provider: "icloud",
        syncError: null,
        syncStatus: "idle",
      },
      {
        calendarEnabled: false,
        email: null,
        id: unnamedAccountId,
        label: "",
        lastSyncedAt: null,
        mailEnabled: true,
        provider: "icloud",
        syncError: null,
        syncStatus: "idle",
      },
    ]);
    mocks.listMailboxes.mockResolvedValue([
      mailbox,
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888881",
        name: "CATEGORY_PERSONAL",
        role: "archive",
        unreadCount: 2,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888882",
        name: "CATEGORY_PROMOTIONS",
        role: "custom",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888883",
        name: "project_alpha",
        role: "custom",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888884",
        name: "team_alpha",
        role: "custom",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888885",
        name: "Outbound",
        role: "sent",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888886",
        name: "Working copies",
        role: "drafts",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888887",
        name: "Stored",
        role: "archive",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888888",
        name: "Junk",
        role: "spam",
        unreadCount: 0,
      },
      {
        ...mailbox,
        id: "88888888-8888-4888-8888-888888888889",
        name: "Deleted",
        role: "trash",
        unreadCount: 0,
      },
      {
        ...mailbox,
        accountId: iCloudAccountId,
        id: "99999999-9999-4999-8999-999999999991",
        name: "Reference",
        provider: "icloud",
        role: "custom",
        unreadCount: 0,
      },
    ]);
    mocks.listMailThreads.mockResolvedValue([
      mailThread,
      secondMailThread,
      {
        ...mailThread,
        accountId: iCloudAccountId,
        from: { address: "apple@example.com", name: "Apple sender" },
        id: "99999999-9999-4999-8999-999999999992",
        provider: "icloud",
        subject: "iCloud note",
        to: [],
      },
    ]);
    const view = setup("/mail");
    const browser = userEvent.setup();

    expect(screen.queryByRole("button", { name: "Accounts" })).not.toBeInTheDocument();
    await browser.click(await screen.findByRole("button", { name: "Snooze for 15 minutes" }));
    const densityTrigger = await screen.findByRole("button", { name: "Message list layout" });
    densityTrigger.focus();
    await browser.keyboard("{Enter}");
    await browser.click(await screen.findByRole("menuitemradio", { name: "Compact" }));
    await waitFor(() =>
      expect(mocks.updateWorkspaceSettings).toHaveBeenCalledWith(
        "mail",
        expect.objectContaining({ preferences: { mailListDensity: "compact" } }),
      ),
    );
    expect(screen.getByRole("button", { name: /Project update/ })).toHaveAttribute(
      "data-density",
      "compact",
    );

    const accountControl = await screen.findByRole("button", {
      name: "3 of 3 mail accounts, attention required",
    });
    expect(accountControl.querySelectorAll('[data-slot="avatar"]')).toHaveLength(0);
    expect(accountControl).not.toHaveTextContent("Needs attention");
    expect(accountControl.querySelector(".account-selection-trigger__warning")).toBeNull();
    await browser.click(accountControl);
    expect(await screen.findByText("Mail accounts")).toBeInTheDocument();
    expect(screen.getByLabelText("iCloud account needs attention")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Reconnect 1 account" })).toHaveAttribute(
      "href",
      "/settings?page=connections",
    );
    await browser.click(screen.getByRole("switch", { name: "Hide icloud@example.com" }));
    expect(view.location.value).toContain(`account=${secondId}`);
    expect(view.location.value).toContain(`account=${unnamedAccountId}`);
    expect(view.location.value).not.toContain(iCloudAccountId);
    await waitFor(() =>
      expect(mocks.listMailThreads).toHaveBeenCalledWith(
        expect.objectContaining({ accountIds: [secondId, unnamedAccountId] }),
      ),
    );
    const unifiedInbox = screen.getByRole("navigation", { name: "Mailboxes" });
    await browser.click(within(unifiedInbox).getByRole("link", { name: "Unread" }));
    expect(view.location.value).toContain("unread=1");
    expect(view.location.value).toContain(`account=${secondId}`);
  });

  it("loads a mail conversation addressed directly by URL", async () => {
    const deepLinkedId = "99999999-9999-4999-8999-999999999999";
    mocks.getMailThread.mockResolvedValue({ ...mailThread, id: deepLinkedId });
    mocks.listMailMessages.mockResolvedValue([
      {
        attachments: [],
        bodyText: mailThread.bodyText,
        cc: [],
        from: mailThread.from,
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        receivedAt: now,
        threadId: deepLinkedId,
        to: mailThread.to,
      },
    ]);
    setup(`/mail?thread=${deepLinkedId}`);
    expect(
      await screen.findByText("Hello Example User. This is the full message."),
    ).toBeInTheDocument();
    expect(mocks.getMailThread).toHaveBeenCalledWith(deepLinkedId);
  });

  it("deduplicates the thread summary while retaining distinct provider messages", async () => {
    mocks.listMailMessages.mockResolvedValue([
      {
        attachments: [],
        bodyText: mailThread.bodyText,
        cc: [],
        from: mailThread.from,
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        receivedAt: now,
        threadId: mailThread.id,
        to: mailThread.to,
      },
      {
        attachments: [],
        bodyText: "A distinct provider message.",
        cc: [],
        from: mailThread.from,
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        receivedAt: now,
        threadId: mailThread.id,
        to: mailThread.to,
      },
    ]);
    setup(`/mail?thread=${mailThread.id}`);

    expect(await screen.findByText("A distinct provider message.")).toBeInTheDocument();
    expect(screen.getByText(mailThread.bodyText)).toBeInTheDocument();
  });

  it("sets up iCloud services and upgrades Google Mail permissions", async () => {
    mocks.listConnectors.mockResolvedValue([
      ...(await mocks.listConnectors()),
      {
        calendarEnabled: true,
        email: "person@icloud.com",
        id: "88888888-8888-4888-8888-888888888888",
        label: "person@icloud.com",
        lastSyncedAt: null,
        mailEnabled: true,
        provider: "icloud",
        syncError: null,
        syncStatus: "idle",
      },
    ]);
    setup("/settings");
    const browser = userEvent.setup();
    await browser.click(await findSettingsLink("Connections"));
    await browser.click(
      await screen.findByRole("button", { name: "Enable Mail for Broken Google" }),
    );
    await waitFor(() =>
      expect(mocks.getGoogleAuthorizationUrl).toHaveBeenCalledWith({ accountId: thirdId }),
    );

    await browser.click(screen.getByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "iCloud" }));
    expect(
      await screen.findByText(/app-specific password—not your Apple Account password/),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText("Apple Account email")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "iCloud" }));
    await browser.type(screen.getByLabelText("Apple Account email"), "test@icloud.com");
    await browser.type(screen.getByLabelText("App-specific password"), "xxxx-xxxx");
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.click(screen.getByRole("switch", { name: /Calendar/ }));
    await browser.click(screen.getByRole("button", { name: "Add iCloud" }));
    await waitFor(() =>
      expect(mocks.connectICloud).toHaveBeenCalledWith({
        appSpecificPassword: "xxxx-xxxx",
        calendar: false,
        email: "test@icloud.com",
        mail: true,
      }),
    );
    expect(screen.getAllByText("person@icloud.com").length).toBeGreaterThan(0);
  });

  it("renders mailbox loading, empty, and error alternatives", async () => {
    mocks.listConnectors.mockImplementationOnce(() => new Promise(() => undefined));
    const pendingAccountView = setup("/mail");
    expect(await screen.findByRole("button", { name: "Loading mail accounts" })).toBeDisabled();
    pendingAccountView.unmount();

    mocks.listConnectors.mockResolvedValueOnce([]);
    const emptyAccountView = setup("/mail");
    expect(await screen.findByRole("link", { name: "Connect a mailbox" })).toHaveAttribute(
      "href",
      "/settings?page=connections",
    );
    emptyAccountView.unmount();

    mocks.listConnectors.mockRejectedValueOnce(new Error("accounts unavailable"));
    const accountErrorView = setup("/mail");
    expect(await readRecovery()).toBeInTheDocument();
    accountErrorView.unmount();

    mocks.listMailboxes.mockRejectedValueOnce(new Error("mailboxes unavailable"));
    const mailboxErrorView = setup("/mail");
    expect(await readRecovery()).toBeInTheDocument();
    expect(screen.queryByText("Couldn’t load mailboxes.")).not.toBeInTheDocument();
    mailboxErrorView.unmount();

    mocks.listMailThreads.mockRejectedValueOnce(new Error("mail unavailable"));
    const threadErrorView = setup("/mail");
    expect(await readRecovery()).toBeInTheDocument();
    threadErrorView.unmount();

    mocks.listMailThreads.mockResolvedValueOnce([]);
    const noThreadsView = setup("/mail");
    expect(await screen.findByText("Nothing here")).toBeInTheDocument();
    expect(screen.getByText("Select a conversation")).toBeInTheDocument();
    noThreadsView.unmount();

    mocks.getMailSetupContext.mockRejectedValueOnce(new Error("mail setup unavailable"));
    const setupErrorView = setup("/mail");
    const browser = userEvent.setup();
    await recoverRead();
    await browser.click(await screen.findByRole("button", { name: "Compose a message" }));
    expect(await screen.findByLabelText("From")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save draft" })).toBeEnabled();
    setupErrorView.unmount();
  });

  it.each([
    "mail",
    "calendar",
  ])("gates account read recovery in the %s workspace until retry succeeds", async (workspace) => {
    mocks.listConnectors.mockRejectedValue(new Error("accounts unavailable"));
    setup(`/${workspace}`);
    const browser = userEvent.setup();
    const recovery = await screen.findByRole("dialog", { name: "Let’s reconnect" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Reconnect 0 accounts" })).not.toBeInTheDocument();
    const reads = mocks.listConnectors.mock.calls.length;
    mocks.listConnectors.mockResolvedValue([]);
    await browser.click(within(recovery).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(mocks.listConnectors.mock.calls.length).toBeGreaterThan(reads));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps background mail account failures from reopening sync details", async () => {
    mocks.listConnectors.mockRejectedValue(new Error("accounts unavailable"));
    const { queryClient } = setup("/mail");
    await readRecovery();
    mocks.listConnectors.mockResolvedValue([]);
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ["connectors"] });
    });
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Mail sync details" })).not.toBeInTheDocument(),
    );
    mocks.listConnectors.mockRejectedValue(new Error("accounts unavailable again"));
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ["connectors"] });
    });
    expect(await readRecovery()).toBeInTheDocument();
    const details = screen.getByRole("button", { name: "Mail sync details", hidden: true });
    expect(details).toHaveAttribute("aria-expanded", "false");
  });

  it.each([
    true,
    false,
  ])("announces Settings sync continuation honestly (pending=%s)", async (pending) => {
    const successes = vi.spyOn(toast, "success");
    mocks.syncConnector.mockResolvedValue({
      changed: 25,
      pending,
      nextSyncAt: pending ? now : null,
    });
    const view = setup("/settings?page=connections");
    const user = userEvent.setup();
    let syncButton: HTMLElement;
    try {
      syncButton = await screen.findByRole("button", { name: "Sync Google" });
    } catch (lookupError) {
      // Inspect only after the unchanged default lookup fails; never replace its error.
      try {
        const cap = (count: number) => Math.min(count, 20);
        const route = new URL(view.location.value, "https://fixture.invalid");
        const calls = [
          ["getMe", mocks.getMe.mock],
          ["listConnectors", mocks.listConnectors.mock],
          ["syncConnector", mocks.syncConnector.mock],
        ] as const;
        const connectorData = view.queryClient.getQueryData(["connectors"]);
        const queries = [["me"], ["connectors"]].map((queryKey) => {
          const state = view.queryClient.getQueryState(queryKey);
          return {
            query: queryKey[0],
            status: state?.status ?? "missing",
            fetchStatus: state?.fetchStatus ?? "missing",
            hasData: state?.data !== undefined,
            hasError: state?.error != null,
            errorClass:
              state?.error == null
                ? "none"
                : state.error instanceof TypeError
                  ? "type_error"
                  : state.error instanceof Error
                    ? "error"
                    : "non_error",
          };
        });
        const diagnostic = {
          pending,
          route: {
            isSettings: route.pathname === "/settings",
            isConnections: route.searchParams.get("page") === "connections",
          },
          queries,
          calls: calls.map(([name, mock]) => ({
            name,
            count: cap(mock.calls.length),
            truncated: mock.calls.length > 20,
            results: mock.results.slice(-4).map((result) => result.type),
            settledResults: mock.settledResults.slice(-4).map((result) => result.type),
          })),
          fixture: {
            connectorArray: Array.isArray(connectorData),
            connectorCount: Array.isArray(connectorData) ? cap(connectorData.length) : 0,
            truncated: Array.isArray(connectorData) && connectorData.length > 20,
            expectedGoogle:
              Array.isArray(connectorData) &&
              connectorData
                .slice(0, 20)
                .some(
                  (account) =>
                    typeof account === "object" &&
                    account !== null &&
                    "id" in account &&
                    account.id === secondId &&
                    "provider" in account &&
                    account.provider === "google" &&
                    "label" in account &&
                    account.label === "Google",
                ),
          },
          render: {
            containerConnected: view.container.isConnected,
            main: cap(screen.queryAllByRole("main").length),
            mainIncludingHidden: cap(screen.queryAllByRole("main", { hidden: true }).length),
            connectionsHeading: cap(
              screen.queryAllByRole("heading", { name: "Connections" }).length,
            ),
            connectionsHeadingIncludingHidden: cap(
              screen.queryAllByRole("heading", {
                name: "Connections",
                hidden: true,
              }).length,
            ),
            loadingLabel: cap(screen.queryAllByText("Loading connections", { exact: true }).length),
            recoveryTitle: cap(
              screen.queryAllByText("Couldn’t load connections.", { exact: true }).length,
            ),
            recoveryDialog: cap(
              screen.queryAllByRole("dialog", { name: "Let’s reconnect" }).length,
            ),
            recoveryDialogIncludingHidden: cap(
              screen.queryAllByRole("dialog", { name: "Let’s reconnect", hidden: true }).length,
            ),
            exactButton: cap(screen.queryAllByRole("button", { name: "Sync Google" }).length),
            exactButtonIncludingHidden: cap(
              screen.queryAllByRole("button", { name: "Sync Google", hidden: true }).length,
            ),
          },
        };
        const serialized = JSON.stringify(diagnostic);
        console.error(
          "SETTINGS_SYNC_LOOKUP_DIAGNOSTIC",
          serialized.length <= 4096 ? serialized : "bounded_snapshot_unavailable",
        );
      } catch {
        // Diagnostic collection must not hide or replace the original lookup failure.
      }
      throw lookupError;
    }
    await user.click(syncButton);
    const message = pending
      ? "Updates saved. Mail synchronization will continue automatically."
      : "Connection synced.";
    await waitFor(() => expect(successes).toHaveBeenCalledWith(message));
    expect(screen.getByRole("main")).not.toHaveTextContent(message);
    if (pending) expect(successes).not.toHaveBeenCalledWith("Connection synced.");
  });

  it.each([
    true,
    false,
  ])("announces the settled Mail batch honestly (pending=%s)", async (pending) => {
    const successes = vi.spyOn(toast, "success");
    let finish: (result: ConnectorSyncResult) => void = () => {};
    mocks.syncConnector.mockImplementation(
      () =>
        new Promise<ConnectorSyncResult>((resolve) => {
          finish = resolve;
        }),
    );
    setup("/mail");
    await userEvent
      .setup()
      .click(await screen.findByRole("button", { name: "Sync all mail accounts" }));
    await waitFor(() => expect(mocks.syncConnector).toHaveBeenCalled());
    expect(successes).not.toHaveBeenCalled();
    await act(async () => finish({ changed: 25, pending, nextSyncAt: pending ? now : null }));
    const message = pending
      ? "Updates saved. Mail synchronization will continue automatically."
      : "Mail accounts synced.";
    await waitFor(() => expect(successes).toHaveBeenCalledWith(message));
    expect(screen.getByRole("main")).not.toHaveTextContent(message);
    if (pending) expect(successes).not.toHaveBeenCalledWith("Mail accounts synced.");
  });

  it("refreshes partial mail sync results and retries only the failed account", async () => {
    const errors = vi.spyOn(toast, "error");
    const successes = vi.spyOn(toast, "success");
    mocks.listConnectors.mockResolvedValue(
      [secondId, thirdId].map((accountId) => ({
        id: accountId,
        calendarEnabled: false,
        mailEnabled: true,
        provider: "google",
        label: accountId === secondId ? "Personal mail" : "Work mail",
        email: accountId === secondId ? "personal@example.com" : "work@example.com",
        syncStatus: "idle",
        syncError: null,
        lastSyncedAt: null,
      })),
    );
    let rejectFailedAccount: (error: Error) => void = () => undefined;
    mocks.syncConnector.mockImplementation((accountId: string) =>
      accountId === thirdId
        ? new Promise((_resolve, reject) => {
            rejectFailedAccount = reject;
          })
        : Promise.resolve({ changed: 25, pending: true, nextSyncAt: now }),
    );
    setup("/mail");
    const browser = userEvent.setup();
    await waitFor(() => expect(mocks.listMailThreads).toHaveBeenCalled());
    const accountLoads = mocks.listConnectors.mock.calls.length;
    const mailboxLoads = mocks.listMailboxes.mock.calls.length;
    const threadLoads = mocks.listMailThreads.mock.calls.length;
    await browser.click(await screen.findByRole("button", { name: "Sync all mail accounts" }));
    await waitFor(() => expect(mocks.syncConnector).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("button", { name: "Sync all mail accounts" })).toBeDisabled();
    await act(async () => {
      rejectFailedAccount(new Error("private sync failure"));
    });
    await waitFor(() =>
      expect(errors).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          description:
            "0 of 2 mail accounts synced. 1 will continue automatically. 1 account needs another attempt.",
        }),
      ),
    );
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).queryByText(
        /will continue automatically/,
      ),
    ).not.toBeInTheDocument();
    await waitFor(() => {
      expect(mocks.listConnectors.mock.calls.length).toBeGreaterThan(accountLoads);
      expect(mocks.listMailboxes.mock.calls.length).toBeGreaterThan(mailboxLoads);
      expect(mocks.listMailThreads.mock.calls.length).toBeGreaterThan(threadLoads);
      expect(screen.getByRole("button", { name: "Retry failed mail accounts" })).toBeEnabled();
    });
    expect(screen.queryByText("private sync failure")).not.toBeInTheDocument();
    mocks.syncConnector.mockResolvedValue({ changed: 1, pending: false, nextSyncAt: null });
    await browser.click(screen.getByRole("button", { name: "Retry failed mail accounts" }));
    await waitFor(() => expect(mocks.syncConnector).toHaveBeenCalledTimes(3));
    expect(mocks.syncConnector.mock.calls.map(([accountId]) => accountId)).toEqual([
      secondId,
      thirdId,
      thirdId,
    ]);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Sync all mail accounts" })).toBeEnabled();
      expect(successes).toHaveBeenCalledWith(
        "Updates saved. Mail synchronization will continue automatically.",
      );
      expect(successes).not.toHaveBeenCalledWith("Mail accounts synced.");
    });
  });

  it("renders iCloud mail and calendar states while connector work is pending or fails", async () => {
    const icloudAccount = {
      calendarEnabled: false,
      email: "person@icloud.com",
      id: secondId,
      label: "person@icloud.com",
      lastSyncedAt: null,
      mailEnabled: true,
      provider: "icloud" as const,
      syncError: null,
      syncStatus: "idle" as const,
    };
    mocks.listConnectors.mockResolvedValue([icloudAccount]);
    mocks.listMailboxes.mockResolvedValue([
      { ...mailbox, accountId: secondId, provider: "icloud", unreadCount: 0 },
    ]);
    mocks.listMailThreads.mockResolvedValue([
      { ...mailThread, accountId: secondId, provider: "icloud" },
    ]);
    let rejectSync: (error: Error) => void = () => undefined;
    mocks.syncConnector.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectSync = reject;
      }),
    );
    const mailView = setup("/mail");
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("button", { name: "1 of 1 mail accounts" }));
    expect(await screen.findByRole("switch", { name: "Hide person@icloud.com" })).toBeDisabled();
    const syncButton = screen.getByRole("button", { name: "Sync all mail accounts" });
    await browser.click(syncButton);
    expect(syncButton).toBeDisabled();
    expect(syncButton.querySelector(".spin")).toBeInTheDocument();
    rejectSync(new Error("iCloud sync unavailable"));
    await waitFor(() => expect(syncButton).not.toBeDisabled());
    expect(
      within(screen.getByRole("navigation", { name: "Top navigation" })).queryByRole("alert"),
    ).toBeNull();
    mailView.unmount();

    mocks.listConnectors.mockResolvedValue([icloudAccount]);
    mocks.listCalendars.mockResolvedValue([
      {
        ...calendar,
        accountId: secondId,
        name: "Family",
        provider: "icloud",
      },
    ]);
    let resolveConnect: (value: { accountId: string; email: string }) => void = () => undefined;
    mocks.connectICloud.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveConnect = resolve;
      }),
    );
    const settingsView = setup("/settings");
    await browser.click(await findSettingsLink("Calendar"));
    expect(await screen.findByRole("switch", { name: "Hide Family" })).toBeInTheDocument();
    await browser.click(await findSettingsLink("Connections"));
    await browser.click(screen.getByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "iCloud" }));
    await browser.type(screen.getByLabelText("Apple Account email"), "new@icloud.com");
    await browser.type(screen.getByLabelText("App-specific password"), "xxxx-xxxx");
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.click(screen.getByRole("button", { name: "Add iCloud" }));
    expect(await screen.findByText("Connecting iCloud")).toBeInTheDocument();
    resolveConnect({ accountId: secondId, email: "new@icloud.com" });
    await waitFor(() => expect(mocks.connectICloud).toHaveBeenCalled());
    settingsView.unmount();
  });

  it("shows pending mutations, desktop pinning, redirects, and page-level alternatives", async () => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    let rejectLogin: (error: Error) => void = () => undefined;
    mocks.login.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectLogin = reject;
      }),
    );
    const authView = setup();
    const browser = userEvent.setup();
    await browser.type(await screen.findByLabelText("Email"), "test@example.com");
    await browser.type(screen.getByLabelText("Password"), "LocalTestOnly123!");
    await browser.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByText("Signing in")).toBeInTheDocument();
    rejectLogin(new Error("Later failure"));
    expect(
      await screen.findByText(/Couldn’t confirm whether we could sign in/),
    ).toBeInTheDocument();
    authView.unmount();

    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    const desktopView = setup("/unknown");
    const readiness = () => ({
      route: desktopView.location.value,
      queries: [["me"], ["daily-brief", user.planningTimezone]].map((queryKey) => {
        const state = desktopView.queryClient.getQueryState(queryKey);
        return {
          queryKey,
          status: state?.status ?? "missing",
          fetchStatus: state?.fetchStatus ?? "missing",
          hasData: state?.data !== undefined,
          error: state?.error?.message ?? null,
        };
      }),
    });
    try {
      // Redirect, query readiness, and rendering share one bounded desktop setup deadline.
      await waitFor(
        () => {
          const current = readiness();
          expect(current.route).toBe("/today");
          for (const query of current.queries) {
            expect(query).toMatchObject({ status: "success", fetchStatus: "idle", hasData: true });
          }
          expect(screen.getByRole("heading", { name: "up next" })).toBeInTheDocument();
        },
        {
          timeout: 5_000,
          onTimeout: (error) =>
            new Error(`${error.message}\nDesktop setup readiness: ${JSON.stringify(readiness())}`),
        },
      );
      for (const event of [
        "desktop-action",
        "desktop-session-invalidated",
        "desktop-material-changed",
        "desktop-settings-changed",
      ]) {
        expect(mocks.listen).toHaveBeenCalledWith(event, expect.any(Function));
      }
      await browser.click(screen.getByRole("button", { name: "Keep window on top" }));
      await waitFor(() => expect(mocks.setAlwaysOnTop).toHaveBeenCalledWith(true));
      expect(screen.getByRole("button", { name: "Keep window on top" })).toHaveAttribute(
        "data-variant",
        "secondary",
      );
      await browser.click(screen.getByRole("button", { name: "Keep window on top" }));
      await waitFor(() => expect(mocks.setAlwaysOnTop).toHaveBeenCalledWith(false));
      expect(screen.getByRole("button", { name: "Keep window on top" })).toHaveAttribute(
        "data-variant",
        "ghost",
      );
    } finally {
      desktopView.unmount();
      Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
    }

    mocks.listEvents.mockRejectedValueOnce(new Error("week unavailable"));
    const calendarView = setup("/calendar");
    expect(await readRecovery()).toBeInTheDocument();
    calendarView.unmount();

    const reminderPageQueryKey = [
      "tasks",
      "workspace",
      { sort: "default", group: "none", view: "all", kind: "reminder" },
    ] as const;
    const reminderErrorCallsStart = mocks.listReminders.mock.calls.length;
    const reminderErrorSettlementsStart = mocks.listReminders.mock.settledResults.length;
    const intendedReminderFailure = new Error("reminders unavailable");
    const isExactReminderPageRequest = (input: unknown) =>
      !!input &&
      typeof input === "object" &&
      Object.keys(input).sort().join(",") === "group,kind,limit,sort,view" &&
      "group" in input &&
      input.group === "none" &&
      "kind" in input &&
      input.kind === "reminder" &&
      "limit" in input &&
      input.limit === 50 &&
      "sort" in input &&
      input.sort === "default" &&
      "view" in input &&
      input.view === "all";
    const isEmptyReminderResponse = (value: unknown) =>
      !!value &&
      typeof value === "object" &&
      Object.keys(value).sort().join(",") === "items,nextCursor" &&
      "items" in value &&
      Array.isArray(value.items) &&
      value.items.length === 0 &&
      "nextCursor" in value &&
      value.nextCursor === null;
    const hasEmptyWorkspacePage = (value: unknown) => {
      if (
        !value ||
        typeof value !== "object" ||
        !("pages" in value) ||
        !Array.isArray(value.pages) ||
        value.pages.length !== 1
      )
        return false;
      const page: unknown = value.pages[0];
      return (
        !!page &&
        typeof page === "object" &&
        "items" in page &&
        Array.isArray(page.items) &&
        page.items.length === 0 &&
        "nextCursor" in page &&
        page.nextCursor === null &&
        "total" in page &&
        page.total === 0
      );
    };
    const reminderStageCallStart = mocks.listReminders.mock.calls.length;
    const reminderStageState = (view: ReturnType<typeof setup>) => {
      const emptyPage = (data: unknown) =>
        !!data &&
        typeof data === "object" &&
        "items" in data &&
        Array.isArray(data.items) &&
        data.items.length === 0;
      const stateFor = (key: readonly unknown[]) => {
        const state = view.queryClient.getQueryState(key);
        return {
          status: state?.status ?? "missing",
          fetchStatus: state?.fetchStatus ?? "missing",
          hasData: state?.data !== undefined,
          errorKind: !state?.error
            ? "none"
            : state.error instanceof ApiClientError
              ? "api_error"
              : state.error instanceof Error
                ? "error"
                : "other",
        };
      };
      const route = new URL(view.location.value, "https://fixture.invalid");
      return {
        route: {
          legacyReminders: route.pathname === "/reminders",
          canonicalReminders:
            route.pathname === "/tasks" &&
            route.searchParams.get("view") === "all" &&
            route.searchParams.get("kind") === "reminder",
        },
        gates: {
          me: stateFor(["me"]),
          connectors: stateFor(["connectors"]),
          lists: stateFor(["task-lists"]),
          projects: stateFor(["task-projects"]),
        },
        reminderPages: view.queryClient
          .getQueryCache()
          .findAll({ queryKey: ["tasks", "workspace"] })
          .filter((query) => {
            const input = query.queryKey[2];
            return (
              !!input && typeof input === "object" && "kind" in input && input.kind === "reminder"
            );
          })
          .slice(0, 3)
          .map((query) => {
            const data = query.state.data;
            return {
              ...stateFor(query.queryKey),
              emptyPages:
                !!data &&
                typeof data === "object" &&
                "pages" in data &&
                Array.isArray(data.pages) &&
                data.pages.length > 0 &&
                data.pages.length <= 3 &&
                data.pages.every(emptyPage),
            };
          }),
        mocks: {
          remindersCallsSinceSubstage: Math.max(
            0,
            mocks.listReminders.mock.calls.length - reminderStageCallStart,
          ),
          remindersSettlements: mocks.listReminders.mock.settledResults.slice(-3).map((entry) => ({
            type: entry.type,
            emptyPage: entry.type === "fulfilled" && emptyPage(entry.value),
          })),
          workspaceCalls: mocks.listTaskWorkspace.mock.calls.length,
          meSettlements: mocks.getMe.mock.settledResults.slice(-3).map((entry) => entry.type),
          connectorSettlements: mocks.listConnectors.mock.settledResults
            .slice(-3)
            .map((entry) => entry.type),
        },
        visible: {
          main: screen.queryAllByRole("main").length,
          loading: screen.queryAllByRole("status", { name: "Loading tasks" }).length,
          recovery: screen.queryAllByRole("dialog", { name: "Let’s reconnect" }).length,
          emptyText: screen.queryAllByText("No matching items").length,
        },
      };
    };
    // Pair each native request with its own settlement; independent .some checks
    // could otherwise accept a request and outcome from different invocations.
    const linkedReminderRequest = (start: number) => {
      const matching = mocks.listReminders.mock.calls
        .map(([input], index) => ({ input, index }))
        .filter(({ input, index }) => index >= start && isExactReminderPageRequest(input));
      const request = matching.length === 1 ? matching[0] : undefined;
      const workspaceIndex = request
        ? mocks.listTaskWorkspace.mock.calls.findIndex(([input]) => input === request.input)
        : -1;
      return {
        unique: matching.length === 1,
        linked: workspaceIndex >= 0,
        settlement: request ? mocks.listReminders.mock.settledResults[request.index] : undefined,
        workspaceSettlement:
          workspaceIndex >= 0
            ? mocks.listTaskWorkspace.mock.settledResults[workspaceIndex]
            : undefined,
      };
    };
    const reminderIdentities = new WeakMap<object, number>();
    let nextReminderIdentity = 1;
    const reminderIdentity = (object: object) => {
      let id = reminderIdentities.get(object);
      if (id === undefined) {
        id = nextReminderIdentity++;
        reminderIdentities.set(object, id);
      }
      return id;
    };
    const reminderChronology: object[] = [];
    const recordReminderBoundary = (
      boundary: string,
      view: ReturnType<typeof setup>,
      callsStart: number,
    ) => {
      try {
        const query = view.queryClient
          .getQueryCache()
          .find({ queryKey: reminderPageQueryKey, exact: true });
        const request = linkedReminderRequest(callsStart);
        reminderChronology.push({
          boundary,
          client: reminderIdentity(view.queryClient),
          query: query ? reminderIdentity(query) : null,
          status: query?.state.status ?? "missing",
          fetch: query?.state.fetchStatus ?? "missing",
          uniqueRequest: request.unique,
          linkedWorkspaceRequest: request.linked,
          settlement: request.settlement?.type ?? "missing",
          intendedRejection:
            request.settlement?.type === "rejected" &&
            request.settlement.value === intendedReminderFailure,
          emptyResponse:
            request.settlement?.type === "fulfilled" &&
            isEmptyReminderResponse(request.settlement.value),
        });
        if (reminderChronology.length > 10) reminderChronology.shift();
      } catch {
        /* Observation must not change the original assertion or unmount behavior. */
      }
    };
    const reportReminderFailure = (stage: string, view: ReturnType<typeof setup>) => {
      try {
        const snapshot = {
          stage,
          chronology: reminderChronology,
          current: reminderStageState(view),
        };
        const serialized = JSON.stringify(snapshot);
        // All fields are fixed labels/enums/booleans/local ordinals, never raw data.
        // ASCII fields make length the byte bound; oversized detail is omitted as a whole.
        console.error(
          "Reminders connected renderer chronology",
          serialized.length <= 4096
            ? serialized
            : JSON.stringify({
                stage,
                detailOmitted: true,
                chronology: reminderChronology.slice(-4),
              }),
        );
      } catch {
        /* Diagnostics must never replace the same original failure. */
      }
    };
    mocks.listReminders.mockRejectedValueOnce(intendedReminderFailure);
    const remindersErrorView = setup("/reminders");
    recordReminderBoundary("error-setup-return", remindersErrorView, reminderErrorCallsStart);
    try {
      expect(await readRecovery()).toBeInTheDocument();
      recordReminderBoundary("recovery-observed", remindersErrorView, reminderErrorCallsStart);
      const errorState = remindersErrorView.queryClient.getQueryState(reminderPageQueryKey);
      expect(errorState?.status).toBe("error");
      expect(errorState?.fetchStatus).toBe("idle");
      expect(errorState?.error === intendedReminderFailure).toBe(true);
      expect(
        mocks.listReminders.mock.calls
          .slice(reminderErrorCallsStart)
          .some(([input]) => isExactReminderPageRequest(input)),
      ).toBe(true);
      expect(
        mocks.listReminders.mock.settledResults
          .slice(reminderErrorSettlementsStart)
          .some((entry) => entry.type === "rejected" && entry.value === intendedReminderFailure),
      ).toBe(true);
      const errorRequest = linkedReminderRequest(reminderErrorCallsStart);
      expect(errorRequest.unique && errorRequest.linked).toBe(true);
      expect(
        errorRequest.settlement?.type === "rejected" &&
          errorRequest.settlement.value === intendedReminderFailure &&
          errorRequest.workspaceSettlement?.type === "rejected" &&
          errorRequest.workspaceSettlement.value === intendedReminderFailure,
      ).toBe(true);
      recordReminderBoundary("error-handoff-proven", remindersErrorView, reminderErrorCallsStart);
    } catch (error) {
      recordReminderBoundary("error-handoff-failed", remindersErrorView, reminderErrorCallsStart);
      reportReminderFailure("error-handoff", remindersErrorView);
      throw error;
    }
    recordReminderBoundary("before-error-unmount", remindersErrorView, reminderErrorCallsStart);
    remindersErrorView.unmount();
    recordReminderBoundary("after-error-unmount", remindersErrorView, reminderErrorCallsStart);

    const reminderEmptyCallsStart = mocks.listReminders.mock.calls.length;
    const reminderEmptySettlementsStart = mocks.listReminders.mock.settledResults.length;
    mocks.listReminders.mockResolvedValue({ items: [], nextCursor: null });
    const remindersView = setup("/reminders");
    recordReminderBoundary("fresh-setup-return", remindersView, reminderEmptyCallsStart);
    try {
      recordReminderBoundary("before-empty-lookup", remindersView, reminderEmptyCallsStart);
      expect(await screen.findByText("No matching items")).toBeInTheDocument();
      recordReminderBoundary("empty-lookup-return", remindersView, reminderEmptyCallsStart);
      expect(remindersView.queryClient !== remindersErrorView.queryClient).toBe(true);
      const emptyState = remindersView.queryClient.getQueryState(reminderPageQueryKey);
      expect(emptyState?.status).toBe("success");
      expect(emptyState?.fetchStatus).toBe("idle");
      expect(emptyState?.error === null).toBe(true);
      expect(hasEmptyWorkspacePage(emptyState?.data)).toBe(true);
      expect(
        mocks.listReminders.mock.calls
          .slice(reminderEmptyCallsStart)
          .some(([input]) => isExactReminderPageRequest(input)),
      ).toBe(true);
      expect(
        mocks.listReminders.mock.settledResults
          .slice(reminderEmptySettlementsStart)
          .some((entry) => entry.type === "fulfilled" && isEmptyReminderResponse(entry.value)),
      ).toBe(true);
      const emptyRequest = linkedReminderRequest(reminderEmptyCallsStart);
      expect(emptyRequest.unique && emptyRequest.linked).toBe(true);
      expect(
        emptyRequest.settlement?.type === "fulfilled" &&
          isEmptyReminderResponse(emptyRequest.settlement.value) &&
          emptyRequest.workspaceSettlement?.type === "fulfilled" &&
          hasEmptyWorkspacePage({ pages: [emptyRequest.workspaceSettlement.value] }),
      ).toBe(true);
      recordReminderBoundary("fresh-handoff-proven", remindersView, reminderEmptyCallsStart);
    } catch (error) {
      recordReminderBoundary(
        "empty-lookup-or-handoff-failed",
        remindersView,
        reminderEmptyCallsStart,
      );
      reportReminderFailure("fresh-empty", remindersView);
      throw error;
    }
    expect(screen.getByText("Try another filter or search.")).toBeInTheDocument();
    await browser.click(screen.getByRole("link", { name: "History" }));
    await browser.click(screen.getByRole("button", { name: "Filters" }));
    await browser.selectOptions(screen.getByLabelText("Type"), "reminder");
    await browser.selectOptions(screen.getByLabelText("Show"), "completed");
    await browser.click(screen.getByRole("button", { name: "Apply filters" }));
    expect(await screen.findByText("No matching items")).toBeInTheDocument();
    expect(mocks.listTaskWorkspace).toHaveBeenCalledWith({
      sort: "default",
      group: "none",
      view: "history",
      kind: "reminder",
      status: "completed",
      limit: 50,
    });
    remindersView.unmount();

    mocks.listActivity.mockRejectedValueOnce(new Error("activity unavailable"));
    const activityView = setup("/activity?q=agent#log");
    expect(await screen.findByText("Activity unavailable")).toBeInTheDocument();
    // The legacy path goes straight to the canonical page, keeping its query and fragment.
    expect(activityView.location.value).toBe("/settings?page=activity&q=agent#log");
    activityView.unmount();

    mocks.listActivity.mockResolvedValue([]);
    const emptyActivityView = setup("/activity");
    expect(await screen.findByText("No activity yet")).toBeInTheDocument();
    emptyActivityView.unmount();

    mocks.listEvents.mockResolvedValue([event]);
    mocks.listReminders.mockResolvedValue({ items: [reminder], nextCursor: null });
    mocks.listCalendars.mockReturnValueOnce(new Promise(() => undefined));
    const calendarPendingView = setup("/calendar");
    expect(await screen.findByText("Focus block")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: /^Calendar view:/ }));
    await browser.click(screen.getByRole("menuitemradio", { name: "Month" }));
    await browser.click(await screen.findByRole("button", { name: /^1:00 PM Focus block/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Calendar");
    expect(screen.getByRole("button", { name: "Edit Event" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await browser.click(screen.getByRole("button", { name: "Create event" }));
    expect(await screen.findByLabelText("Description")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create event" })).toBeDisabled();
    calendarPendingView.unmount();

    mocks.listCalendars.mockResolvedValue([calendar, googleCalendar, nullColorCalendar]);
    let resolveReminder: (value: typeof reminder) => void = () => undefined;
    mocks.createReminder.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveReminder = resolve;
      }),
    );
    const pendingEditorView = setup();
    expect(await screen.findByText("Focus block")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    await browser.type(screen.getByLabelText("What needs attention?"), "Pending reminder");
    await browser.click(screen.getByRole("button", { name: "Create reminder" }));
    expect(await screen.findByRole("button", { name: "Saving…" })).toBeDisabled();
    resolveReminder(reminder);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    pendingEditorView.unmount();

    let resolveSync: (value: ConnectorSyncResult) => void = () => undefined;
    mocks.syncConnector.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSync = resolve;
      }),
    );
    const syncingView = setup("/settings");
    await browser.click(await findSettingsLink("Connections"));
    await browser.click(await screen.findByRole("button", { name: "Sync Google" }));
    await waitFor(() => expect(syncingView.container.querySelector(".spin")).toBeInTheDocument());
    resolveSync({ changed: 1, pending: false, nextSyncAt: null });
    syncingView.unmount();
  }, 15_000);

  it("renders the empty branches and catches mutation failures", async () => {
    mocks.getDailyBrief.mockResolvedValue({
      allDay: [],
      anytime: [],
      capacity,
      generatedAt: now,
      laterToday: [],
      next: null,
      now: [],
      overdue: [],
      timeZone: "UTC",
      tasks: [],
      completedTasks: [],
      today: [],
      tomorrow: [],
    });
    mocks.listConnectors.mockResolvedValue([]);
    mocks.listTasks.mockResolvedValue({ items: [], nextCursor: null });
    mocks.createReminder.mockRejectedValue(new Error("Could not save"));
    setup();
    const browser = userEvent.setup();
    expect(await screen.findByText("nothing else scheduled today")).toBeInTheDocument();
    expect(screen.getByText("your schedule is clear")).toBeVisible();
    expect(screen.getByText("nothing in this range")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    await browser.type(screen.getByLabelText("What needs attention?"), "Failing reminder");
    await browser.click(screen.getByRole("button", { name: "Create reminder" }));
    expect(
      await screen.findByText(/Couldn’t confirm whether we could save this reminder/),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Settings",
      }),
    );
    await browser.click(await findSettingsLink("Connections"));
    expect(await screen.findByText("No connected accounts")).toBeInTheDocument();
  });

  it("surfaces connector mutation failures", async () => {
    mocks.getGoogleAuthorizationUrl.mockRejectedValueOnce(
      new Error("Google Calendar is not configured."),
    );
    mocks.syncConnector.mockRejectedValueOnce(new Error("Google sync failed."));
    mocks.deleteConnector.mockRejectedValueOnce(new Error("Google disconnect failed."));
    mocks.connectICloud.mockRejectedValueOnce(new Error("iCloud connection failed."));
    setup("/settings");
    const browser = userEvent.setup();

    await browser.click(await findSettingsLink("Connections"));
    await browser.click(await screen.findByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "Google" }));
    expect(await screen.findAllByText("Couldn’t connect Google. Try again.")).not.toHaveLength(0);
    await browser.click(screen.getByRole("button", { name: "Sync Google" }));
    expect(await screen.findAllByText("Couldn’t sync this account. Try again.")).not.toHaveLength(
      0,
    );
    await browser.click(screen.getByRole("button", { name: "Disconnect Google" }));
    await browser.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Disconnect account" }),
    );
    expect(
      await screen.findAllByText(
        "Couldn’t confirm whether we could disconnect this account. Check the latest state before trying again to avoid making the change twice.",
      ),
    ).not.toHaveLength(0);
    await browser.click(screen.getByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "iCloud" }));
    await browser.type(screen.getByLabelText("Apple Account email"), "test@icloud.com");
    await browser.type(screen.getByLabelText("App-specific password"), "bad-password");
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.click(screen.getByRole("button", { name: "Add iCloud" }));
    expect(
      await screen.findAllByText(
        "Couldn’t confirm whether we could connect iCloud. Check the latest state before trying again to avoid making the change twice.",
      ),
    ).not.toHaveLength(0);
  });

  it("shows safe connection health and gives each reconnect state a direct repair action", async () => {
    mocks.listConnectors.mockResolvedValue([
      {
        calendarEnabled: true,
        email: "google@example.com",
        health: {
          message: "Google authorization is no longer valid. Reconnect to resume syncing.",
          nextSyncAt: null,
          recovery: "reconnect",
          state: "reconnect",
        },
        id,
        label: "Personal Google",
        lastSyncAttemptAt: now,
        lastSyncedAt: now,
        mailEnabled: true,
        nextSyncAt: null,
        provider: "google",
        syncError: "raw-provider-canary",
        syncStatus: "error",
      },
      {
        calendarEnabled: true,
        email: "person@icloud.com",
        health: {
          message: "iCloud authorization is no longer valid. Reconnect to resume syncing.",
          nextSyncAt: null,
          recovery: "reconnect",
          state: "reconnect",
        },
        id: secondId,
        label: "Personal iCloud",
        lastSyncAttemptAt: now,
        lastSyncedAt: now,
        mailEnabled: true,
        nextSyncAt: null,
        provider: "icloud",
        syncError: "raw-provider-canary",
        syncStatus: "error",
      },
    ]);
    setup("/settings?page=connections");
    const browser = userEvent.setup();

    await browser.click(await screen.findByRole("button", { name: "Snooze for 15 minutes" }));
    const googleRow = (await screen.findByText("Personal Google")).closest('[data-slot="item"]');
    if (!(googleRow instanceof HTMLElement)) {
      throw new Error("Google connection row was not rendered.");
    }
    await browser.click(within(googleRow).getByRole("button", { name: "Reconnect" }));
    await waitFor(() =>
      expect(mocks.getGoogleAuthorizationUrl).toHaveBeenCalledWith({ accountId: id }),
    );

    const iCloudRow = screen.getByText("Personal iCloud").closest('[data-slot="item"]');
    if (!(iCloudRow instanceof HTMLElement)) {
      throw new Error("iCloud connection row was not rendered.");
    }
    await browser.click(within(iCloudRow).getByRole("button", { name: "Reconnect" }));
    expect(screen.getByLabelText("Apple Account email")).toHaveValue("person@icloud.com");
    expect(screen.queryByText("raw-provider-canary")).not.toBeInTheDocument();
  });

  it("shows one safe callback outcome and removes callback state from the URL", async () => {
    type Outcome = import("@personal-os/domain").ConnectorAuthorizationOutcome;
    const connected = {
      accountId: id,
      provider: "google",
      providerMessage: "raw-provider-canary",
      retryable: false,
      status: "connected",
    } satisfies Outcome & { providerMessage: string };
    let finish: (outcome: Outcome) => void = () => {
      throw new Error("Callback fixture resolver was not initialized.");
    };
    const pending = new Promise<Outcome>((resolve) => {
      finish = resolve;
    });
    mocks.getConnectorAuthorizationAttempt.mockReturnValue(pending);
    const view = setup(`/settings?page=connections&connection_attempt=${id}`);
    expect(await screen.findByText("Confirming your connection")).toBeInTheDocument();
    expect(mocks.getConnectorAuthorizationAttempt).toHaveBeenCalledTimes(1);
    expect(mocks.getConnectorAuthorizationAttempt).toHaveBeenCalledWith(id);
    await act(async () => {
      finish(connected);
      await pending;
    });

    try {
      expect(await screen.findByText("Google is connected")).toBeInTheDocument();
    } catch (error) {
      // Private diagnostic: inspect only after the original lookup has failed.
      try {
        const route = new URL(view.location.value, "https://fixture.invalid");
        const attempt = mocks.getConnectorAuthorizationAttempt.mock;
        const labels = [
          "Connections",
          "Loading connections",
          "Couldn’t load connections.",
          "Connections unavailable",
          "Confirming your connection",
          "Google is connected",
          "Restart the connection",
        ];
        const queries = [["connectors"], ["connector-authorization-attempt", id]].map(
          (queryKey) => {
            const state = view.queryClient.getQueryState(queryKey);
            const outcome = (state?.data as { status?: unknown } | undefined)?.status;
            return {
              query: queryKey[0],
              status: state?.status ?? "missing",
              fetchStatus: state?.fetchStatus ?? "missing",
              hasData: state?.data !== undefined,
              hasError: state?.error != null,
              outcome:
                typeof outcome === "string" &&
                [
                  "connected",
                  "pending",
                  "cancelled",
                  "expired",
                  "permission_incomplete",
                  "failed",
                ].includes(outcome)
                  ? outcome
                  : "absent-or-other",
            };
          },
        );
        console.error(
          "CALLBACK_LOOKUP_DIAGNOSTIC",
          JSON.stringify({
            route: {
              isSettings: route.pathname === "/settings",
              isConnections: route.searchParams.get("page") === "connections",
              hasAttempt: route.searchParams.has("connection_attempt"),
              attemptMatchesFixture: route.searchParams.get("connection_attempt") === id,
              hasRestartResult: route.searchParams.get("connection_result") === "restart_required",
            },
            attempt: {
              calls: Math.min(attempt.calls.length, 100),
              callsTruncated: attempt.calls.length > 100,
              lastCallMatchesFixture: attempt.calls.at(-1)?.[0] === id,
              results: attempt.results.slice(-4).map((result) => result.type),
              settledResults: attempt.settledResults.slice(-4).map((result) => result.type),
            },
            queries,
            dom: Array.from(
              view.container.querySelectorAll(
                '[role="alert"], [data-slot="alert"], [data-slot="alert-title"], h1, h2, h3',
              ),
            )
              .slice(0, 12)
              .map((element) => ({
                tag: element.tagName,
                isAlert: element.getAttribute("role") === "alert",
                labels: labels.filter((label) =>
                  (element.textContent ?? "").slice(0, 256).includes(label),
                ),
              })),
          }),
        );
      } catch {
        // A failed capture must never replace the original lookup/assertion error.
      }
      throw error;
    }
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.queryByText("raw-provider-canary")).not.toBeInTheDocument();
    await waitFor(() => expect(view.location.value).toBe("/settings?page=connections"));
    expect(mocks.getConnectorAuthorizationAttempt).toHaveBeenCalledWith(id);
  });

  it("returns to sign-in after native logout without detaching the app window", async () => {
    const browser = userEvent.setup();
    mocks.isTauri.mockReturnValue(true);
    setup("/settings?page=security");
    await screen.findByRole("button", { name: "Log out" });
    mocks.logout.mockImplementationOnce(async () => {
      mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    });
    await browser.click(screen.getByRole("button", { name: "Log out" }));
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Log out" }),
    );
    expect(await screen.findByRole("heading", { name: "Login" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Log out" })).not.toBeInTheDocument();
  });

  it("opens Google authorization in the system browser on desktop", async () => {
    const authorizationUrl = "https://accounts.google.com/o/oauth2/v2/auth?client_id=test";
    mocks.isTauri.mockReturnValue(true);
    mocks.getGoogleAuthorizationUrl.mockResolvedValue(authorizationUrl);
    setup("/settings");
    const browser = userEvent.setup();

    await browser.click(await findSettingsLink("Connections"));
    await browser.click(await screen.findByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "Google" }));

    await waitFor(() => expect(mocks.openUrl).toHaveBeenCalledWith(authorizationUrl));
  });

  it("creates and maintains goals and motives as agent-ready decision context", async () => {
    const goal = {
      createdAt: now,
      description: "Make room for meaningful work.",
      id,
      progress: 20,
      status: "active" as const,
      targetDate: "2026-08-01",
      title: "Protect focus",
      updatedAt: now,
    };
    const motive = {
      createdAt: now,
      detail: "Choose people and durable work over urgency.",
      id: secondId,
      isActive: true,
      title: "Act with care",
      updatedAt: now,
    };
    mocks.listGoals.mockResolvedValue([goal]);
    mocks.listMotives.mockResolvedValue([motive]);
    mocks.createGoal.mockResolvedValue(goal);
    mocks.updateGoal.mockResolvedValue(goal);
    mocks.deleteGoal.mockResolvedValue(undefined);
    mocks.createMotive.mockResolvedValue(motive);
    mocks.updateMotive.mockResolvedValue(motive);
    mocks.deleteMotive.mockResolvedValue(undefined);
    const browser = userEvent.setup();
    const goals = setup("/goals");
    expect(
      await screen.findByText("Protect focus", undefined, { timeout: 5_000 }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: /^Protect focus/ }));
    await browser.clear(screen.getByRole("spinbutton", { name: "Progress" }));
    await browser.type(screen.getByRole("spinbutton", { name: "Progress" }), "30");
    await browser.tab();
    await waitFor(() => expect(mocks.updateGoal).toHaveBeenCalledWith(id, { progress: 30 }));
    expect(screen.queryByLabelText("Outcome")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("button", { name: "Add goal" }));
    await browser.type(screen.getByLabelText("Outcome"), "   ");
    await browser.click(screen.getByRole("button", { name: "Create goal" }));
    expect(await screen.findByText("Enter a goal.")).toBeInTheDocument();
    expect(mocks.createGoal).not.toHaveBeenCalled();
    await browser.clear(screen.getByLabelText("Outcome"));
    await browser.type(screen.getByLabelText("Outcome"), "Build a calmer week");
    await browser.type(
      screen.getByLabelText("What does success look like?"),
      "Leave enough margin.",
    );
    await browser.click(screen.getByRole("button", { name: "Create goal" }));
    await waitFor(() =>
      expect(mocks.createGoal).toHaveBeenCalledWith({
        description: "Leave enough margin.",
        progress: 0,
        targetDate: null,
        title: "Build a calmer week",
      }),
    );
    await browser.click(screen.getByRole("button", { name: /^Protect focus/ }));
    await browser.click(screen.getByRole("button", { name: "Remove Protect focus" }));
    await browser.click(
      within(await screen.findByRole("dialog", { name: "Delete goal?" })).getByRole("button", {
        name: "Delete goal",
      }),
    );
    await waitFor(() => expect(mocks.deleteGoal).toHaveBeenCalledWith(id));
    goals.unmount();
    const motives = setup("/motives");
    expect(
      await screen.findByText("Act with care", undefined, { timeout: 5_000 }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: /^Act with care/ }));
    await browser.click(screen.getByRole("button", { name: "Pause" }));
    await waitFor(() =>
      expect(mocks.updateMotive).toHaveBeenCalledWith(secondId, { isActive: false }),
    );
    expect(screen.queryByLabelText("Motive")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("button", { name: "Add motive" }));
    await browser.type(screen.getByLabelText("Motive"), "   ");
    await browser.click(screen.getByRole("button", { name: "Create motive" }));
    expect(await screen.findByText("Enter a motive.")).toBeInTheDocument();
    expect(mocks.createMotive).not.toHaveBeenCalled();
    await browser.clear(screen.getByLabelText("Motive"));
    await browser.type(screen.getByLabelText("Motive"), "Keep learning");
    await browser.type(screen.getByLabelText("Context"), "Favor experiments over certainty.");
    await browser.click(screen.getByRole("button", { name: "Create motive" }));
    await waitFor(() =>
      expect(mocks.createMotive).toHaveBeenCalledWith({
        detail: "Favor experiments over certainty.",
        title: "Keep learning",
      }),
    );
    await browser.click(screen.getByRole("button", { name: /^Act with care/ }));
    await browser.click(screen.getByRole("button", { name: "Remove Act with care" }));
    await browser.click(
      within(await screen.findByRole("dialog", { name: "Delete motive?" })).getByRole("button", {
        name: "Delete motive",
      }),
    );
    await waitFor(() => expect(mocks.deleteMotive).toHaveBeenCalledWith(secondId));
    motives.unmount();
  });

  it("keeps empty settings collection actions unique and initial errors recoverable", async () => {
    mocks.listGoals.mockResolvedValue([]);
    mocks.listMotives.mockResolvedValue([]);
    const view = setup("/settings?page=goals");
    await screen.findByText("No active outcomes");
    expect(screen.getAllByRole("button", { name: "Add goal" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Add motive" })).toHaveLength(1);
    // Keep the remount: queued Sonner dismissals from the first root can overlap
    // the next root's initial query error and make its toast host resubscribe.
    view.unmount();
    mocks.listSessions.mockRejectedValue(new Error("private diagnostic"));
    setup("/settings?page=security&subpage=sessions");
    const recovery = await readRecovery();
    expect(screen.queryByText("private diagnostic")).not.toBeInTheDocument();
    mocks.listSessions.mockResolvedValue([]);
    fireEvent.click(within(recovery).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No signed-in devices")).toBeInTheDocument();
    expect(mocks.listSessions).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(recovery).not.toBeInTheDocument());
  });

  it("keeps goal and motive edge states explicit", async () => {
    const completed = {
      createdAt: now,
      description: null,
      id,
      progress: 90,
      status: "completed" as const,
      targetDate: null,
      title: "Completed goal",
      updatedAt: now,
    };
    const paused = {
      ...completed,
      id: secondId,
      progress: 0,
      status: "paused" as const,
      title: "Paused goal",
    };
    const inactive = {
      createdAt: now,
      detail: null,
      id,
      isActive: false,
      title: "Paused motive",
      updatedAt: now,
    };
    mocks.listGoals.mockResolvedValue([completed, paused]);
    mocks.listMotives.mockResolvedValue([inactive]);
    mocks.updateGoal.mockResolvedValue(completed);
    mocks.updateMotive.mockResolvedValue(inactive);
    mocks.createGoal.mockRejectedValueOnce(new Error("Goal rejected"));
    mocks.createMotive.mockRejectedValueOnce(new Error("Motive rejected"));
    const browser = userEvent.setup();
    const goals = setup("/goals");
    expect(
      within(await screen.findByRole("region", { name: "Active Outcomes" })).queryByRole("button", {
        name: /^Completed goal/,
      }),
    ).not.toBeInTheDocument();
    await browser.click(screen.getByRole("link", { name: "Completed Outcomes" }));
    const completedSections = await screen.findAllByRole("region", { name: "Completed Outcomes" });
    const completedSection = completedSections.at(-1);
    if (!completedSection) throw new Error("Completed outcomes section is missing");
    expect(
      within(completedSection).getByRole("button", { name: /^Completed goal/ }),
    ).toBeInTheDocument();

    await browser.click(await screen.findByRole("button", { name: /^Completed goal/ }));
    expect(screen.getByRole("button", { name: "Edit Success looks like" })).toHaveTextContent(
      "Not set",
    );
    await browser.clear(screen.getByRole("spinbutton", { name: "Progress" }));
    await browser.type(screen.getByRole("spinbutton", { name: "Progress" }), "100");
    await browser.tab();
    await waitFor(() =>
      expect(mocks.updateGoal).toHaveBeenCalledWith(id, { progress: 100, status: "completed" }),
    );
    expect(screen.queryByRole("button", { name: "Pause" })).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("link", { name: "Back to Goals & Motives" }));
    await browser.click(screen.getByRole("button", { name: /^Paused goal/ }));
    await browser.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() =>
      expect(mocks.updateGoal).toHaveBeenCalledWith(secondId, { status: "active" }),
    );
    expect(screen.queryByLabelText("Outcome")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("button", { name: "Add goal" }));
    await browser.type(screen.getByLabelText("Outcome"), "Rejected goal");
    await browser.type(screen.getByLabelText("Target date"), "2026-09-01");
    await browser.click(screen.getByRole("button", { name: "Create goal" }));
    expect(
      await screen.findAllByText(/Couldn’t confirm whether we could create this goal/),
    ).not.toHaveLength(0);
    goals.unmount();
    const motives = setup("/motives");
    await browser.click(await screen.findByRole("button", { name: /^Paused motive/ }));
    expect(await screen.findByRole("button", { name: "Edit Why it matters" })).toBeInTheDocument();
    expect(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Resume" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Resume" }));
    await waitFor(() => expect(mocks.updateMotive).toHaveBeenCalledWith(id, { isActive: true }));
    expect(screen.queryByLabelText("Motive")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Close" }));
    await browser.click(screen.getByRole("button", { name: "Add motive" }));
    await browser.type(screen.getByLabelText("Motive"), "Rejected motive");
    await browser.click(screen.getByRole("button", { name: "Create motive" }));
    expect(
      await screen.findAllByText(/Couldn’t confirm whether we could create this motive/),
    ).not.toHaveLength(0);
    motives.unmount();
    mocks.listGoals.mockRejectedValue(new Error("Goals unavailable"));
    const brokenGoals = setup("/goals");
    expect(await readRecovery()).toBeInTheDocument();
    brokenGoals.unmount();
    mocks.listMotives.mockRejectedValue(new Error("Motives unavailable"));
    setup("/motives");
    expect(await readRecovery()).toBeInTheDocument();
  });

  it("manages private invitations from the admin-only settings surface", async () => {
    mocks.getMe.mockResolvedValue({ ...user, canManageInvitations: true });
    mocks.listInvitations.mockResolvedValue([
      {
        createdAt: now,
        createdBy: id,
        email: "active@example.com",
        expiresAt: "2026-07-27T12:00:00.000Z",
        id,
        redeemedAt: null,
        redeemedBy: null,
      },
      {
        createdAt: now,
        createdBy: id,
        email: null,
        expiresAt: "2026-07-01T12:00:00.000Z",
        id: secondId,
        redeemedAt: null,
        redeemedBy: null,
      },
      {
        createdAt: now,
        createdBy: id,
        email: "used@example.com",
        expiresAt: "2026-07-27T12:00:00.000Z",
        id: thirdId,
        redeemedAt: "2026-07-12T12:00:00.000Z",
        redeemedBy: secondId,
      },
    ]);
    const browser = userEvent.setup();
    setup("/settings?page=security&subpage=invitations");

    expect(
      await screen.findByRole("heading", { name: "Invitations", level: 2 }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Expired")).toBeInTheDocument();
    expect(screen.getByText(/Redeemed/)).toBeInTheDocument();
    expect(screen.getByText("Expires in 14 days")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "New invitation" }));
    await browser.type(screen.getByLabelText("Friend’s email (optional)"), "friend@example.com");
    await browser.click(screen.getByLabelText("Expires after"));
    await browser.click(await screen.findByRole("menuitemradio", { name: "30 days" }));
    await browser.click(screen.getByRole("button", { name: "Create invitation" }));
    expect(await screen.findByText("Invitation ready")).toBeInTheDocument();
    expect(mocks.createInvitation).toHaveBeenCalledWith({
      email: "friend@example.com",
      expiresInDays: 30,
    });
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    await browser.click(screen.getByRole("button", { name: "Copy code" }));
    expect(writeText).toHaveBeenCalledWith("invite-code");
  });

  it("keeps invitation and email-confirmation failures actionable", async () => {
    const browser = userEvent.setup();
    mocks.getMe.mockResolvedValue({ ...user, canManageInvitations: true });
    mocks.listInvitations.mockRejectedValueOnce(new Error("Invitations unavailable"));
    const invitationError = vi.spyOn(toast, "error");
    const unavailable = setup("/settings?page=security&subpage=invitations");
    try {
      await recoverRead();
      expect(
        screen
          .getByRole("heading", { name: "Invitations", level: 2 })
          .closest(".settings-subsection"),
      ).not.toHaveTextContent("Couldn’t load invitations.");
    } finally {
      invitationError.mockRestore();
    }
    unavailable.unmount();

    mocks.listInvitations.mockResolvedValue([]);
    let rejectCreate: ((error: Error) => void) | undefined;
    mocks.createInvitation.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectCreate = reject;
        }),
    );
    const createFailure = setup("/settings?page=security&subpage=invitations");
    await browser.click(await screen.findByRole("button", { name: "New invitation" }));
    await browser.click(await screen.findByRole("button", { name: "Create invitation" }));
    expect(screen.getByRole("button", { name: "Creating invitation…" })).toBeDisabled();
    rejectCreate?.(new Error("Invitation creation failed"));
    expect(
      await screen.findByText(
        "Couldn’t confirm whether we could create this invitation. Check the latest state before trying again to avoid making the change twice.",
      ),
    ).toBeInTheDocument();
    expect(mocks.createInvitation).toHaveBeenCalledWith({ expiresInDays: 14 });
    createFailure.unmount();

    mocks.getMe.mockResolvedValue({ ...user, emailVerified: false });
    let rejectResend: ((error: Error) => void) | undefined;
    mocks.resendEmailVerification.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectResend = reject;
        }),
    );
    setup("/settings?page=profile");
    await browser.click(await screen.findByRole("button", { name: "Resend confirmation" }));
    expect(screen.getByRole("button", { name: "Resend confirmation" })).toBeDisabled();
    rejectResend?.(new Error("Confirmation send failed"));
    expect(
      await screen.findByText("Couldn’t send a confirmation email. Try again."),
    ).toBeInTheDocument();
  });

  it("connects and manages the selected X bookmark folder", async () => {
    mocks.isTauri.mockReturnValue(true);
    const account = {
      displayName: null,
      id,
      lastSyncedAt: null,
      selectedFolderId: "folder-1",
      selectedFolderName: "Planning",
      syncError: null,
      syncStatus: "idle",
      username: "cooper",
    };
    let finishAccount: ((value: typeof account) => void) | undefined;
    const accountRead = new Promise<typeof account>((resolve) => {
      finishAccount = resolve;
    });
    mocks.getXBookmarkAccount.mockReturnValue(accountRead);
    const folders = [
      { id, name: "Planning", remoteFolderId: "folder-1" },
      { id: secondId, name: "Reading", remoteFolderId: "folder-2" },
    ];
    let finishFolders: ((value: typeof folders) => void) | undefined;
    const foldersRead = new Promise<typeof folders>((resolve) => {
      finishFolders = resolve;
    });
    mocks.listXBookmarkFolders.mockReturnValue(foldersRead);
    const browser = userEvent.setup();
    const view = setup("/settings?page=connections");
    let readinessStage = "account request";
    let folder: HTMLElement;
    try {
      await waitFor(() => expect(mocks.getXBookmarkAccount).toHaveBeenCalled());
      readinessStage = "account handoff";
      await act(async () => {
        finishAccount?.(account);
        await accountRead;
      });
      readinessStage = "folders request";
      await waitFor(() => expect(mocks.listXBookmarkFolders).toHaveBeenCalled());
      readinessStage = "folders handoff";
      await act(async () => {
        finishFolders?.(folders);
        await foldersRead;
      });
      readinessStage = "folder trigger";
      folder = await screen.findByRole("button", { name: "X bookmark folder" });
    } catch (error) {
      // Failure-only metadata: never serialize query keys, account details, URLs or errors.
      let diagnostic = '{"captureFailed":true}';
      try {
        const query = (queryKey: string[]) => {
          const entry = view.queryClient.getQueryCache().find({ queryKey, exact: true });
          return entry
            ? {
                status: entry.state.status,
                fetchStatus: entry.state.fetchStatus,
                error: Boolean(entry.state.error),
                observed: entry.getObserversCount() > 0,
                active: entry.isActive(),
              }
            : null;
        };
        const accountData = view.queryClient.getQueryData(["x-bookmarks", "account"]);
        const folderData = view.queryClient.getQueryData(["x-bookmarks", "folders"]);
        const route = new URL(view.location.value, window.location.origin);
        const serialized = JSON.stringify({
          readinessStage,
          routeIsConnections:
            route.pathname === "/settings" && route.searchParams.get("page") === "connections",
          settingsConnected: !!view.container.querySelector('[data-workspace="settings"]'),
          connectionsHeadings: Math.min(
            99,
            screen.queryAllByRole("heading", { name: "Connections" }).length,
          ),
          recoveryDialogs: Math.min(
            99,
            screen.queryAllByRole("dialog", { name: "Let’s reconnect" }).length,
          ),
          queries: {
            me: query(["me"]),
            connectors: query(["connectors"]),
            account: query(["x-bookmarks", "account"]),
            folders: query(["x-bookmarks", "folders"]),
          },
          accountPresent: Boolean(accountData),
          accountMatchesFixture: JSON.stringify(accountData) === JSON.stringify(account),
          folderCount: Array.isArray(folderData) ? Math.min(999, folderData.length) : null,
          foldersMatchFixture:
            Array.isArray(folderData) && JSON.stringify(folderData) === JSON.stringify(folders),
          controls: {
            folderButtons: Math.min(
              99,
              screen.queryAllByRole("button", { name: "X bookmark folder" }).length,
            ),
            nativeSelects: Math.min(
              99,
              view.container.querySelectorAll('select[aria-label="X bookmark folder"]').length,
            ),
          },
          calls: {
            me: Math.min(999, mocks.getMe.mock.calls.length),
            account: Math.min(999, mocks.getXBookmarkAccount.mock.calls.length),
            folders: Math.min(999, mocks.listXBookmarkFolders.mock.calls.length),
            connectors: Math.min(999, mocks.listConnectors.mock.calls.length),
            openUrl: Math.min(999, mocks.openUrl.mock.calls.length),
          },
        });
        if (serialized.length <= 2048) diagnostic = serialized;
      } catch {
        // Capture failure must preserve the original readiness error.
      }
      try {
        console.error("x-bookmark-readiness-v1", diagnostic);
      } catch {
        // Diagnostic delivery must never replace the original failed assertion.
      }
      throw error;
    }
    await browser.click(folder);
    await browser.click(screen.getByRole("menuitemradio", { name: "Reading" }));
    await waitFor(() =>
      expect(mocks.selectXBookmarkFolder).toHaveBeenCalledWith("folder-2", expect.anything()),
    );
    await browser.click(screen.getByRole("button", { name: "Sync X bookmarks for cooper" }));
    await waitFor(() => expect(mocks.syncXBookmarks).toHaveBeenCalled());
    await browser.click(screen.getByRole("button", { name: "Disconnect X bookmarks for cooper" }));
    await browser.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Disconnect X bookmarks",
      }),
    );
    await waitFor(() => expect(mocks.deleteXBookmarkAccount).toHaveBeenCalled());

    await browser.click(screen.getByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "X bookmarks" }));
    await waitFor(() =>
      expect(mocks.openUrl).toHaveBeenCalledWith("https://x.com/i/oauth2/authorize"),
    );
  });

  it("routes every settings section and enforces invitation visibility", async () => {
    for (const section of [
      "agents",
      "automations",
      "calendars",
      "mail",
      "tasks",
      "workspace-access",
    ]) {
      const view = setup(`/settings?section=${section}`);
      await screen.findByRole("complementary", { name: "Account utility navigation" });
      view.unmount();
    }

    mocks.getMe.mockResolvedValue({ ...user, canManageInvitations: false });
    const invitations = setup("/settings?page=security&subpage=invitations");
    await waitFor(() => expect(invitations.location.value).toBe("/settings?page=profile"));
  });

  it("keeps every X bookmark failure visible and recoverable", async () => {
    mocks.isTauri.mockReturnValue(true);
    mocks.getXBookmarkAccount.mockResolvedValue({
      displayName: null,
      id,
      lastSyncedAt: null,
      selectedFolderId: "folder-1",
      selectedFolderName: "Planning",
      syncError: null,
      syncStatus: "idle",
      username: "cooper",
    });
    mocks.listXBookmarkFolders.mockResolvedValue([
      { id, name: "Planning", remoteFolderId: "folder-1" },
      { id: secondId, name: "Reading", remoteFolderId: "folder-2" },
    ]);
    mocks.selectXBookmarkFolder.mockRejectedValueOnce(new Error("Folder selection failed"));
    mocks.syncXBookmarks.mockRejectedValueOnce(new Error("Bookmark sync failed"));
    mocks.deleteXBookmarkAccount.mockRejectedValueOnce(new Error("Disconnect failed"));
    const browser = userEvent.setup();
    const connected = setup("/settings?page=connections");
    const folder = await screen.findByRole("button", { name: "X bookmark folder" });
    await browser.click(folder);
    await browser.click(screen.getByRole("menuitemradio", { name: "Reading" }));
    expect(
      await screen.findAllByText("Couldn’t select this bookmark folder. Try again."),
    ).not.toHaveLength(0);
    const syncButton = screen.getByRole("button", { name: "Sync X bookmarks for cooper" });
    await waitFor(() => expect(syncButton).toBeEnabled());
    await browser.click(syncButton);
    expect(await screen.findAllByText("Couldn’t sync your bookmarks. Try again.")).not.toHaveLength(
      0,
    );
    const disconnectButton = screen.getByRole("button", {
      name: "Disconnect X bookmarks for cooper",
    });
    await waitFor(() => expect(disconnectButton).toBeEnabled());
    await browser.click(disconnectButton);
    await browser.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        name: "Disconnect X bookmarks",
      }),
    );
    expect(
      await screen.findAllByText(
        "Couldn’t confirm whether we could disconnect X bookmarks. Check the latest state before trying again to avoid making the change twice.",
      ),
    ).not.toHaveLength(0);
    connected.unmount();

    mocks.getXBookmarkAccount.mockResolvedValue(null);
    mocks.getXBookmarkAuthorizationUrl.mockRejectedValueOnce(new Error("X authorization failed"));
    setup("/settings?page=connections");
    await browser.click(await screen.findByRole("button", { name: "Connect" }));
    await browser.click(screen.getByRole("menuitem", { name: "X bookmarks" }));
    expect(await screen.findAllByText("Couldn’t connect X bookmarks. Try again.")).not.toHaveLength(
      0,
    );
  });

  it("shows every X bookmark account health state", async () => {
    mocks.isTauri.mockReturnValue(true);
    mocks.getXBookmarkAccount.mockResolvedValue({
      displayName: "Cooper",
      id,
      lastSyncedAt: now,
      selectedFolderId: null,
      selectedFolderName: null,
      syncError: "Access expired",
      syncStatus: "error",
      username: "cooper",
    });
    mocks.listXBookmarkFolders.mockResolvedValue([]);
    const needsAttention = setup("/settings?page=connections");
    expect(await screen.findByText("Cooper")).toBeInTheDocument();
    expect(screen.getByText("Needs attention")).toBeInTheDocument();
    expect(screen.getByText(/X bookmarks need attention/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "X bookmark folder" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Sync X bookmarks for cooper" })).toBeDisabled();
    needsAttention.unmount();

    mocks.getXBookmarkAccount.mockResolvedValue({
      displayName: null,
      id,
      lastSyncedAt: now,
      selectedFolderId: "folder-1",
      selectedFolderName: "Planning",
      syncError: null,
      syncStatus: "syncing",
      username: "cooper",
    });
    mocks.listXBookmarkFolders.mockResolvedValue([
      { id, name: "Planning", remoteFolderId: "folder-1" },
    ]);
    let finishSync: (() => void) | undefined;
    mocks.syncXBookmarks.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishSync = resolve;
        }),
    );
    const browser = userEvent.setup();
    setup("/settings?page=connections");
    expect(await screen.findByText("Syncing")).toBeInTheDocument();
    expect(screen.getAllByText(/^Synced /)).not.toHaveLength(0);
    const syncButton = screen.getByRole("button", { name: "Sync X bookmarks for cooper" });
    await browser.click(syncButton);
    expect(syncButton).toBeDisabled();
    expect(screen.getByRole("button", { name: "X bookmark folder" })).toBeDisabled();
    finishSync?.();
  });

  it("keeps Pinterest wallpaper desktop-only and exposes its desktop controls intentionally", async () => {
    const webView = setup("/settings?page=wallpaper");
    try {
      expect(
        await screen.findByRole("heading", { name: "Appearance", level: 2 }),
      ).toBeInTheDocument();
    } catch (error) {
      // Inspect only after the original lookup fails; retain no application data or full DOM.
      try {
        const route = new URL(webView.location.value, "https://fixture.invalid");
        const page = route.searchParams.get("page");
        const labels = ["Appearance", "Wallpaper", "Pinterest wallpaper", "Connections"];
        const queries = [["me"], ["connectors"], ["pinterest-wallpaper"]].map((queryKey) => {
          const state = webView.queryClient.getQueryState(queryKey);
          return {
            query: queryKey[0],
            status: state?.status ?? "missing",
            fetchStatus: state?.fetchStatus ?? "missing",
            hasData: state?.data !== undefined,
            hasError: state?.error != null,
          };
        });
        const calls = [
          ["getMe", mocks.getMe.mock],
          ["getPinterestWallpaperSettings", mocks.getPinterestWallpaperSettings.mock],
          ["listPinterestPins", mocks.listPinterestPins.mock],
        ] as const;
        console.error(
          "WALLPAPER_FALLBACK_DIAGNOSTIC",
          JSON.stringify({
            route: {
              isSettings: route.pathname === "/settings",
              page: page === "wallpaper" || page === "appearance" ? page : "missing-or-other",
            },
            native: {
              calls: Math.min(mocks.isTauri.mock.calls.length, 100),
              callsTruncated: mocks.isTauri.mock.calls.length > 100,
              results: mocks.isTauri.mock.results.slice(-4).map((result) => ({
                type: result.type,
                value: typeof result.value === "boolean" ? result.value : "other",
              })),
            },
            calls: calls.map(([name, mock]) => ({
              name,
              count: Math.min(mock.calls.length, 100),
              truncated: mock.calls.length > 100,
              results: mock.results.slice(-4).map((result) => result.type),
              settledResults: mock.settledResults.slice(-4).map((result) => result.type),
            })),
            queries,
            render: {
              containerConnected: webView.container.isConnected,
              hasSettingsWorkspace: !!webView.container.querySelector(
                '[data-workspace="settings"]',
              ),
              exposedAppearanceHeadings: Math.min(
                screen.queryAllByRole("heading", { name: "Appearance", level: 2 }).length,
                100,
              ),
              hasRecoveryDialog:
                screen.queryAllByRole("dialog", { name: "Let’s reconnect" }).length > 0,
              headings: Array.from(webView.container.querySelectorAll("h1, h2, h3"))
                .slice(0, 12)
                .map((element) => ({
                  tag: element.tagName,
                  labels: labels.filter((label) => (element.textContent ?? "").trim() === label),
                  ariaHiddenAncestor: !!element.closest('[aria-hidden="true"]'),
                  inertAncestor: !!element.closest("[inert]"),
                })),
            },
          }),
        );
      } catch {
        // A failed capture must never replace the original lookup/assertion error.
      }
      throw error;
    }
    expect(
      within(screen.getByRole("complementary", { name: "Account utility navigation" })).queryByRole(
        "link",
        { name: "Wallpaper" },
      ),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Public board URL")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh wallpaper" })).not.toBeInTheDocument();
    expect(mocks.getPinterestWallpaperSettings).not.toHaveBeenCalled();
    webView.unmount();

    mocks.isTauri.mockReturnValue(true);
    mocks.listPinterestPins.mockRejectedValueOnce(new Error("Pinterest is unavailable"));
    const previewError = vi.spyOn(toast, "error");
    const failedPreview = setup("/settings?page=wallpaper");
    expect(await screen.findByRole("heading", { name: "Wallpaper", level: 1 })).toBeInTheDocument();
    expect(screen.getByLabelText("Mosaic fit")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Wallpaper" }).length).toBeGreaterThan(0);
    try {
      await recoverRead();
      expect(
        screen
          .getByRole("heading", { name: "Pinterest wallpaper", level: 2 })
          .closest(".settings-subsection"),
      ).not.toHaveTextContent("Couldn’t load wallpaper preview.");
    } finally {
      previewError.mockRestore();
    }
    expect(screen.getByRole("button", { name: "Refresh wallpaper" })).toBeDisabled();
    expect(
      screen.queryByRole("img", { name: "Wallpaper rendered for your display" }),
    ).not.toBeInTheDocument();
    failedPreview.unmount();

    let finishSave: (() => void) | undefined;
    mocks.listPinterestPins.mockResolvedValue([
      { id: "pin-1", imageUrl: "https://i.pinimg.com/736x/example-1.jpg", title: null },
      { id: "pin-2", imageUrl: "https://i.pinimg.com/736x/example-2.jpg", title: null },
      { id: "pin-3", imageUrl: "https://i.pinimg.com/736x/example-3.jpg", title: null },
      { id: "pin-4", imageUrl: "https://i.pinimg.com/736x/example-4.jpg", title: null },
    ]);
    mocks.updatePinterestWallpaperSettings.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishSave = resolve;
        }),
    );
    const pendingSave = setup("/settings?page=wallpaper");
    const browser = userEvent.setup();
    await browser.click(await screen.findByRole("radio", { name: "Overlapping stack" }));
    await browser.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Refresh wallpaper" })).toBeDisabled();
    finishSave?.();
    await waitFor(() => {
      expect(pendingSave.queryClient.isMutating()).toBe(0);
      expect(pendingSave.queryClient.isFetching()).toBe(0);
    });
    pendingSave.unmount();
  }, 10_000);

  it("keeps Pinterest settings, updates, and pending previews explicit", async () => {
    mocks.isTauri.mockReturnValue(true);
    const settings = {
      backgroundColor: "#ffffff",
      backgroundMode: "white" as const,
      boardUrl: "https://www.pinterest.com/example/board/",
      cornerRadius: 0,
      enabled: false,
      frameSpacing: 16,
      lastAppliedAt: null,
      layout: "grid" as const,
      mosaicFit: "preserve" as const,
      paddingBottom: 16,
      paddingEnd: 16,
      paddingLinked: true,
      paddingStart: 16,
      paddingTop: 16,
      rotationDegrees: 0,
      tileSize: 64,
    };
    const browser = userEvent.setup();

    const settingsErrorToast = vi.spyOn(toast, "error");
    mocks.getPinterestWallpaperSettings.mockRejectedValueOnce(new Error("Settings unavailable"));
    const failedSettings = setup("/settings?page=wallpaper");
    await recoverRead();
    failedSettings.unmount();
    settingsErrorToast.mockRestore();

    mocks.getPinterestWallpaperSettings.mockResolvedValue(settings);
    mocks.updatePinterestWallpaperSettings.mockRejectedValueOnce(
      new Error("Wallpaper save failed"),
    );
    const failedUpdate = setup("/settings?page=wallpaper");
    const boardUrl = await screen.findByLabelText("Public board URL");
    await waitFor(() => expect(boardUrl).toHaveValue(settings.boardUrl));
    fireEvent.change(boardUrl, { target: { value: "https://www.pinterest.com/test/other/" } });
    await browser.click(screen.getByRole("button", { name: "Save board" }));
    expect(
      await screen.findByText(
        "Couldn’t save this board URL. Your changes are still unsaved. Try again.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh wallpaper" })).toBeDisabled();
    failedUpdate.unmount();

    let finishPins:
      | ((pins: Array<{ id: string; imageUrl: string; title: null }>) => void)
      | undefined;
    mocks.listPinterestPins.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishPins = resolve;
        }),
    );
    const tooFewPins = setup("/settings?page=wallpaper");
    const refreshWallpaper = await screen.findByRole("button", { name: "Refresh wallpaper" });
    expect(refreshWallpaper).toBeDisabled();
    await waitFor(() => expect(finishPins).toBeDefined());
    finishPins?.([
      { id: "pin-1", imageUrl: "https://example.com/1.jpg", title: null },
      { id: "pin-2", imageUrl: "https://example.com/2.jpg", title: null },
      { id: "pin-3", imageUrl: "https://example.com/3.jpg", title: null },
    ]);
    await within(tooFewPins.container).findByAltText("Wallpaper rendered for your display");
    await waitFor(() => {
      expect(refreshWallpaper).toBeInTheDocument();
      expect(refreshWallpaper).toBeEnabled();
    });
    tooFewPins.unmount();
  }, 10_000);

  it.each([
    ["string", "Desktop wallpaper failed"],
    ["Error", new Error("Desktop wallpaper failed")],
  ])(
    "settles the current wallpaper apply %s rejection before teardown",
    async (_kind, failure) => {
      mocks.isTauri.mockReturnValue(true);
      const settings = {
        backgroundColor: "#ffffff",
        backgroundMode: "white",
        boardUrl: "https://www.pinterest.com/",
        cornerRadius: 0,
        enabled: false,
        frameSpacing: 16,
        lastAppliedAt: null,
        layout: "grid",
        mosaicFit: "preserve",
        paddingBottom: 16,
        paddingEnd: 16,
        paddingLinked: true,
        paddingStart: 16,
        paddingTop: 16,
        rotationDegrees: 0,
        tileSize: 64,
      };
      let finishSettings: ((value: typeof settings) => void) | undefined;
      const settingsRead = new Promise<typeof settings>((resolve) => {
        finishSettings = resolve;
      });
      mocks.getPinterestWallpaperSettings.mockReturnValue(settingsRead);
      const pins = [
        { id: "pin-1", imageUrl: "https://example.com/1.jpg", title: null },
        { id: "pin-2", imageUrl: "https://example.com/2.jpg", title: null },
        { id: "pin-3", imageUrl: "https://example.com/3.jpg", title: null },
        { id: "pin-4", imageUrl: "https://example.com/4.jpg", title: null },
      ];
      let finishPins: ((value: typeof pins) => void) | undefined;
      const pinsRead = new Promise<typeof pins>((resolve) => {
        finishPins = resolve;
      });
      mocks.listPinterestPins.mockReturnValue(pinsRead);
      let finishPreview: ((image: string) => void) | undefined;
      const preview = new Promise<string>((resolve) => {
        finishPreview = resolve;
      });
      let rejectApply: ((error: unknown) => void) | undefined;
      const application = new Promise<string>((_resolve, reject) => {
        rejectApply = reject;
      });
      const originalInvoke = mocks.invoke.getMockImplementation();
      mocks.invoke.mockImplementation((command: string) => {
        if (command === "preview_pinterest_wallpaper") return preview;
        if (command === "apply_pinterest_wallpaper") return application;
        return originalInvoke?.(command);
      });
      const browser = userEvent.setup();
      const view = setup("/settings?page=wallpaper");
      let readinessStage = "settings request";
      try {
        await waitFor(() => expect(mocks.getPinterestWallpaperSettings).toHaveBeenCalledTimes(1));
        readinessStage = "settings handoff";
        await act(async () => {
          finishSettings?.(settings);
          await settingsRead;
        });
        readinessStage = "pins request";
        await waitFor(() =>
          expect(mocks.listPinterestPins).toHaveBeenCalledWith(12, expect.any(String)),
        );
        readinessStage = "pins handoff";
        await act(async () => {
          finishPins?.(pins);
          await pinsRead;
        });
        readinessStage = "native preview request";
        await waitFor(() =>
          expect(mocks.invoke).toHaveBeenCalledWith(
            "preview_pinterest_wallpaper",
            expect.anything(),
          ),
        );
      } catch (error) {
        // Failure-only readiness evidence; never serialize query keys, payloads or errors.
        let diagnostic = '{"captureFailed":true}';
        try {
          const states = (prefix: string) =>
            view.queryClient
              .getQueryCache()
              .findAll({ queryKey: [prefix] })
              .slice(0, 3)
              .map((query) => ({
                status: query.state.status,
                fetchStatus: query.state.fetchStatus,
                isInvalidated: query.state.isInvalidated,
                error: Boolean(query.state.error),
                observed: query.getObserversCount() > 0,
                active: query.isActive(),
              }));
          const countInvocations = (command: string) =>
            Math.min(999, mocks.invoke.mock.calls.filter(([name]) => name === command).length);
          const pinQueries = view.queryClient
            .getQueryCache()
            .findAll({ queryKey: ["pinterest-wallpaper-preview"] })
            .filter(
              (query) => query.getObserversCount() > 0 && query.queryKey[1] === settings.boardUrl,
            );
          const pinData = pinQueries.length === 1 ? pinQueries[0]?.state.data : undefined;
          const previewQueries = view.queryClient
            .getQueryCache()
            .findAll({ queryKey: ["native-wallpaper-preview"] });
          const requestMatchesFixture = (request: unknown) => {
            if (typeof request !== "string") return false;
            try {
              const value = JSON.parse(request);
              return (
                value.boardLabel === "Pinterest" &&
                JSON.stringify(value.imageUrls) ===
                  JSON.stringify(pins.map((pin) => pin.imageUrl)) &&
                (
                  [
                    "backgroundColor",
                    "backgroundMode",
                    "cornerRadius",
                    "frameSpacing",
                    "layout",
                    "mosaicFit",
                    "paddingBottom",
                    "paddingEnd",
                    "paddingStart",
                    "paddingTop",
                    "rotationDegrees",
                    "tileSize",
                  ] as const
                ).every((key) => value[key] === settings[key])
              );
            } catch {
              return false;
            }
          };
          const serialized = JSON.stringify({
            readinessStage,
            settings: states("pinterest-wallpaper"),
            pins: states("pinterest-wallpaper-preview"),
            preview: states("native-wallpaper-preview"),
            environment: states("desktop-preview-environment"),
            previewRequests: previewQueries.slice(0, 3).map((query) => ({
              observed: query.getObserversCount() > 0,
              active: query.isActive(),
              settledRequestMatchesFixture: requestMatchesFixture(query.queryKey[1]),
            })),
            boardReady:
              view.container.querySelector<HTMLInputElement>("#pinterest-board-url")?.value ===
              settings.boardUrl,
            activePinQueries: Math.min(999, pinQueries.length),
            activePinsCount: Array.isArray(pinData) ? Math.min(999, pinData.length) : null,
            activePinsMatchFixture:
              Array.isArray(pinData) && JSON.stringify(pinData) === JSON.stringify(pins),
            activePinError: pinQueries.some((query) => Boolean(query.state.error)),
            tauri: mocks.isTauri.mock.results.at(-1)?.value === true,
            invocations: {
              environment: countInvocations("desktop_preview_environment"),
              preview: countInvocations("preview_pinterest_wallpaper"),
              apply: countInvocations("apply_pinterest_wallpaper"),
            },
          });
          if (serialized.length <= 2048) diagnostic = serialized;
        } catch {
          // Keep the fixed fallback when diagnostic capture itself fails.
        }
        try {
          console.error("wallpaper-readiness-v1", diagnostic);
        } catch {
          // A diagnostic sink failure must not replace the original assertion error.
        }
        throw error;
      }
      const refresh = within(view.container).getByRole("button", { name: "Refresh wallpaper" });
      expect(refresh).toBeDisabled();
      expect(
        mocks.invoke.mock.calls.filter(([command]) => command === "apply_pinterest_wallpaper"),
      ).toEqual([]);
      await act(async () => finishPreview?.("data:image/png;base64,dGVzdA=="));
      await within(view.container).findByAltText("Wallpaper rendered for your display");
      await waitFor(() => expect(refresh).toBeEnabled());
      await browser.click(refresh);
      await browser.click(screen.getByRole("button", { name: "Refresh" }));
      await waitFor(() =>
        expect(mocks.invoke).toHaveBeenCalledWith("apply_pinterest_wallpaper", {
          backgroundColor: "#ffffff",
          backgroundMode: "white",
          boardLabel: "Pinterest",
          cornerRadius: 0,
          imageUrls: [
            "https://example.com/1.jpg",
            "https://example.com/2.jpg",
            "https://example.com/3.jpg",
            "https://example.com/4.jpg",
          ],
          frameSpacing: 16,
          layout: "grid",
          mosaicFit: "preserve",
          paddingBottom: 16,
          paddingEnd: 16,
          paddingStart: 16,
          paddingTop: 16,
          rotationDegrees: 0,
          tileSize: 64,
        }),
      );
      // Desktop/preview invoke history must not stand in for this pending apply's outcome.
      expect(
        within(view.container).getByRole("button", { name: "Refreshing wallpaper" }),
      ).toBeDisabled();
      expect(
        screen.queryByText("Couldn’t refresh the wallpaper. Try again."),
      ).not.toBeInTheDocument();
      await act(async () => rejectApply?.(failure));
      const message = await screen.findByText("Couldn’t refresh the wallpaper. Try again.");
      expect(message.closest("[data-sonner-toast]")).not.toBeNull();
      expect(screen.getAllByText("Couldn’t refresh the wallpaper. Try again.")).toHaveLength(1);
      const editor = view.container.querySelector(".wallpaper-editor");
      expect(editor).toBeInTheDocument();
      expect(editor).not.toHaveTextContent("Couldn’t refresh the wallpaper. Try again.");
      expect(
        mocks.invoke.mock.calls.filter(([command]) => command === "apply_pinterest_wallpaper"),
      ).toHaveLength(1);
      view.unmount();
    },
    10_000,
  );

  it("blocks wallpaper application when native preview decoding fails and allows retry", async () => {
    const errorToast = vi.spyOn(toast, "error");
    mocks.isTauri.mockReturnValue(true);
    mocks.listPinterestPins.mockResolvedValue([
      { id: "one", imageUrl: "https://i.pinimg.com/736x/one.jpg", title: null },
    ]);
    const originalInvoke = mocks.invoke.getMockImplementation();
    let failed = true;
    let rejectPreview: ((reason: unknown) => void) | undefined;
    const previewFailure = new Promise<string>((_resolve, reject) => {
      rejectPreview = reject;
    });
    mocks.invoke.mockImplementation((command: string) => {
      if (command === "preview_pinterest_wallpaper" && failed) return previewFailure;
      return originalInvoke?.(command);
    });
    setup("/settings?page=wallpaper");
    // Separate fixture reads and the 250ms preview debounce from recovery's error transition.
    await waitFor(
      () =>
        expect(mocks.invoke).toHaveBeenCalledWith("preview_pinterest_wallpaper", expect.anything()),
      { timeout: 5_000 },
    );
    await act(async () => rejectPreview?.("Could not decode a Pinterest image"));
    await readRecovery();
    expect(errorToast).not.toHaveBeenCalled();
    const preview = screen.getByRole("region", { name: "Wallpaper preview", hidden: true });
    expect(within(preview).queryByText("Couldn’t render wallpaper.")).not.toBeInTheDocument();
    expect(screen.queryByText(/Preview unavailable/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh wallpaper", hidden: true })).toBeDisabled();
    expect(
      screen.queryByRole("img", { name: "Wallpaper rendered for your display" }),
    ).not.toBeInTheDocument();
    expect(mocks.recordPinterestWallpaperApplied).not.toHaveBeenCalled();
    failed = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Refresh wallpaper", hidden: true })).toBeEnabled(),
    );
    expect(
      screen.getByRole("img", { name: "Wallpaper rendered for your display" }),
    ).toHaveAttribute("src", "data:image/png;base64,dGVzdA==");
  });

  it("does not reapply today's scheduled Pinterest wallpaper", async () => {
    mocks.isTauri.mockReturnValue(true);
    mocks.getPinterestWallpaperSettings.mockResolvedValue({
      backgroundColor: "#ffffff",
      backgroundMode: "white",
      boardUrl: "https://www.pinterest.com/example/board/",
      cornerRadius: 0,
      enabled: true,
      frameSpacing: 16,
      lastAppliedAt: new Date().toISOString(),
      layout: "grid",
      mosaicFit: "preserve",
      paddingBottom: 16,
      paddingEnd: 16,
      paddingLinked: true,
      paddingStart: 16,
      paddingTop: 16,
      rotationDegrees: 0,
      tileSize: 64,
    });
    setup("/settings?page=wallpaper");

    await waitFor(() =>
      expect(screen.getByLabelText("Public board URL")).toHaveValue(
        "https://www.pinterest.com/example/board/",
      ),
    );
    expect(mocks.invoke).not.toHaveBeenCalledWith("apply_pinterest_wallpaper", expect.anything());
  });

  it("retains failed wallpaper fields when a later queued edit saves", async () => {
    mocks.isTauri.mockReturnValue(true);
    let saved = await mocks.getPinterestWallpaperSettings();
    mocks.getPinterestWallpaperSettings.mockImplementation(async () => saved);
    let rejectFirst: ((error: Error) => void) | undefined;
    mocks.updatePinterestWallpaperSettings
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectFirst = reject;
          }),
      )
      .mockImplementation(async (input) => {
        saved = { ...saved, ...input };
        return saved;
      });
    const browser = userEvent.setup();
    setup("/settings?page=wallpaper");
    await browser.click(await screen.findByRole("radio", { name: "Overlapping stack" }));
    await waitFor(() => expect(rejectFirst).toBeDefined());
    await browser.click(screen.getByRole("radio", { name: "Fill the rectangular frame" }));
    await act(async () => rejectFirst?.(new Error("Offline")));
    await waitFor(() => expect(saved).toMatchObject({ layout: "stack", mosaicFit: "fill" }));
    expect(screen.getByRole("radio", { name: "Overlapping stack" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Fill the rectangular frame" })).toBeChecked();
    expect(mocks.updatePinterestWallpaperSettings).toHaveBeenLastCalledWith({
      layout: "stack",
      mosaicFit: "fill",
    });
  });

  it("refreshes the wallpaper preview for the new local planning day", async () => {
    mocks.isTauri.mockReturnValue(true);
    vi.useFakeTimers({ toFake: ["Date"] });
    const beforeMidnight = new Date("2026-10-11T23:59:59.900");
    vi.setSystemTime(beforeMidnight);
    const view = setup("/settings?page=wallpaper");
    try {
      await waitFor(() => expect(mocks.listPinterestPins).toHaveBeenCalledWith(12, "2026-10-11"));
      vi.setSystemTime(new Date("2026-10-12T00:00:00"));
      await waitFor(() => expect(mocks.listPinterestPins).toHaveBeenCalledWith(12, "2026-10-12"));
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });

  it("previews, tunes, and applies a Pinterest desktop wallpaper", async () => {
    mocks.isTauri.mockReturnValue(true);
    let settings = {
      backgroundColor: "#ffffff",
      backgroundMode: "white" as const,
      boardUrl: "https://www.pinterest.com/example/mindset/",
      cornerRadius: 0,
      enabled: false,
      frameSpacing: 16,
      lastAppliedAt: "2026-07-10T12:00:00.000Z",
      layout: "grid" as const,
      mosaicFit: "preserve" as const,
      paddingBottom: 16,
      paddingEnd: 16,
      paddingLinked: true,
      paddingStart: 16,
      paddingTop: 16,
      rotationDegrees: 0,
      tileSize: 64,
    };
    const pins = Array.from({ length: 5 }, (_, index) => ({
      id: `pin-${index}`,
      imageUrl: `https://i.pinimg.com/736x/example-${index}.jpg`,
      title: null,
    }));
    mocks.getPinterestWallpaperSettings.mockImplementation(async () => settings);
    mocks.updatePinterestWallpaperSettings.mockImplementation(async (input) => {
      settings = { ...settings, ...input };
      return settings;
    });
    mocks.listPinterestPins.mockResolvedValue(pins);
    const browser = userEvent.setup();
    setup("/settings?page=wallpaper");

    const boardUrl = await screen.findByLabelText("Public board URL");
    fireEvent.blur(boardUrl);
    expect(mocks.updatePinterestWallpaperSettings).not.toHaveBeenCalled();
    fireEvent.change(boardUrl, { target: { value: "not a URL" } });
    fireEvent.blur(boardUrl);
    expect(boardUrl).not.toHaveAttribute("aria-invalid", "true");
    expect(mocks.updatePinterestWallpaperSettings).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Save board" }));
    expect(boardUrl).toHaveAttribute("aria-invalid", "true");
    expect(mocks.updatePinterestWallpaperSettings).not.toHaveBeenCalled();
    fireEvent.change(boardUrl, {
      target: { value: "https://www.pinterest.com/example/new-board/" },
    });
    await browser.click(screen.getByRole("button", { name: "Save board" }));
    await waitFor(() =>
      expect(mocks.updatePinterestWallpaperSettings).toHaveBeenCalledWith(
        expect.objectContaining({ boardUrl: expect.any(String) }),
        expect.anything(),
      ),
    );

    expect(screen.getAllByRole("slider").length).toBeGreaterThan(0);
    await browser.click(screen.getByRole("radio", { name: "Overlapping stack" }));
    await browser.click(screen.getByRole("radio", { name: "Tiled grid" }));
    await browser.click(screen.getByRole("radio", { name: "Fill the rectangular frame" }));
    await browser.click(screen.getByRole("radio", { name: "Color-matched backdrop" }));
    await browser.click(screen.getByRole("radio", { name: "Daily random backdrop" }));
    await browser.click(screen.getByRole("radio", { name: "Custom backdrop" }));
    const color = await screen.findByLabelText("Custom backdrop color");
    fireEvent.change(color, { target: { value: "#123456" } });
    fireEvent.blur(color);

    const size = screen.getByRole("slider", { name: "Image size" });
    const initialSize = size.getAttribute("aria-valuenow");
    size.focus();
    await browser.keyboard("{ArrowRight}");
    await waitFor(() => expect(size).not.toHaveAttribute("aria-valuenow", initialSize));
    await browser.keyboard("{ArrowLeft}");
    await waitFor(() => expect(size).toHaveAttribute("aria-valuenow", initialSize));

    for (const slider of screen.getAllByRole("slider")) {
      slider.focus();
      await browser.keyboard("{ArrowRight}");
    }

    await browser.click(screen.getByRole("switch", { name: "Link edge padding" }));
    for (const slider of screen.getAllByRole("slider").slice(-4)) {
      slider.focus();
      await browser.keyboard("{ArrowRight}");
    }
    await browser.click(screen.getByRole("switch", { name: "Link edge padding" }));
    await browser.click(screen.getByRole("switch", { name: "Show desktop safe areas" }));

    await waitFor(() =>
      expect(
        screen.getByRole("img", { name: "Wallpaper rendered for your display" }),
      ).toHaveAttribute("src", "data:image/png;base64,dGVzdA=="),
    );
    expect(mocks.invoke).toHaveBeenCalledWith(
      "preview_pinterest_wallpaper",
      expect.objectContaining({
        request: expect.objectContaining({ imageUrls: pins.map((pin) => pin.imageUrl) }),
      }),
    );

    await browser.keyboard("{Escape}");
    await browser.click(screen.getByRole("switch", { name: "Refresh every day" }));
    await waitFor(() =>
      expect(mocks.updatePinterestWallpaperSettings).toHaveBeenCalledWith({ enabled: true }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Refresh wallpaper" })).toBeEnabled(),
    );
    await browser.click(screen.getByRole("button", { name: "Refresh wallpaper" }));
    expect(mocks.recordPinterestWallpaperApplied).not.toHaveBeenCalled();
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    expect(mocks.recordPinterestWallpaperApplied).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Refresh wallpaper" })).toBeEnabled(),
    );
    await browser.click(screen.getByRole("button", { name: "Refresh wallpaper" }));
    await browser.click(screen.getByRole("button", { name: "Refresh" }));
    await waitFor(() => expect(mocks.recordPinterestWallpaperApplied).toHaveBeenCalled());
    expect(mocks.invoke).toHaveBeenCalledWith(
      "apply_pinterest_wallpaper",
      expect.objectContaining({
        boardLabel: "New Board",
        imageUrls: pins.map((pin) => pin.imageUrl),
      }),
    );
  }, 10_000);

  it("verifies, displays, and disconnects agent texting", async () => {
    mocks.getTextingConnection
      .mockResolvedValueOnce({
        consentEpoch: 0,
        country: null,
        id: null,
        maskedPhoneNumber: null,
        providerReady: true,
        senderPhoneNumber: "+18885550100",
        state: null,
        verifiedAt: null,
      })
      .mockResolvedValue({
        consentEpoch: 1,
        country: "US",
        id,
        maskedPhoneNumber: "••• ••• 0123",
        providerReady: true,
        senderPhoneNumber: "+18885550100",
        state: "active",
        verifiedAt: now,
      });
    const browser = userEvent.setup();
    setup("/settings?page=texting");
    expect(
      await screen.findByRole("heading", { name: "Optional SMS", level: 2 }),
    ).toBeInTheDocument();
    await browser.click(await screen.findByRole("button", { name: "Edit Phone" }));
    await browser.click(screen.getByRole("button", { name: "Country" }));
    await browser.click(screen.getByRole("menuitemradio", { name: "United States" }));
    await browser.type(screen.getByRole("textbox", { name: "Phone" }), "+1 212 555 0123");
    await browser.click(screen.getByRole("switch", { name: "Allow agent text messages" }));
    await browser.click(screen.getByRole("button", { name: "Send verification code" }));
    await browser.type(await screen.findByLabelText("Verification code"), "123456");
    await browser.click(screen.getByRole("button", { name: "Verify and connect" }));
    expect(await screen.findByText(/Connected/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Phone" })).toHaveTextContent("0123");
    await browser.click(screen.getByRole("button", { name: "Disconnect number" }));
    await waitFor(() => expect(mocks.disconnectTexting).toHaveBeenCalled());
  });
  it("keeps the mobile account session after logout fails and resets it after a successful retry", async () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: true,
        media: "(max-width: 900px)",
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      }),
    });
    mocks.isTauri.mockReturnValue(true);
    mocks.logout.mockRejectedValueOnce(new Error("private logout failure"));
    const browser = userEvent.setup();
    const view = setup("/settings?page=goals");
    const resetQueries = vi.spyOn(view.queryClient, "resetQueries");
    await screen.findByRole("heading", { name: "Goals" });
    const session = view.queryClient.getQueryData(["me"]);
    expect(session).toBeDefined();

    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace sections" })).getByRole("link", {
        name: "account",
      }),
    );
    fireEvent.click(screen.getByRole("link", { name: "Security & Access" }));
    await browser.click(await screen.findByRole("button", { name: "Log out" }));
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Log out" }),
    );

    expect(await screen.findByText("Couldn’t log out. Try again.")).toBeInTheDocument();
    expect(mocks.logout).toHaveBeenCalledTimes(1);
    expect(resetQueries).not.toHaveBeenCalled();
    expect(view.queryClient.getQueryData(["me"])).toEqual(session);
    expect(view.location.value).toBe("/settings?page=security");
    expect(screen.queryByRole("heading", { name: "Login" })).not.toBeInTheDocument();
    expect(screen.queryByText("private logout failure")).not.toBeInTheDocument();

    mocks.logout.mockImplementationOnce(async () => {
      mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    });
    await browser.click(screen.getByRole("button", { name: "Log out" }));
    await browser.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Log out" }),
    );

    expect(await screen.findByRole("heading", { name: "Login" })).toBeInTheDocument();
    expect(mocks.logout).toHaveBeenCalledTimes(2);
    expect(resetQueries).toHaveBeenCalledOnce();
    expect(
      screen.queryByRole("navigation", { name: "Workspace sections" }),
    ).not.toBeInTheDocument();
  });
  it.each([
    "login",
    "recovery",
  ] as const)("explains domain-invalid email on the %s form and clears the correction after editing", async (mode) => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    const browser = userEvent.setup();
    setup();
    await screen.findByRole("heading", { name: "Login" });
    if (mode === "recovery") {
      await browser.click(screen.getByRole("button", { name: "Forgot?" }));
      mocks.requestPasswordReset.mockRejectedValueOnce(new Error("private recovery error"));
    } else {
      await browser.type(screen.getByLabelText("Password"), "LocalTestOnly123!");
    }
    const email = screen.getByLabelText("Email");
    await browser.type(email, "sam@localhost");
    expect((email as HTMLInputElement).validity.valid).toBe(true);
    const submit = screen.getByRole("button", {
      name: mode === "login" ? "Log in" : "Send reset link",
    });
    await browser.click(submit);
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAccessibleDescription(
      "Enter an email address in the format name@example.com.",
    );
    expect(email).toHaveFocus();
    expect(mocks.login).not.toHaveBeenCalled();
    expect(mocks.requestPasswordReset).not.toHaveBeenCalled();

    await browser.clear(email);
    await browser.type(email, "sam@example.com");
    expect(email).not.toHaveAttribute("aria-invalid", "true");
    await browser.click(submit);
    if (mode === "recovery") {
      expect(
        await screen.findByText(/Couldn’t confirm whether we could send a password reset link/),
      ).toBeInTheDocument();
      expect(email).toHaveValue("sam@example.com");
      expect(screen.queryByText("private recovery error")).not.toBeInTheDocument();
      await browser.click(submit);
      await findToast(/password-reset link is on its way/);
      expectNoInlineResult(/password-reset link is on its way/);
      expect(mocks.requestPasswordReset).toHaveBeenCalledTimes(2);
    } else {
      await waitFor(() =>
        expect(mocks.login).toHaveBeenCalledWith({
          email: "sam@example.com",
          password: "LocalTestOnly123!",
        }),
      );
    }
  });

  it("corrects registration name and password fields before preserving a failed account creation for retry", async () => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    mocks.register
      .mockRejectedValueOnce(new Error("private registration error"))
      .mockResolvedValue(user);
    const browser = userEvent.setup();
    setup();
    await browser.click(
      await screen.findByRole("button", { name: "Have an invite? Create an account" }),
    );
    await browser.type(screen.getByLabelText("Invite code"), "ABCD2345");
    const name = screen.getByLabelText("Name");
    await browser.type(name, "   ");
    await screen.findByText("Invitation accepted.");
    await browser.type(screen.getByLabelText("Email"), "sam@example.com");
    const password = screen.getByLabelText("Password");
    const confirmation = screen.getByLabelText("Confirm password");
    await browser.type(password, "weak");
    await browser.type(confirmation, "DifferentStrong123!");
    await browser.click(screen.getByRole("button", { name: "Create account" }));

    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveAccessibleDescription("Enter your name.");
    expect(password).toHaveAttribute("aria-invalid", "true");
    expect(password).toHaveAccessibleDescription("Meet each password requirement shown below.");
    expect(confirmation).toHaveAttribute("aria-invalid", "true");
    expect(confirmation).toHaveAccessibleDescription("Passwords must match.");
    expect(mocks.register).not.toHaveBeenCalled();

    await browser.clear(name);
    await browser.type(name, "Sam Rivera");
    await browser.clear(password);
    await browser.type(password, "LocalTestOnly123!");
    await browser.clear(confirmation);
    await browser.type(confirmation, "LocalTestOnly123!");
    expect(name).not.toHaveAttribute("aria-invalid", "true");
    expect(password).not.toHaveAttribute("aria-invalid", "true");
    expect(confirmation).not.toHaveAttribute("aria-invalid", "true");
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    expect(
      await screen.findByText(/Couldn’t confirm whether we could create your account/),
    ).toBeInTheDocument();
    expect(name).toHaveValue("Sam Rivera");
    expect(password).toHaveValue("LocalTestOnly123!");
    expect(screen.queryByText("private registration error")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    expect(mocks.register).toHaveBeenCalledTimes(2);
  });

  it("corrects weak and mismatched reset passwords without submitting an invalid reset", async () => {
    window.history.replaceState({}, "", "/?resetPassword=reset-token");
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    const browser = userEvent.setup();
    setup("/?resetPassword=reset-token");
    const password = await screen.findByLabelText("New password");
    const confirmation = screen.getByLabelText("Confirm password");
    await browser.type(password, "weak");
    await browser.type(confirmation, "DifferentStrong123!");
    await browser.click(screen.getByRole("button", { name: "Reset password" }));
    expect(password).toHaveAccessibleDescription("Meet each password requirement shown below.");
    expect(confirmation).toHaveAccessibleDescription("Passwords must match.");
    expect(mocks.resetPassword).not.toHaveBeenCalled();

    await browser.clear(password);
    await browser.type(password, "LocalTestOnly123!");
    await browser.clear(confirmation);
    await browser.type(confirmation, "LocalTestOnly123!");
    expect(password).not.toHaveAttribute("aria-invalid", "true");
    expect(confirmation).not.toHaveAttribute("aria-invalid", "true");
    await browser.click(screen.getByRole("button", { name: "Reset password" }));
    await findToast("Password reset");
    expectNoInlineResult(/password has been reset/);
    expect(mocks.resetPassword).toHaveBeenCalledOnce();
    window.history.replaceState({}, "", "/");
  });
});
