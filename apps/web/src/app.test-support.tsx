// Shared setup for the app.part-*.test.tsx suites: module mocks, fixtures, helpers and the
// per-test hooks. Each part imports it first, so its mocks and hooks apply to that file.
import { toast } from "sonner";
import "@testing-library/jest-dom/vitest";
import { ApiClientError } from "@personal-os/api-client";
import {
  type CalendarStatus,
  type FinanceBudgetVersion,
  getDefaultWorkspacePreferences,
  getFinanceBudgetApprovalReadiness,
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
import { App } from "./app.js";
import { type ExpoWorkspace, ExpoWorkspaceContext } from "./components/expo-workspace.js";
import type { Icon } from "./components/icons.js";
import { MotionProvider } from "./components/motion-provider.js";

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
  getActiveReminderPreferences: vi.fn(),
  updateWorkspaceSettings: vi.fn(),
  getTodayGlance: vi.fn(),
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
  getLatestFinanceAccountRepair: vi.fn(),
  applyFinanceAccountRepair: vi.fn(),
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
  listRecoverableFinanceConnections: vi.fn(async () => []),
  previewFinanceImport: vi.fn(),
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
  invitationDetails: vi.fn(),
  startInvitationPhoneVerification: vi.fn(),
  checkTextingVerification: vi.fn(),
}));

vi.mock("@tauri-apps/api/event", () => ({ listen: mocks.listen }));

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
  mocks.getActiveReminderPreferences.mockResolvedValue({
    defaultActiveReminder: false,
    defaultTaskActiveReminder: false,
    defaultReminderActiveReminder: true,
    revision: 1,
  });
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
  mocks.getLatestFinanceAccountRepair.mockResolvedValue(null);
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
  mocks.invitationDetails.mockResolvedValue({ valid: true });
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
  // Complete enough for the Spending page too, which stays mounted while navigation settles.
  mocks.getFinanceSpending.mockResolvedValue({
    snapshot: {
      netCents: 4250,
      coverage: "complete",
      scope: { from: "2026-07-01", through: "2026-07-31" },
      bins: [],
      contributions: [],
      qualifications: [],
    },
    accounts: [],
    groups: [],
    excludedUncategorizedCents: 0,
    currency: { unsupported: [] },
    source: { freshness: "current", reasons: [] },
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
  mocks.getPlaidLinkToken.mockResolvedValue({ linkToken: "link-token", intentId: "test-intent" });
  mocks.previewFinanceImport.mockResolvedValue({
    importable: 1,
    duplicates: 0,
    unsupported: 0,
    ambiguous: 0,
    revision: "a".repeat(64),
  });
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
  mocks.getTodayGlance.mockResolvedValue({ agentConnected: false, needsYou: [] });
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

function macWindow(path: string) {
  const postMessage = vi.fn(async ({ workspaces }: { workspaces: string[] }) =>
    workspaces.indexOf("calendar"),
  );
  vi.stubGlobal("webkit", { messageHandlers: { nohmiGlass: { postMessage } } });
  const view = setup(path);
  return {
    ...view,
    postMessage,
    command: (detail: string) =>
      act(() => {
        window.dispatchEvent(new CustomEvent("nohmi-command", { detail }));
      }),
  };
}

export {
  allDayEvent,
  calendar,
  capacity,
  completedReminder,
  completeFinancePlan,
  configureFinanceWorkspace,
  defaults,
  dragDataTransfer,
  dragLeaveCalendarEvent,
  dragOverCalendarEvent,
  dropCalendarEvent,
  event,
  expectNoInlineResult,
  fakeAppleAppPassword,
  financeEnvelope,
  findSettingsLink,
  findToast,
  googleCalendar,
  iconMarkup,
  id,
  inboxTaskList,
  latestTaskPageRequest,
  launchTaskProject,
  macWindow,
  mailbox,
  mailThread,
  mocks,
  now,
  nullColorCalendar,
  openTaskContainer,
  openTaskCreation,
  overdueReminder,
  personalOsSetupFixture,
  readRecovery,
  recoverRead,
  reminder,
  secondId,
  secondMailThread,
  setup,
  task,
  thirdId,
  user,
  workTaskList,
};
