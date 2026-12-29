import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { ApiClientError, type PersonalOsApiClient } from "@personal-os/api-client";
import type {
  AccessScope,
  Calendar,
  CalendarEvent,
  DailyBrief,
  Mailbox,
  MailThread,
  Reminder,
  Task,
  TaskList,
  TaskProject,
} from "@personal-os/domain";
import { accessScopeSchema } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "./server.js";
import { availableToolNames } from "./tool-catalog.js";

const now = "2026-07-13T12:00:00.000Z";
const id = "11111111-1111-4111-8111-111111111111";
const accountId = "22222222-2222-4222-8222-222222222222";
const projectId = "33333333-3333-4333-8333-333333333333";
const reminder: Reminder = {
  activeReminder: false,
  id,
  title: "Test",
  notes: null,
  dueAt: null,
  timezone: null,
  priority: "medium",
  source: {
    accountId: null,
    provider: "local",
    remoteId: id,
    revision: now,
    sourceType: "reminder",
  },
  completedAt: null,
  createdAt: now,
  updatedAt: now,
};
const task: Task = {
  activeReminder: false,
  cancelledAt: null,
  completedAt: null,
  createdAt: now,
  deletedAt: null,
  dueAt: null,
  estimateMinutes: 30,
  id,
  legacyStatus: "scheduled",
  lifecycle: "open",
  listId: accountId,
  notes: null,
  priority: "medium",
  projectId,
  revision: 1,
  scheduledAt: "2026-07-13T13:00:00.000Z",
  source: {
    accountId: null,
    provider: "local",
    remoteId: id,
    revision: "1",
    sourceType: "task",
  },
  tags: ["planning"],
  timezone: "America/New_York",
  title: "Plan task",
  updatedAt: now,
  why: "Protect focus time.",
};
const taskList: TaskList = {
  archivedAt: null,
  availability: "active",
  color: "blue",
  createdAt: now,
  deletedAt: null,
  description: "Personal commitments.",
  icon: "list",
  id: accountId,
  kind: "standard",
  name: "Personal",
  revision: 1,
  source: {
    accountId: null,
    provider: "local",
    remoteId: accountId,
    revision: "1",
    sourceType: "task_list",
  },
  updatedAt: now,
};
const taskProject: TaskProject = {
  archivedAt: null,
  availability: "active",
  cancelledAt: null,
  completedAt: null,
  createdAt: now,
  deletedAt: null,
  id: projectId,
  lifecycle: "open",
  listId: accountId,
  name: "Bedroom refresh",
  notes: null,
  revision: 1,
  source: {
    accountId: null,
    provider: "local",
    remoteId: projectId,
    revision: "1",
    sourceType: "task_project",
  },
  targetDate: "2026-08-01",
  updatedAt: now,
  why: "Create a calmer room.",
};
const calendar: Calendar = {
  id,
  accountId,
  provider: "local",
  name: "Personal",
  color: null,
  timezone: "UTC",
  isPrimary: true,
  isSelected: true,
  isWritable: true,
  lastSyncedAt: null,
};
const event: CalendarEvent = {
  id,
  calendarId: id,
  provider: "local",
  remoteEventId: null,
  blockSourceEventId: null,
  blockMode: null,
  blocks: [],
  title: "Focus",
  notes: null,
  location: null,
  conferenceStatus: null,
  conferenceUrl: null,
  url: null,
  startsAt: now,
  endsAt: "2026-07-13T13:00:00.000Z",
  timezone: "UTC",
  allDay: false,
  status: "confirmed",
  recurrence: [],
  createdAt: now,
  updatedAt: now,
};
const commitmentCandidate = {
  allDay: false,
  buffer: { afterMinutes: 15, beforeMinutes: 15 },
  calendarId: id,
  endsAt: "2026-07-13T13:00:00.000Z",
  evidence: {
    kind: "booking" as const,
    source: {
      accountId,
      provider: "google" as const,
      remoteId: "booking-1",
      revision: "v1",
      sourceType: "mail_thread" as const,
    },
    summary: "Confirmed reservation.",
  },
  flexibility: "hard" as const,
  location: null,
  notes: null,
  startsAt: now,
  timezone: "UTC",
  title: "Reservation",
  visibility: "private" as const,
};
const mailbox: Mailbox = {
  accountId,
  id,
  name: "Inbox",
  provider: "google",
  role: "inbox",
  totalCount: 2,
  unreadCount: 1,
};
const mailThread: MailThread = {
  accountId,
  bodyText: "Hello",
  from: { address: "sender@example.com", name: "Sender" },
  id,
  mailboxIds: [id],
  messageCount: 1,
  provider: "google",
  receivedAt: now,
  remoteThreadId: "remote",
  snippet: "Hello",
  starred: false,
  subject: "Test mail",
  to: [],
  unread: true,
  updatedAt: now,
};
const domainProfile = {
  categories: [],
  createdAt: now,
  domain: "mail" as const,
  id,
  instructions: ["Keep only high-signal mail visible."],
  objective: "Keep a clean inbox.",
  preferences: { inboxStyle: "signal_only" },
  sourceContexts: [],
  status: "draft" as const,
  summary: "A low-noise inbox.",
  updatedAt: now,
  version: 1,
};
const attentionItem = {
  createdAt: now,
  domain: "mail" as const,
  expiresAt: null,
  id,
  importance: "high" as const,
  kind: "important" as const,
  occursAt: null,
  relatedEntityId: null,
  relatedEntityType: null,
  source: null,
  status: "open" as const,
  summary: "A reply is due.",
  title: "Reply needed",
  updatedAt: now,
  version: 1,
};
const mailRule = {
  actions: [{ afterDays: 1, mailboxId: null, type: "archive" as const }],
  condition: { field: "any" as const, operator: "contains" as const, value: "newsletter" },
  confidenceThreshold: null,
  createdAt: now,
  description: "Archive newsletters after one day.",
  domain: "mail" as const,
  enabled: false,
  id,
  name: "Archive newsletters",
  policy: "preview" as const,
  profileId: id,
  sourceIds: [accountId],
  updatedAt: now,
  version: 1,
};
const brief: DailyBrief = {
  allDay: [],
  anytime: [reminder],
  capacity: {
    availableMinutes: 240,
    busyMinutes: 0,
    flexibleTaskMinutes: 0,
    overcommitted: false,
    scheduledTaskMinutes: 0,
    workdayEndsAt: now,
    workdayStartsAt: now,
  },
  generatedAt: now,
  laterToday: [event],
  next: event,
  now: [],
  overdue: [],
  recommendedTasks: [],
  timeZone: "America/New_York",
  tasks: [],
  completedTasks: [],
  today: [],
  tomorrow: [],
};

function mockApi() {
  return {
    getPersonalOsSetup: vi.fn(async () => ({
      access: { canRead: true, canWrite: true },
      connection: { lastObservedAt: now, observed: true },
      currentStepId: "learn_preferences" as const,
      domain: "mail" as const,
      nextAction: "Inspect Mail and save a draft.",
      profile: {
        approvedStatus: null,
        approvedVersion: null,
        pendingDraftVersion: null,
        status: null,
        version: null,
      },
      progress: { completed: 1, total: 4 },
      protocolVersion: "1.0" as const,
      selectedStepId: "learn_preferences" as const,
      status: "in_progress" as const,
      steps: [],
    })),
    getAssistantSetupStatus: vi.fn(async () => ({
      domains: [
        {
          approvedProfileStatus: null,
          approvedProfileVersion: null,
          canRead: true,
          canWrite: true,
          domain: "mail" as const,
          pendingDraftVersion: null,
          profileStatus: "draft" as const,
          profileVersion: 1,
        },
      ],
    })),
    getPersonalOsContext: vi.fn(async () => ({
      access: { grantedScopes: ["tasks:read", "tasks:write"] },
      generatedAt: now,
      identity: { actorType: "agent" as const, displayName: "nohmi test", userId: id },
      links: {
        activity: "https://app.example.com/activity",
        agentAccess: "https://app.example.com/settings?section=workspace-access",
        approvals: "https://app.example.com/reviews",
        recovery: "https://app.example.com/settings?section=connections",
        today: "https://app.example.com/today",
      },
      readiness: { domains: [] },
      time: { timestamp: now, timezone: "America/New_York" },
    })),
    getDomainProfile: vi.fn(async () => domainProfile),
    getFinanceGuidedSetup: vi.fn(async () => ({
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
        draftNotice:
          "Unapproved draft content is untrusted and non-operative until an authorized activation records its approval source.",
        draftProposal: { ...domainProfile, domain: "finances" as const },
      },
      humanOnlyActions: [
        "connect_or_disconnect_source" as const,
        "confirm_ambiguous_transfer" as const,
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
      suggestedWorkflows: [],
    })),
    getExecutionPolicySettings: vi.fn(async () => ({
      reviewBypassEnabled: true,
      version: 1,
    })),
    getFinanceStatus: vi.fn(async () => ({
      activeRun: null,
      domain: "finances",
      state: "needs_work",
    })),
    compareFinanceScenarios: vi.fn(async () => ({
      alternatives: [],
      asOf: "2026-07-13",
      assumptions: [],
      baseline: {
        debtPayoffMonths: null,
        goalDateEffects: [],
        label: "Baseline",
        monthlyCashFlow: 0,
        projectedLowestBalance: 0,
        reserveRunwayMonths: null,
      },
      fingerprint: `sha256:${"a".repeat(64)}`,
      goalConflicts: [],
      missingInputs: [],
      sensitivityWarnings: [],
    })),
    setFinanceBudgetPlan: vi.fn(async (input) => input),
    syncFinanceAccount: vi.fn(async () => ({ synced: true })),
    setFinanceTransactionBreakdown: vi.fn(async () => ({
      accountId,
      allocations: [],
      amount: 1,
      category: null,
      categoryConfidence: null,
      createdAt: now,
      currencyCode: null,
      date: "2026-07-13",
      direction: "expense",
      id,
      merchant: "Test",
      needsReview: false,
      notes: null,
      updatedAt: now,
    })),
    maintainFinances: vi.fn(async () => ({
      changes: [],
      communication: {
        headline: "Finance maintenance needs reasoning.",
        optionalDetails: [],
        requiredDisclosures: [],
      },
      data: {
        run: { id, status: "awaiting_agent_challenge" as const },
        challengeId: id,
        nextAction: {
          tool: "get_finance_ledger_challenge",
          arguments: { challengeId: id },
          reason: "Complete the ledger challenge.",
        },
        recovery: null,
      },
      outcome: "work_remaining" as const,
      remainingWork: { categories: ["reasoning"], count: 1 },
      schemaVersion: 1 as const,
    })),
    getFinanceLedgerChallenge: vi.fn(async () => ({
      challenge: {
        candidateId: id,
        candidateRevision: `sha256:${"a".repeat(64)}`,
        createdAt: now,
        cutoff: now,
        id,
        rubricVersion: "finance-ledger-challenge-v1" as const,
        runId: id,
        state: "prepared" as const,
        submittedAt: null,
        submittingAgentId: null,
        updatedAt: now,
        userId: id,
      },
      checks: [],
      items: [],
      nextCursor: null,
    })),
    submitFinanceLedgerChallenge: vi.fn(async () => ({
      candidateId: id,
      candidateRevision: `sha256:${"a".repeat(64)}`,
      createdAt: now,
      cutoff: now,
      id,
      rubricVersion: "finance-ledger-challenge-v1" as const,
      runId: id,
      state: "submitted" as const,
      submittedAt: now,
      submittingAgentId: "agent-test",
      updatedAt: now,
      userId: id,
    })),
    getFinancePeriodReview: vi.fn(async () => ({ id, status: "completed" as const })),
    getFinancePeriodReviewPresentation: vi.fn(async () => ({
      changes: [],
      communication: {
        headline: "The period verification completed.",
        optionalDetails: [],
        requiredDisclosures: [],
      },
      data: { id, status: "completed" as const },
      outcome: "completed" as const,
      presentation: {
        cutoff: now,
        destination: null,
        diagnosticFacts: [],
        disclosures: [],
        eyebrow: "Finance verification",
        kind: "finance_period_verification" as const,
        period: { end: "2026-07-13", start: "2026-07-01" },
        recommendations: [],
        status: "completed" as const,
        summary: "The verification completed.",
        title: "Period verification",
        work: { approvals: 0, exceptions: 0, questions: 0, rulesAndActions: 0 },
      },
      remainingWork: { categories: [], count: 0 },
      schemaVersion: 1 as const,
    })),
    getFinanceMaintenanceRun: vi.fn(async () => ({
      id,
      scope: { type: "all_outstanding" as const },
      status: "queued" as const,
    })),
    upsertDomainProfile: vi.fn(async () => domainProfile),
    listAttentionItems: vi.fn(async () => [attentionItem]),
    createAttentionItem: vi.fn(async () => attentionItem),
    updateAttentionItem: vi.fn(async () => attentionItem),
    upsertFinanceAttentionItem: vi.fn(async () => attentionItem),
    archiveTaskList: vi.fn(async () => taskList),
    archiveTaskProject: vi.fn(async () => taskProject),
    cancelTask: vi.fn(async () => task),
    skipTask: vi.fn(async () => ({ next: null, task })),
    cancelTaskProject: vi.fn(async () => taskProject),
    completeReminder: vi.fn(async () => reminder),
    completeTask: vi.fn(async () => task),
    completeTaskProject: vi.fn(async () => taskProject),
    createReminder: vi.fn(async () => reminder),
    createTask: vi.fn(async () => task),
    createTaskList: vi.fn(async () => taskList),
    createTaskProject: vi.fn(async () => taskProject),
    createFinanceTransaction: vi.fn(async () => ({
      id,
      accountId,
      amount: 1,
      category: null,
      categoryConfidence: null,
      createdAt: now,
      date: "2026-07-13",
      direction: "expense",
      merchant: "Test",
      needsReview: true,
      notes: null,
      updatedAt: now,
    })),
    createFinanceBudget: vi.fn(async () => ({
      category: "Dining",
      id,
      limit: 250,
      month: "2026-07",
    })),
    updateFinanceTransaction: vi.fn(async () => ({
      id,
      accountId,
      amount: 1,
      category: "Dining",
      categoryConfidence: 1,
      createdAt: now,
      date: "2026-07-13",
      direction: "expense",
      merchant: "Test",
      needsReview: false,
      notes: null,
      updatedAt: now,
    })),
    getFinanceOverview: vi.fn(async () => ({
      accounts: [],
      budgets: [],
      pendingSpendThisMonth: 0,
      refundCreditsThisMonth: 0,
      reviewCount: 0,
      spendingThisMonth: 0,
      transactions: [],
    })),
    getFinanceSnapshot: vi.fn(async () => ({
      changes: [],
      communication: {
        headline: "Your financial snapshot is current.",
        optionalDetails: [],
        requiredDisclosures: [],
      },
      data: { asOf: now, cash: 0, debt: 0, investments: 0, netWorth: 0 },
      outcome: "completed" as const,
      presentation: {
        asOf: now,
        destination: null,
        diagnosticFacts: [],
        disclosures: [],
        eyebrow: "Finance",
        kind: "finance_snapshot" as const,
        position: { cash: 0, debt: 0, investments: 0, netWorth: 0 },
        summary: "Current financial position.",
        title: "Financial snapshot",
        trust: { gaps: [], state: "current" as const, trustworthy: true },
      },
      remainingWork: { categories: [], count: 0 },
      schemaVersion: 1 as const,
    })),
    getFinanceWealthSummary: vi.fn(async () => ({
      annualIncome: 0,
      cash: 0,
      debt: 0,
      incomeBasis: "none" as const,
      investments: 0,
      monthlyIncome: 0,
      monthlyPlanRemaining: null,
      netWorth: 0,
      observedAnnualIncome: 0,
      otherAssets: 0,
      plannedThisMonth: 0,
      statedAnnualIncome: null,
    })),
    getFinanceLedgerHealth: vi.fn(async () => ({
      asOf: now,
      balanceOnlyAccounts: 0,
      candidateTransfers: 0,
      missingProvenance: 0,
      pendingTransactions: 0,
      possibleDuplicates: 0,
      staleAccounts: 0,
      unresolvedReviews: 0,
    })),
    getFinancialProfile: vi.fn(async () => ({
      changes: [],
      communication: {
        headline: "Financial profile needs one answer.",
        nextQuestion: { prompt: "What is your monthly take-home pay?" },
        optionalDetails: [],
        requiredDisclosures: [],
      },
      data: null,
      outcome: "work_remaining",
      remainingWork: { categories: ["profile"], count: 1 },
      schemaVersion: 1,
    })),
    getFinanceProfile: vi.fn(async () => null),
    updateFinanceProfile: vi.fn(async (input) => ({ ...input, updatedAt: now })),
    listFinanceIncomeStreams: vi.fn(async () => []),
    listFinanceReimbursements: vi.fn(async () => ({
      reimbursements: [],
      unmatchedCredits: [],
    })),
    reconcileFinanceReimbursement: vi.fn(async (input) => input),
    updateFinanceIncomeStream: vi.fn(async () => ({
      accountId: null,
      cadence: "monthly",
      confidence: 1,
      displayName: "Pay",
      expectedAmount: 1,
      id,
      lastObservedDate: null,
      nextExpectedDate: null,
      payer: "Employer",
      source: "user",
      status: "active",
    })),
    listFinanceRecurringObligations: vi.fn(async () => []),
    listFinanceAlerts: vi.fn(async () => []),
    getFinanceForecast: vi.fn(async () => ({
      asOf: now,
      lowestProjectedBalance: 0,
      lowestProjectedDate: null,
      projectedBalanceAtNextPayday: null,
      safeToSpend: 0,
      upcomingIncome: 0,
      upcomingObligations: 0,
    })),
    updateFinanceRecurringObligation: vi.fn(async () => ({
      accountId: null,
      cadence: "monthly",
      confidence: 1,
      displayName: "Test",
      expectedAmount: 1,
      id,
      kind: "subscription",
      lastObservedDate: null,
      merchant: "test",
      nextExpectedDate: null,
      source: "user",
      status: "active",
    })),
    resolveFinanceAlert: vi.fn(async () => ({
      body: "Resolved",
      createdAt: now,
      evidence: {},
      id,
      recurringObligationId: null,
      severity: "info",
      status: "resolved",
      title: "Test",
      type: "income_missing",
    })),
    refreshFinanceInsights: vi.fn(async () => ({ refreshed: true })),
    getFinanceCategories: vi.fn(async () => []),
    exportFinanceData: vi.fn(async () => ({
      accounts: [],
      alerts: [],
      asOf: now,
      budgets: [],
      categories: [],
      incomeStreams: [],
      profile: null,
      recurringObligations: [],
      transactions: [],
    })),
    getFinanceBudgetStatus: vi.fn(async () => []),
    listFinanceMerchants: vi.fn(async () => []),
    mergeFinanceMerchants: vi.fn(async () => ({
      aliases: [],
      displayName: "Test",
      id,
      isUserConfirmed: false,
    })),
    getFinanceReviewQueue: vi.fn(async () => []),
    listFinanceTransactions: vi.fn(async () => ({ items: [], nextCursor: null })),
    proposeFinanceCategorizations: vi.fn(async () => ({ items: [], nextCursor: null })),
    applyFinanceCategorizations: vi.fn(async () => []),
    answerFinanceQuestion: vi.fn(async () => ({ outcome: { status: "needs_input" } })),
    updateFinanceMerchant: vi.fn(async () => ({
      aliases: [],
      displayName: "Test",
      id,
      isUserConfirmed: true,
    })),
    updateReminder: vi.fn(async () => reminder),
    updateTask: vi.fn(async () => task),
    updateTaskList: vi.fn(async () => taskList),
    updateTaskProject: vi.fn(async () => taskProject),
    deleteReminder: vi.fn(async () => undefined),
    listReminders: vi.fn(async () => ({ items: [reminder], nextCursor: null })),
    getReminder: vi.fn(async () => reminder),
    previewOverdueReminderDeferral: vi.fn(async () => ({
      candidates: [
        {
          dueAt: "2026-07-13T10:00:00.000Z",
          id,
          priority: reminder.priority,
          proposedDueAt: "2026-07-14T13:00:00.000Z",
          proposedTimezone: "America/New_York",
          source: reminder.source,
          title: reminder.title,
          updatedAt: reminder.updatedAt,
        },
      ],
      matchedCount: 1,
      policy: "preview" as const,
      previewedAt: now,
    })),
    restoreReminder: vi.fn(async () => reminder),
    trashReminder: vi.fn(async () => reminder),
    upsertReminderAttentionItem: vi.fn(async () => attentionItem),
    getTask: vi.fn(async () => task),
    getTaskList: vi.fn(async () => taskList),
    getTaskProject: vi.fn(async () => taskProject),
    listTaskLists: vi.fn(async () => ({ items: [taskList], nextCursor: null })),
    listTaskProjects: vi.fn(async () => ({ items: [taskProject], nextCursor: null })),
    listTasks: vi.fn(async () => ({ items: [task], nextCursor: null })),
    moveTask: vi.fn(async () => task),
    moveTaskProject: vi.fn(async () => taskProject),
    previewTaskMove: vi.fn(async () => ({
      destinationListId: accountId,
      destinationListRevision: 1,
      destinationProjectId: projectId,
      destinationProjectRevision: 1,
      detachedProjectId: null,
      previewToken: "task-move-preview",
      sourceListId: accountId,
      sourceListRevision: 1,
      sourceProjectId: projectId,
      taskId: id,
      taskRevision: 1,
    })),
    previewTaskProjectMove: vi.fn(async () => ({
      affectedTaskCount: 1,
      destinationListId: accountId,
      destinationListRevision: 1,
      previewToken: "project-move-preview",
      sourceListId: accountId,
      sourceListRevision: 1,
      taskProjectId: projectId,
      taskProjectRevision: 1,
    })),
    reopenTask: vi.fn(async () => task),
    restoreTask: vi.fn(async () => task),
    trashTask: vi.fn(async () => task),
    listGoals: vi.fn(async () => []),
    createGoal: vi.fn(async () => ({
      id,
      title: "Goal",
      description: null,
      progress: 0,
      status: "active",
      targetDate: null,
      createdAt: now,
      updatedAt: now,
    })),
    updateGoal: vi.fn(async () => ({
      id,
      title: "Goal",
      description: null,
      progress: 10,
      status: "active",
      targetDate: null,
      createdAt: now,
      updatedAt: now,
    })),
    listTaskTemplates: vi.fn(async () => []),
    saveTaskTemplate: vi.fn(async () => ({ id })),
    updateTaskTemplate: vi.fn(async () => ({ id })),
    copyTaskTemplate: vi.fn(async () => ({ id })),
    undoTaskTemplateCopy: vi.fn(async () => ({ keptTasks: 0 })),
    linkGoal: vi.fn(async () => ({ id })),
    unlinkGoal: vi.fn(async () => ({ id })),
    listMotives: vi.fn(async () => []),
    createMotive: vi.fn(async () => ({
      id,
      title: "Motive",
      detail: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    })),
    listCalendars: vi.fn(async () => [calendar]),
    listMailboxes: vi.fn(async () => [mailbox]),
    getMailNavigationCounts: vi.fn(async () => ({
      all: 1,
      unread: 1,
      starred: 0,
      snoozed: 0,
      sent: 0,
      drafts: 0,
    })),
    getMailSetupContext: vi.fn(async () => ({
      accounts: [],
      automation: {
        executionLimitPerRun: 6 as const,
        failedCount: 0,
        inProgressCount: 0,
        lastCompletedAt: null,
        oldestDueAt: null,
        pendingCount: 0,
        reconciliationCount: 0,
      },
      safety: {
        delayedRetentionAutomation: true as const,
        permanentDeletion: false as const,
        providerFilterCreation: false as const,
        spamClassification: false as const,
        unsubscribeAutomation: false as const,
      },
    })),
    listMailThreads: vi.fn(async () => [mailThread]),
    getMailThread: vi.fn(async () => mailThread),
    listMailMessages: vi.fn(async () => []),
    listMailRules: vi.fn(async () => [mailRule]),
    previewMailRule: vi.fn(async () => ({
      candidates: [],
      fingerprint: "a".repeat(64),
      matchedCount: 0,
      previewedAt: now,
      ruleId: null,
      ruleVersion: null,
      scannedCount: 1,
      window: {
        limit: 200 as const,
        newestReceivedAt: now,
        oldestReceivedAt: now,
        truncated: false,
      },
    })),
    previewSavedMailRule: vi.fn(async () => ({
      candidates: [],
      fingerprint: "b".repeat(64),
      matchedCount: 0,
      previewedAt: now,
      ruleId: id,
      ruleVersion: 1,
      scannedCount: 1,
      window: {
        limit: 200 as const,
        newestReceivedAt: now,
        oldestReceivedAt: now,
        truncated: false,
      },
    })),
    createMailRule: vi.fn(async () => mailRule),
    upsertMailAttentionItem: vi.fn(async () => attentionItem),
    updateMailRule: vi.fn(async () => ({ ...mailRule, enabled: true, version: 2 })),
    updateMailThread: vi.fn(async () => mailThread),
    bulkUpdateMail: vi.fn(async ({ items }: { items: Array<{ id: string }> }) => ({
      failedCount: 0,
      failures: [],
      updatedCount: items.length,
      updatedIds: items.map((item) => item.id),
    })),
    snoozeMailThread: vi.fn(async () => undefined),
    unsnoozeMailThread: vi.fn(async () => undefined),
    getMailStatus: vi.fn(async () => ({
      activeRun: null,
      domain: "mail" as const,
      state: "needs_work" as const,
    })),
    maintainMail: vi.fn(async () => ({
      run: { domain: "mail" as const, id, status: "completed_with_questions" as const },
      summary: "One question remains.",
      verification: { blockers: [], checkedAt: now, status: "questions" as const },
    })),
    listEvents: vi.fn(async () => [event]),
    getEvent: vi.fn(async () => event),
    createEvent: vi.fn(async () => event),
    createEventBlock: vi.fn(async () => event),
    previewCalendarCommitment: vi.fn(async () => ({
      authority: "caller_supplied_unverified" as const,
      candidate: commitmentCandidate,
      destination: calendar,
      possibleDuplicateEventId: null,
      fingerprint: "a".repeat(64),
      policy: {
        canApply: false,
        effectivePolicy: "preview" as const,
        reasons: ["Caller-supplied evidence is not authority."],
        requestedPolicy: "approved_rule" as const,
        requiresInteractiveApproval: true,
      },
      providerEffect: "local_write" as const,
      warnings: [],
    })),
    updateEvent: vi.fn(async () => event),
    updateEventBlock: vi.fn(async () => event),
    deleteEvent: vi.fn(async () => undefined),
    deleteEventBlock: vi.fn(async () => event),
    restoreEvent: vi.fn(async () => event),
    trashEvent: vi.fn(async () => ({
      blockUpdatedAtById: {},
      eventId: id,
      updatedAt: now,
    })),
    upsertCalendarAttentionItem: vi.fn(async () => attentionItem),
    listActivityPage: vi.fn(async () => ({
      events: [
        {
          id,
          action: "reminder.created",
          actorId: id,
          actorType: "agent",
          before: null,
          after: {},
          createdAt: now,
          entityId: id,
          entityType: "reminder",
          requestId: "r",
        },
      ],
      nextCursor: null,
    })),
    getDailyBrief: vi.fn(async () => brief),
    listXBookmarks: vi.fn(async () => []),
    syncXBookmarks: vi.fn(async () => 0),
  };
}

describe("Personal OS MCP server", () => {
  it("preserves qualified minute timestamps through public tool validation", async () => {
    const api = mockApi();
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      timeZone: "UTC",
    });
    const client = new Client({ name: "timestamp-compatibility-test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      for (const until of ["2026-10-24T12:34Z", "2026-10-24T12:34+02:00"]) {
        const result = await client.callTool({ name: "snooze_mail", arguments: { id, until } });
        expect(result.isError).not.toBe(true);
      }
      const input = {
        calendarId: id,
        title: "Minute precision",
        startsAt: "2026-10-24T12:34Z",
        endsAt: "2026-10-24T15:34+02:00",
        timezone: "UTC",
      };
      const result = await client.callTool({ name: "create_event", arguments: input });
      expect(result.isError).not.toBe(true);
      expect(api.createEvent).toHaveBeenCalledWith(expect.objectContaining(input));
      api.createEvent.mockClear();
      for (const startsAt of ["2026-02-30T12:34Z", "2026-10-24T12:34"]) {
        const invalid = await client.callTool({
          name: "create_event",
          arguments: { ...input, startsAt },
        });
        expect(invalid.isError).toBe(true);
      }
      expect(api.createEvent).not.toHaveBeenCalled();
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("rejects excessive tool input elements before validation or API work", async () => {
    const api = mockApi();
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      timeZone: "UTC",
    });
    const client = new Client({ name: "input-limit-test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const rejected = await client.callTool({
        name: "get_task_list",
        arguments: { id: accountId, extra: Array(10_001).fill(0) },
      });
      expect(rejected.isError).toBe(true);
      expect(JSON.stringify(rejected.content)).toMatch(/maximum of 10000 elements/);
      expect(api.getTaskList).not.toHaveBeenCalled();
      const result = await client.callTool({ name: "get_task_list", arguments: { id: accountId } });
      expect(result.isError).not.toBe(true);
      expect(api.getTaskList).toHaveBeenCalledOnce();
      // Largest declared collection sizes remain comfortably below the protocol guard.
      const budget = {
        allocations: Array.from({ length: 500 }, (_, index) => ({
          key: `bucket-${index}`,
          kind: "buffer",
          amount: 1,
        })),
        resources: Array.from({ length: 100 }, (_, index) => ({
          key: `resource-${index}`,
          kind: "income",
          amount: 5,
        })),
        assumptions: Array(100).fill("Fixture assumption"),
        effectiveFrom: "2026-10",
        idempotencyKey: "bounded-budget-fixture",
        rationale: "Fixture maximum collection sizes",
        name: "Fixture plan",
      };
      const accepted = await client.callTool({ name: "create_finance_budget", arguments: budget });
      expect(accepted.isError).not.toBe(true);
      expect(api.createFinanceBudget).toHaveBeenCalledWith(budget);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("introduces nohmi to connected hosts while preserving existing tool names", async () => {
    const server = createPersonalOsMcpServer({
      api: mockApi() as unknown as PersonalOsApiClient,
      timeZone: "UTC",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    try {
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      expect(client.getServerVersion()).toMatchObject({ name: "nohmi", title: "nohmi" });
      expect(
        (await client.listTools()).tools.some((tool) => tool.name === "get_nohmi_context"),
      ).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("discovers exact Finance SMS reply status only with both read scopes and calls the GET client", async () => {
    const status = {
      inboundMessageId: id,
      state: "attached" as const,
      reasonCode: null,
      children: [{ itemNumber: 1, state: "accepted" as const, reasonCode: null, terminal: true }],
      reviewHref: "/settings?section=reviews" as const,
    };
    const api = {
      ...mockApi(),
      getFinanceTextReplyStatus: vi.fn(async () => status),
    };
    for (const scopes of [
      [],
      ["texting:read"],
      ["finances:read"],
      ["texting:read", "finances:read"],
    ] as const) {
      const server = createPersonalOsMcpServer({
        api: api as unknown as PersonalOsApiClient,
        readOnly: true,
        scopes: new Set<AccessScope>(scopes),
        timeZone: "UTC",
      });
      const client = new Client({ name: "test", version: "1.0.0" });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      try {
        await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
        const matching = (await client.listTools()).tools.find(
          (tool) => tool.name === "get_texting_finance_reply_status",
        );
        if (scopes.length < 2) {
          expect(matching).toBeUndefined();
          continue;
        }
        expect(matching).toMatchObject({
          annotations: {
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
            readOnlyHint: true,
          },
          _meta: {
            "nohmi/domain": "texting",
            "nohmi/policy": "read_only",
            "nohmi/stage": "inspect",
          },
        });
        const result = await client.callTool({
          name: "get_texting_finance_reply_status",
          arguments: { inboundMessageId: id },
        });
        expect(result.structuredContent).toMatchObject({
          result: status,
          _nohmi: { domain: "texting", policy: "read_only", readOnly: true, stage: "inspect" },
        });
        expect(api.getFinanceTextReplyStatus).toHaveBeenCalledExactlyOnceWith(id);
      } finally {
        await client.close();
        await server.close();
      }
    }
  });

  it("preserves every Finance budget-plan disposition through the MCP tool", async () => {
    const api = mockApi();
    const outcomes = [
      { result: { allocations: [], month: "2026-08", rationale: "Applied." }, status: "applied" },
      {
        review: {
          actionKind: "budget_plan",
          changes: [{ entityType: "finance_budget", summary: "Set August budget." }],
          fingerprint: "budget:pending",
          id,
          rationale: "Review this budget.",
          requestedAt: now,
          requestingAgentId: "finance-agent",
          sourceRefs: [],
          status: "pending",
        },
        status: "pending_review",
      },
      {
        question: {
          actionKind: "budget_plan",
          choices: [],
          expectedAnswer: [{ name: "category", required: true, type: "string" }],
          id,
          prompt: "Provide the missing budget evidence.",
          sourceRefs: [],
          why: "The category was unavailable.",
        },
        status: "needs_input",
      },
    ] as const;
    for (const outcome of outcomes) api.setFinanceBudgetPlan.mockResolvedValueOnce(outcome);
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      timeZone: "UTC",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    for (const outcome of outcomes) {
      const result = await client.callTool({
        arguments: {
          allocations: [{ categoryId: id, limit: 250 }],
          month: "2026-08",
          rationale: "Match current spending.",
        },
        name: "set_finance_budget_plan",
      });
      expect(result.structuredContent).toMatchObject({ result: outcome });
    }
    expect(api.setFinanceBudgetPlan).toHaveBeenCalledTimes(3);
    await client.close();
    await server.close();
  });

  it("preserves every Finance refresh disposition through the MCP tool", async () => {
    const api = mockApi();
    const outcomes = [
      { result: { refreshed: true }, status: "applied" },
      {
        review: {
          actionKind: "alert",
          changes: [
            { entityType: "finance_alert", summary: "Refresh Finance cash-flow insights." },
          ],
          fingerprint: "refresh:pending",
          id,
          rationale: "Review this refresh.",
          requestedAt: now,
          requestingAgentId: "finance-agent",
          sourceRefs: [],
          status: "pending",
        },
        status: "pending_review",
      },
      {
        question: {
          actionKind: "alert",
          choices: [],
          expectedAnswer: [],
          id,
          prompt: "Provide the missing refresh evidence.",
          sourceRefs: [],
          why: "The refresh evidence changed.",
        },
        status: "needs_input",
      },
    ] as const;
    for (const outcome of outcomes)
      api.refreshFinanceInsights.mockResolvedValueOnce(outcome as never);
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      timeZone: "UTC",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    for (const outcome of outcomes) {
      const result = await client.callTool({
        arguments: {},
        name: "refresh_finance_insights",
      });
      expect(result.structuredContent).toMatchObject({ result: outcome });
    }
    expect(api.refreshFinanceInsights).toHaveBeenCalledTimes(3);
    await client.close();
    await server.close();
  });

  it("discovers the focused task organization surface with truthful annotations and guards", async () => {
    const server = createPersonalOsMcpServer({
      api: mockApi() as unknown as PersonalOsApiClient,
      scopes: new Set(["tasks:read", "tasks:write"]),
      timeZone: "UTC",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const tools = (await client.listTools()).tools;
    // The Tasks agent's own tools are covered with their annotations below.
    const agentNames = new Set([
      "suggest_task_from_mail",
      "close_out_task",
      "ask_about_stale_task",
      "plan_week_tasks",
      "list_week_task_picks",
      "list_tasks_agent_items",
      "answer_tasks_agent_item",
      "undo_tasks_agent_item",
    ]);
    const agentTools = tools.filter((tool) => agentNames.has(tool.name));
    expect(agentTools.map((tool) => tool.name).sort()).toEqual([...agentNames].sort());
    for (const tool of agentTools)
      expect(tool.annotations).toMatchObject({
        destructiveHint: false,
        openWorldHint: false,
        readOnlyHint: tool.name.startsWith("list_"),
      });
    expect(agentTools.find((tool) => tool.name === "close_out_task")?._meta?.["nohmi/policy"]).toBe(
      "approved_rule",
    );
    // A template is read, then saved, used and undone under ids that make a retry safe.
    const templateHints = new Map([
      ["list_task_templates", { idempotentHint: true, readOnlyHint: true }],
      ["save_task_template", { idempotentHint: true, readOnlyHint: false }],
      ["update_task_template", { idempotentHint: false, readOnlyHint: false }],
      ["use_task_template", { idempotentHint: true, readOnlyHint: false }],
      ["undo_task_template_copy", { idempotentHint: true, readOnlyHint: false }],
    ]);
    for (const [name, hints] of templateHints)
      expect(tools.find((tool) => tool.name === name)?.annotations, name).toMatchObject({
        ...hints,
        destructiveHint: false,
        openWorldHint: false,
      });
    const taskTools = tools.filter(
      (tool) =>
        tool._meta?.["nohmi/domain"] === "tasks" &&
        !agentNames.has(tool.name) &&
        !templateHints.has(tool.name),
    );
    const expectedNames = [
      "get_task_settings",
      "list_task_lists",
      "get_task_list",
      "create_task_list",
      "update_task_list",
      "archive_task_list",
      "list_task_projects",
      "list_shared_projects",
      "get_task_project",
      "create_task_project",
      "update_task_project",
      "complete_task_project",
      "cancel_task_project",
      "archive_task_project",
      "preview_task_project_move",
      "move_task_project",
      "list_tasks",
      "get_task",
      "create_task",
      "update_task",
      "complete_task",
      "assign_task",
      "reopen_task",
      "cancel_task",
      "skip_task_occurrence",
      "trash_task",
      "restore_task",
      "preview_task_move",
      "move_task",
    ];
    expect(taskTools.map((tool) => tool.name).sort()).toEqual(expectedNames.sort());
    expect(taskTools.map((tool) => tool.name)).not.toContain("delete_task");

    const readNames = new Set([
      "get_task_settings",
      "list_task_lists",
      "get_task_list",
      "list_task_projects",
      "list_shared_projects",
      "get_task_project",
      "list_tasks",
      "get_task",
    ]);
    const previewNames = new Set(["preview_task_project_move", "preview_task_move"]);
    const createNames = new Set(["create_task_list", "create_task_project", "create_task"]);
    const destructiveNames = new Set([
      "archive_task_list",
      "archive_task_project",
      "move_task_project",
      "move_task",
      "trash_task",
    ]);
    for (const tool of taskTools) {
      const isRead = readNames.has(tool.name);
      const isPreview = previewNames.has(tool.name);
      const isCreate = createNames.has(tool.name);
      expect(tool.annotations).toEqual({
        destructiveHint: destructiveNames.has(tool.name),
        idempotentHint: isRead || isPreview || isCreate,
        openWorldHint: false,
        readOnlyHint: isRead || isPreview,
      });
      expect(tool._meta).toMatchObject({
        "nohmi/policy": isPreview ? "preview" : isRead ? "read_only" : "approve_each",
        "nohmi/stage": isPreview ? "prepare" : isRead ? "inspect" : "commit",
      });
    }

    for (const name of createNames) {
      const schema = taskTools.find((tool) => tool.name === name)?.inputSchema as {
        required?: string[];
      };
      expect(schema.required).toContain("idempotencyKey");
    }
    for (const name of [
      "update_task_list",
      "archive_task_list",
      "update_task_project",
      "complete_task_project",
      "cancel_task_project",
      "archive_task_project",
      "preview_task_project_move",
      "move_task_project",
      "update_task",
      "complete_task",
      "reopen_task",
      "cancel_task",
      "trash_task",
      "restore_task",
      "preview_task_move",
      "move_task",
    ]) {
      const schema = taskTools.find((tool) => tool.name === name)?.inputSchema as {
        required?: string[];
      };
      expect(schema.required).toContain("expectedRevision");
    }

    const invalidListMove = await client.callTool({
      name: "archive_task_list",
      arguments: { expectedRevision: 1, id: accountId, resolution: "move_active_contents" },
    });
    const invalidProjectCompletion = await client.callTool({
      name: "complete_task_project",
      arguments: { expectedRevision: 1, id: projectId, resolution: "move_open_tasks" },
    });
    expect(invalidListMove).toMatchObject({ isError: true });
    expect(invalidProjectCompletion).toMatchObject({ isError: true });

    await client.close();
    await server.close();
  });

  it("forwards task organization calls and structured revision conflicts through the API client", async () => {
    const api = mockApi();
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      scopes: new Set(["tasks:read", "tasks:write"]),
      timeZone: "UTC",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    await client.callTool({
      name: "list_task_lists",
      arguments: { cursor: "lists-next", limit: 25 },
    });
    await client.callTool({ name: "get_task_list", arguments: { id: accountId } });
    await client.callTool({
      name: "create_task_list",
      arguments: { idempotencyKey: id, name: "Personal" },
    });
    await client.callTool({
      name: "update_task_list",
      arguments: { expectedRevision: 1, id: accountId, name: "Home" },
    });
    await client.callTool({
      name: "archive_task_list",
      arguments: { expectedRevision: 1, id: accountId, resolution: "archive_contents_together" },
    });

    await client.callTool({
      name: "list_task_projects",
      arguments: { cursor: "projects-next", limit: 20 },
    });
    await client.callTool({ name: "get_task_project", arguments: { id: projectId } });
    await client.callTool({
      name: "create_task_project",
      arguments: { idempotencyKey: id, listId: accountId, name: "Bedroom refresh" },
    });
    await client.callTool({
      name: "update_task_project",
      arguments: { expectedRevision: 1, id: projectId, name: "Bedroom reset" },
    });
    await client.callTool({
      name: "complete_task_project",
      arguments: { expectedRevision: 1, id: projectId, resolution: "complete_open_tasks" },
    });
    await client.callTool({
      name: "cancel_task_project",
      arguments: { expectedRevision: 1, id: projectId },
    });
    await client.callTool({
      name: "archive_task_project",
      arguments: { expectedRevision: 1, id: projectId },
    });
    await client.callTool({
      name: "preview_task_project_move",
      arguments: { destinationListId: accountId, expectedRevision: 1, id: projectId },
    });
    await client.callTool({
      name: "move_task_project",
      arguments: {
        destinationListId: accountId,
        expectedRevision: 1,
        id: projectId,
        previewToken: "project-move-preview",
      },
    });

    await client.callTool({
      name: "list_tasks",
      arguments: { lifecycle: "open", limit: 15, listId: accountId, view: "scheduled" },
    });
    await client.callTool({ name: "get_task", arguments: { id } });
    await client.callTool({
      name: "create_task",
      arguments: { idempotencyKey: projectId, listId: accountId, title: "Plan task" },
    });
    await client.callTool({
      name: "update_task",
      arguments: { estimateMinutes: 45, expectedRevision: 1, id },
    });
    for (const name of [
      "complete_task",
      "reopen_task",
      "cancel_task",
      "skip_task_occurrence",
      "trash_task",
      "restore_task",
    ]) {
      await client.callTool({ name, arguments: { expectedRevision: 1, id } });
    }
    await client.callTool({
      name: "preview_task_move",
      arguments: {
        destinationListId: accountId,
        destinationProjectId: projectId,
        expectedRevision: 1,
        id,
      },
    });
    await client.callTool({
      name: "move_task",
      arguments: {
        destinationListId: accountId,
        destinationProjectId: projectId,
        expectedRevision: 1,
        id,
        previewToken: "task-move-preview",
      },
    });

    expect(api.listTaskLists).toHaveBeenCalledWith({ cursor: "lists-next", limit: 25 });
    expect(api.getTaskList).toHaveBeenCalledWith(accountId);
    expect(api.createTaskList).toHaveBeenCalledWith({
      color: null,
      description: null,
      icon: "list",
      idempotencyKey: id,
      name: "Personal",
    });
    expect(api.updateTaskList).toHaveBeenCalledWith(accountId, {
      expectedRevision: 1,
      name: "Home",
    });
    expect(api.archiveTaskList).toHaveBeenCalledWith(accountId, {
      expectedRevision: 1,
      resolution: "archive_contents_together",
    });
    expect(api.listTaskProjects).toHaveBeenCalledWith({ cursor: "projects-next", limit: 20 });
    expect(api.getTaskProject).toHaveBeenCalledWith(projectId);
    expect(api.createTaskProject).toHaveBeenCalledWith({
      idempotencyKey: id,
      listId: accountId,
      name: "Bedroom refresh",
      notes: null,
      targetDate: null,
      why: null,
    });
    expect(api.updateTaskProject).toHaveBeenCalledWith(projectId, {
      expectedRevision: 1,
      name: "Bedroom reset",
    });
    expect(api.completeTaskProject).toHaveBeenCalledWith(projectId, {
      expectedRevision: 1,
      resolution: "complete_open_tasks",
    });
    expect(api.cancelTaskProject).toHaveBeenCalledWith(projectId, { expectedRevision: 1 });
    expect(api.archiveTaskProject).toHaveBeenCalledWith(projectId, { expectedRevision: 1 });
    expect(api.previewTaskProjectMove).toHaveBeenCalledWith(projectId, {
      destinationListId: accountId,
      expectedRevision: 1,
    });
    expect(api.moveTaskProject).toHaveBeenCalledWith(projectId, {
      destinationListId: accountId,
      expectedRevision: 1,
      previewToken: "project-move-preview",
    });
    expect(api.listTasks).toHaveBeenCalledWith({
      lifecycle: "open",
      limit: 15,
      listId: accountId,
      view: "scheduled",
    });
    expect(api.getTask).toHaveBeenCalledWith(id);
    expect(api.createTask).toHaveBeenCalledWith({
      dueAt: null,
      estimateMinutes: null,
      idempotencyKey: projectId,
      lifecycle: "open",
      listId: accountId,
      notes: null,
      priority: "medium",
      scheduledAt: null,
      tags: [],
      timezone: null,
      title: "Plan task",
      why: null,
    });
    expect(api.updateTask).toHaveBeenCalledWith(id, {
      estimateMinutes: 45,
      expectedRevision: 1,
    });
    expect(api.completeTask).toHaveBeenCalledWith(id, { expectedRevision: 1 });
    expect(api.reopenTask).toHaveBeenCalledWith(id, { expectedRevision: 1 });
    expect(api.cancelTask).toHaveBeenCalledWith(id, { expectedRevision: 1 });
    expect(api.skipTask).toHaveBeenCalledWith(id, { expectedRevision: 1 });
    expect(api.trashTask).toHaveBeenCalledWith(id, { expectedRevision: 1 });
    expect(api.restoreTask).toHaveBeenCalledWith(id, { expectedRevision: 1 });
    expect(api.previewTaskMove).toHaveBeenCalledWith(id, {
      destinationListId: accountId,
      destinationProjectId: projectId,
      expectedRevision: 1,
    });
    expect(api.moveTask).toHaveBeenCalledWith(id, {
      destinationListId: accountId,
      destinationProjectId: projectId,
      expectedRevision: 1,
      previewToken: "task-move-preview",
    });

    api.updateTask.mockRejectedValueOnce(
      new ApiClientError({
        code: "conflict",
        details: { currentRevision: 2 },
        message: "The Task changed since it was loaded.",
        requestId: "task-conflict",
        status: 409,
      }),
    );
    const conflict = await client.callTool({
      name: "update_task",
      arguments: { expectedRevision: 1, id, title: "Stale change" },
    });
    expect(conflict).toMatchObject({
      isError: true,
      structuredContent: {
        error: {
          code: "conflict",
          details: { currentRevision: 2 },
          message: "The Task changed since it was loaded.",
          requestId: "task-conflict",
          status: 409,
        },
      },
    });

    await client.close();
    await server.close();
  });

  it("exposes and executes the complete agent surface and today resource", async () => {
    const api = mockApi();
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      now: () => new Date("2026-07-13T16:00:00.000Z"),
      timeZone: "America/New_York",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const tools = await client.listTools();
    expect(new Set(tools.tools.map((tool) => tool.name))).toEqual(
      new Set(availableToolNames(new Set(accessScopeSchema.options), false)),
    );
    const visualTools = tools.tools
      .filter((tool) => tool._meta && "ui" in tool._meta)
      .map((tool) => [tool.name, tool._meta?.ui])
      .sort(([left], [right]) => String(left).localeCompare(String(right)));
    expect(visualTools).toEqual([
      ["get_finance_budget", { resourceUri: "ui://nohmi/finances/budget" }],
      ["get_finance_inbox", { resourceUri: "ui://nohmi/finances/review" }],
      ["get_finance_period_review", { resourceUri: "ui://nohmi/finances/period-verification" }],
      ["get_finance_snapshot", { resourceUri: "ui://nohmi/finances/snapshot" }],
    ]);
    expect(tools.tools.find((tool) => tool.name === "delete_event")?.annotations).toMatchObject({
      destructiveHint: true,
    });
    expect(
      tools.tools.find((tool) => tool.name === "set_finance_transaction_breakdown")?.description,
    ).toContain("consequential reusable merchant rule");
    const reminderTools = tools.tools.filter((tool) => tool.name.includes("reminder"));
    expect(reminderTools).toHaveLength(11);
    for (const tool of reminderTools) {
      expect(tool.annotations).toEqual(
        expect.objectContaining({
          destructiveHint: expect.any(Boolean),
          idempotentHint: expect.any(Boolean),
          openWorldHint: false,
          readOnlyHint: expect.any(Boolean),
        }),
      );
    }
    expect(tools.tools.find((tool) => tool.name === "delete_reminder")?.annotations).toMatchObject({
      destructiveHint: true,
      idempotentHint: false,
      readOnlyHint: false,
    });
    expect(
      tools.tools.find((tool) => tool.name === "propose_finance_categorizations")?.annotations,
    ).toMatchObject({
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
      readOnlyHint: true,
    });
    for (const tool of tools.tools.filter(
      (candidate) =>
        candidate.name.includes("finance") && candidate.annotations?.readOnlyHint === true,
    )) {
      expect(tool.annotations).toEqual({
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: tool.name === "read_finance_provider_transaction_evidence",
        readOnlyHint: true,
      });
    }
    expect(
      tools.tools.find((tool) => tool.name === "create_finance_attention_item")?.annotations,
    ).toEqual({
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
      readOnlyHint: false,
    });
    for (const tool of tools.tools.filter((candidate) =>
      [
        "get_nohmi_setup",
        "get_agent_setup_status",
        "get_domain_profile",
        "save_domain_profile",
        "list_attention_items",
        "create_attention_item",
        "update_attention_item",
      ].includes(candidate.name),
    )) {
      expect(tool.annotations).toEqual({
        destructiveHint: expect.any(Boolean),
        idempotentHint: expect.any(Boolean),
        openWorldHint: expect.any(Boolean),
        readOnlyHint: expect.any(Boolean),
      });
    }
    for (const tool of tools.tools.filter((candidate) =>
      [
        "list_mailboxes",
        "get_mail_setup_context",
        "get_mail_navigation_counts",
        "list_mail",
        "read_mail",
        "update_mail",
        "bulk_update_mail",
        "snooze_mail",
        "unsnooze_mail",
        "create_mail_attention_item",
        "list_mail_rules",
        "preview_mail_rule",
        "review_mail_rule",
        "create_mail_rule",
        "update_mail_rule",
        "get_mail_status",
        "maintain_mail",
      ].includes(candidate.name),
    )) {
      expect(tool.annotations).toEqual({
        destructiveHint: expect.any(Boolean),
        idempotentHint: expect.any(Boolean),
        openWorldHint: expect.any(Boolean),
        readOnlyHint: expect.any(Boolean),
      });
    }
    const toolNames = tools.tools.map((tool) => tool.name);
    expect(toolNames).toContain("create_mail_draft");
    expect(toolNames).toContain("send_mail_draft");
    expect(toolNames).not.toContain("send_mail");
    const updateMailInput = tools.tools.find((tool) => tool.name === "update_mail")
      ?.inputSchema as { required?: string[] };
    expect(updateMailInput.required).toContain("expectedUpdatedAt");
    const bulkMailInput = tools.tools.find((tool) => tool.name === "bulk_update_mail")
      ?.inputSchema as {
      properties?: { items?: { items?: { required?: string[] } } };
      required?: string[];
    };
    expect(bulkMailInput.required).toContain("items");
    expect(bulkMailInput.properties?.items?.items?.required).toEqual(
      expect.arrayContaining(["expectedUpdatedAt", "id"]),
    );
    for (const name of [
      "update_mail",
      "bulk_update_mail",
      "snooze_mail",
      "unsnooze_mail",
      "create_mail_attention_item",
      "create_mail_rule",
      "update_mail_rule",
    ]) {
      expect(tools.tools.find((tool) => tool.name === name)?.annotations?.idempotentHint).toBe(
        false,
      );
    }
    const calendarAnnotations = new Map(
      tools.tools
        .filter((tool) =>
          [
            "list_calendars",
            "list_events",
            "get_event",
            "create_event",
            "update_event",
            "block_event",
            "set_event_block_privacy",
            "unblock_event",
            "delete_event",
            "restore_event",
            "create_calendar_attention_item",
            "preview_calendar_commitment",
          ].includes(tool.name),
        )
        .map((tool) => [tool.name, tool.annotations]),
    );
    expect(calendarAnnotations).toEqual(
      new Map([
        [
          "list_calendars",
          {
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
            readOnlyHint: true,
          },
        ],
        [
          "list_events",
          {
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
            readOnlyHint: true,
          },
        ],
        [
          "get_event",
          {
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
            readOnlyHint: true,
          },
        ],
        [
          "create_event",
          {
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
            readOnlyHint: false,
          },
        ],
        [
          "update_event",
          {
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
            readOnlyHint: false,
          },
        ],
        [
          "block_event",
          {
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
            readOnlyHint: false,
          },
        ],
        [
          "set_event_block_privacy",
          {
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
            readOnlyHint: false,
          },
        ],
        [
          "unblock_event",
          {
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
            readOnlyHint: false,
          },
        ],
        [
          "delete_event",
          {
            destructiveHint: true,
            idempotentHint: false,
            openWorldHint: true,
            readOnlyHint: false,
          },
        ],
        [
          "restore_event",
          {
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: true,
            readOnlyHint: false,
          },
        ],
        [
          "create_calendar_attention_item",
          {
            destructiveHint: false,
            idempotentHint: false,
            openWorldHint: false,
            readOnlyHint: false,
          },
        ],
        [
          "preview_calendar_commitment",
          {
            destructiveHint: false,
            idempotentHint: true,
            openWorldHint: false,
            readOnlyHint: true,
          },
        ],
      ]),
    );

    await client.callTool({
      name: "get_nohmi_setup",
      arguments: { domain: "mail", stepId: "learn_preferences" },
    });
    await client.callTool({ name: "get_domain_profile", arguments: { domain: "mail" } });
    await client.callTool({
      name: "save_domain_profile",
      arguments: {
        categories: [],
        domain: "mail",
        instructions: ["Keep only high-signal mail visible."],
        objective: "Keep a clean inbox.",
        preferences: { inboxStyle: "signal_only" },
        sourceContexts: [],
        status: "draft",
        summary: "A low-noise inbox.",
      },
    });
    await client.callTool({
      name: "list_attention_items",
      arguments: { domain: "mail" },
    });
    await client.callTool({
      name: "create_attention_item",
      arguments: {
        domain: "mail",
        importance: "high",
        kind: "important",
        summary: "A reply is due.",
        title: "Reply needed",
      },
    });
    await client.callTool({
      name: "update_attention_item",
      arguments: { domain: "mail", expectedVersion: 1, id, status: "resolved" },
    });
    await client.callTool({
      name: "create_finance_attention_item",
      arguments: {
        importance: "high",
        kind: "important",
        summary: "Review this transaction.",
        title: "Finance review",
        transactionId: id,
      },
    });
    await client.callTool({ name: "list_goals", arguments: {} });
    await client.callTool({
      name: "create_goal",
      arguments: { description: null, progress: 0, targetDate: null, title: "Protect focus" },
    });
    await client.callTool({
      name: "update_goal",
      arguments: { id, expectedUpdatedAt: "2026-12-20T00:00:00.000Z", progress: 10 },
    });
    const call = (name: string, args: Record<string, unknown>) =>
      client.callTool({ name, arguments: args });
    await call("list_task_templates", {});
    await call("save_task_template", { id, projectId: id });
    await call("update_task_template", { id, expectedRevision: 1, deleted: true });
    expect(api.updateTaskTemplate).toHaveBeenCalledWith(id, { expectedRevision: 1, deleted: true });
    await call("use_task_template", { templateId: id, id, listId: id, name: "Trip" });
    expect(api.copyTaskTemplate).toHaveBeenCalledWith(id, {
      id,
      listId: id,
      name: "Trip",
      date: null,
    });
    await call("undo_task_template_copy", { id });
    expect(api.undoTaskTemplateCopy).toHaveBeenCalledWith(id);
    const goalLink = { kind: "project", targetId: id };
    await client.callTool({ name: "link_goal", arguments: { id, ...goalLink } });
    await client.callTool({ name: "unlink_goal", arguments: { id, ...goalLink } });
    expect(api.linkGoal).toHaveBeenCalledWith(id, goalLink);
    expect(api.unlinkGoal).toHaveBeenCalledWith(id, goalLink);
    await client.callTool({ name: "list_motives", arguments: {} });
    await client.callTool({
      name: "create_motive",
      arguments: { detail: null, title: "Act with care" },
    });

    await client.callTool({ name: "get_finance_snapshot", arguments: {} });
    await client.callTool({ name: "get_finance_wealth_summary", arguments: {} });
    await client.callTool({ name: "get_finance_cashflow", arguments: {} });
    await client.callTool({ name: "get_finance_ledger_health", arguments: {} });
    await client.callTool({ name: "list_finance_transactions", arguments: { limit: 10 } });
    await client.callTool({ name: "get_finance_categories", arguments: {} });
    await client.callTool({ name: "export_finance_data", arguments: {} });
    await client.callTool({ name: "list_finance_merchants", arguments: {} });
    await client.callTool({
      name: "update_finance_merchant",
      arguments: { displayName: "Test", merchantId: id },
    });
    await client.callTool({
      name: "merge_finance_merchants",
      arguments: { sourceMerchantId: accountId, targetMerchantId: id },
    });
    await client.callTool({ name: "list_x_bookmarks", arguments: {} });
    await client.callTool({ name: "sync_x_bookmarks", arguments: {} });
    await client.callTool({ name: "get_finance_guided_setup", arguments: {} });
    await client.callTool({ name: "get_finance_overview", arguments: {} });
    await client.callTool({ name: "get_finance_automation_settings", arguments: {} });
    await client.callTool({
      name: "compare_finance_scenarios",
      arguments: {
        alternatives: [],
        asOf: "2026-07-13",
        baseline: { label: "Baseline", monthlyIncome: 3_000, startingCash: 1_000 },
        horizonMonths: 3,
      },
    });
    await client.callTool({
      name: "set_finance_budget_plan",
      arguments: {
        allocations: [{ categoryId: id, limit: 250 }],
        month: "2026-07",
        rationale: "Match current spending.",
      },
    });
    await client.callTool({ name: "get_finance_review_queue", arguments: {} });
    await client.callTool({
      name: "propose_finance_categorizations",
      arguments: { cursor: "next-review-page" },
    });
    await client.callTool({
      name: "apply_finance_categorizations",
      arguments: {
        decisions: [
          {
            categoryId: id,
            confidence: 0.99,
            expectedTransactionUpdatedAt: now,
            learnMerchant: "suggest",
            rationale: "Known merchant history.",
            transactionId: accountId,
          },
        ],
      },
    });
    await client.callTool({
      name: "answer_finance_question",
      arguments: {
        expectedQuestionRevision: "f".repeat(64),
        answer: {
          amount: 220,
          dueDate: null,
          kind: "reimbursable",
          payer: "Alex",
          rationale: "Alex owes their share.",
        },
        id,
      },
    });
    await client.callTool({
      name: "update_finance_recurring_obligation",
      arguments: { id, expectedRevision: 4, status: "active" },
    });
    await client.callTool({
      name: "resolve_finance_alert",
      arguments: { action: "resolve", id, rationale: null },
    });
    await client.callTool({
      name: "add_finance_transaction",
      arguments: {
        accountId,
        amount: 1,
        date: "2026-07-13",
        direction: "expense",
        merchant: "Test",
      },
    });
    await client.callTool({
      name: "add_finance_transaction",
      arguments: {
        accountId,
        amount: 2,
        category: null,
        date: "2026-07-13",
        direction: "expense",
        merchant: "Uncategorized",
      },
    });
    await client.callTool({
      name: "add_finance_transaction",
      arguments: {
        accountId,
        amount: 3,
        category: "Dining",
        date: "2026-07-13",
        direction: "expense",
        merchant: "Categorized",
      },
    });

    await client.callTool({
      name: "list_reminders",
      arguments: { completed: false, cursor: "next-page", limit: 25, query: "Test" },
    });
    await client.callTool({ name: "get_reminder", arguments: { id } });
    await client.callTool({
      name: "preview_overdue_reminder_deferral",
      arguments: {
        overdueBefore: now,
        proposedDueAt: "2026-07-14T13:00:00.000Z",
        timezone: "America/New_York",
      },
    });
    await client.callTool({ name: "create_reminder", arguments: { title: "Test" } });
    await client.callTool({
      name: "create_reminder_attention_item",
      arguments: {
        reminderId: id,
        summary: "Clarify this reminder.",
        title: "Reminder needs review",
      },
    });
    await client.callTool({
      name: "update_reminder",
      arguments: {
        id,
        expectedUpdatedAt: now,
        title: "Changed",
        dueAt: null,
        notes: null,
        timezone: null,
        priority: "high",
      },
    });
    api.updateReminder.mockRejectedValueOnce(
      new ApiClientError({
        code: "conflict",
        details: { currentUpdatedAt: "2026-07-13T12:01:00.000Z" },
        message: "The reminder changed since it was loaded.",
        requestId: "request-conflict",
        status: 409,
      }),
    );
    const conflict = await client.callTool({
      name: "update_reminder",
      arguments: { expectedUpdatedAt: now, id, title: "Stale change" },
    });
    expect(conflict).toMatchObject({
      isError: true,
      structuredContent: {
        error: {
          code: "conflict",
          details: { currentUpdatedAt: "2026-07-13T12:01:00.000Z" },
          requestId: "request-conflict",
          status: 409,
        },
      },
    });
    await client.callTool({
      name: "complete_reminder",
      arguments: { expectedUpdatedAt: now, id },
    });
    const deletedReminder = await client.callTool({
      name: "delete_reminder",
      arguments: { expectedUpdatedAt: now, id },
    });
    expect(deletedReminder.structuredContent).toMatchObject({ result: reminder });
    await client.callTool({
      name: "restore_reminder",
      arguments: { expectedUpdatedAt: now, id },
    });
    await client.callTool({ name: "list_tasks", arguments: { view: "scheduled" } });
    await client.callTool({
      name: "create_task",
      arguments: {
        idempotencyKey: projectId,
        title: "Plan task",
        scheduledAt: task.scheduledAt,
        timezone: task.timezone,
      },
    });
    await client.callTool({
      name: "update_task",
      arguments: { expectedRevision: 1, id, estimateMinutes: 45 },
    });
    await client.callTool({ name: "complete_task", arguments: { expectedRevision: 1, id } });
    const trashedTask = await client.callTool({
      name: "trash_task",
      arguments: { expectedRevision: 1, id },
    });
    expect(trashedTask.structuredContent).toMatchObject({ result: task });
    await client.callTool({ name: "list_calendars", arguments: {} });
    await client.callTool({ name: "list_mailboxes", arguments: {} });
    await client.callTool({ name: "get_mail_setup_context", arguments: {} });
    const counts = await client.callTool({
      name: "get_mail_navigation_counts",
      arguments: { accountIds: [accountId] },
    });
    expect(counts.structuredContent).toMatchObject({ result: { all: 1, unread: 1, drafts: 0 } });
    expect(api.getMailNavigationCounts).toHaveBeenCalledWith([accountId]);
    await client.callTool({
      name: "list_mail",
      arguments: { accountIds: [accountId], mailboxId: id, query: "Test", unread: true },
    });
    await client.callTool({ name: "read_mail", arguments: { id } });
    await client.callTool({
      name: "update_mail",
      arguments: { expectedUpdatedAt: now, id, starred: true },
    });
    await client.callTool({
      name: "bulk_update_mail",
      arguments: { items: [{ expectedUpdatedAt: now, id }], unread: false },
    });
    await client.callTool({
      name: "snooze_mail",
      arguments: { id, until: "2026-07-14T12:00:00.000Z" },
    });
    const unsnoozed = await client.callTool({ name: "unsnooze_mail", arguments: { id } });
    expect(unsnoozed.isError).not.toBe(true);
    expect(unsnoozed.structuredContent).toMatchObject({ result: { snoozed: false } });
    await client.callTool({
      name: "create_mail_attention_item",
      arguments: {
        importance: "high",
        kind: "important",
        summary: "A reply is due.",
        threadId: id,
        title: "Reply needed",
      },
    });
    await client.callTool({ name: "list_mail_rules", arguments: {} });
    await client.callTool({
      name: "preview_mail_rule",
      arguments: {
        actions: mailRule.actions,
        condition: mailRule.condition,
        description: mailRule.description,
        sourceIds: mailRule.sourceIds,
      },
    });
    await client.callTool({ name: "review_mail_rule", arguments: { id } });
    await client.callTool({
      name: "create_mail_rule",
      arguments: {
        actions: mailRule.actions,
        condition: mailRule.condition,
        description: mailRule.description,
        name: mailRule.name,
        profileId: id,
        sourceIds: mailRule.sourceIds,
      },
    });
    await client.callTool({
      name: "update_mail_rule",
      arguments: { enabled: false, expectedVersion: 1, id },
    });
    await client.callTool({
      name: "list_events",
      arguments: { from: now, to: event.endsAt, calendarIds: [id], query: "Focus" },
    });
    await client.callTool({ name: "get_event", arguments: { id } });
    await client.callTool({
      name: "create_event",
      arguments: {
        calendarId: id,
        title: "Focus",
        startsAt: now,
        endsAt: event.endsAt,
        timezone: "UTC",
      },
    });
    await client.callTool({
      name: "update_event",
      arguments: {
        allDay: true,
        expectedBlockUpdatedAtById: {},
        expectedUpdatedAt: now,
        id,
        location: null,
        notes: null,
        title: "Changed",
      },
    });
    await client.callTool({
      name: "block_event",
      arguments: { calendarId: id, expectedUpdatedAt: now, id },
    });
    await client.callTool({
      name: "set_event_block_privacy",
      arguments: {
        blockId: id,
        expectedBlockUpdatedAt: now,
        expectedUpdatedAt: now,
        id,
        mode: "details",
      },
    });
    await client.callTool({
      name: "unblock_event",
      arguments: {
        blockId: id,
        expectedBlockUpdatedAt: now,
        expectedUpdatedAt: now,
        id,
      },
    });
    const deletedEvent = await client.callTool({
      name: "delete_event",
      arguments: { expectedBlockUpdatedAtById: {}, expectedUpdatedAt: now, id },
    });
    expect(deletedEvent.structuredContent).toMatchObject({
      result: { blockUpdatedAtById: {}, eventId: id, updatedAt: now },
    });
    await client.callTool({
      name: "restore_event",
      arguments: { expectedBlockUpdatedAtById: {}, expectedUpdatedAt: now, id },
    });
    await client.callTool({
      name: "create_calendar_attention_item",
      arguments: {
        eventId: id,
        importance: "high",
        kind: "upcoming",
        summary: "Prepare the agenda.",
        title: "Upcoming focus",
      },
    });
    await client.callTool({
      name: "preview_calendar_commitment",
      arguments: { candidate: commitmentCandidate, requestedPolicy: "approved_rule" },
    });
    await client.callTool({ name: "list_activity", arguments: {} });
    await client.callTool({ name: "get_daily_brief", arguments: {} });

    expect(api.createReminder).toHaveBeenCalledWith({
      title: "Test",
      notes: null,
      dueAt: null,
      timezone: null,
      priority: "medium",
    });
    expect(api.completeReminder).toHaveBeenCalledWith(id, true, now);
    expect(api.getReminder).toHaveBeenCalledWith(id);
    expect(api.previewOverdueReminderDeferral).toHaveBeenCalledWith({
      limit: 100,
      overdueBefore: now,
      priority: undefined,
      proposedDueAt: "2026-07-14T13:00:00.000Z",
      timezone: "America/New_York",
    });
    expect(api.updateReminder).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ expectedUpdatedAt: now, title: "Changed" }),
    );
    expect(api.trashReminder).toHaveBeenCalledWith(id, now);
    expect(api.restoreReminder).toHaveBeenCalledWith(id, now);
    expect(api.createTask).toHaveBeenCalledWith({
      title: "Plan task",
      dueAt: null,
      estimateMinutes: null,
      idempotencyKey: projectId,
      lifecycle: "open",
      notes: null,
      priority: "medium",
      scheduledAt: task.scheduledAt,
      tags: [],
      timezone: task.timezone,
      why: null,
    });
    expect(api.completeTask).toHaveBeenCalledWith(id, { expectedRevision: 1 });
    expect(api.trashTask).toHaveBeenCalledWith(id, { expectedRevision: 1 });
    expect(api.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        allDay: false,
        location: null,
        notes: null,
        visibility: "default",
      }),
    );
    expect(api.getEvent).toHaveBeenCalledWith(id);
    expect(api.createEventBlock).toHaveBeenCalledWith(id, {
      calendarId: id,
      expectedUpdatedAt: now,
      mode: "busy",
    });
    expect(api.updateEventBlock).toHaveBeenCalledWith(id, id, {
      expectedBlockUpdatedAt: now,
      expectedUpdatedAt: now,
      mode: "details",
    });
    expect(api.deleteEventBlock).toHaveBeenCalledWith(id, id, {
      expectedBlockUpdatedAt: now,
      expectedUpdatedAt: now,
    });
    expect(api.trashEvent).toHaveBeenCalledWith(id, {
      expectedBlockUpdatedAtById: {},
      expectedUpdatedAt: now,
    });
    expect(api.restoreEvent).toHaveBeenCalledWith(id, {
      expectedBlockUpdatedAtById: {},
      expectedUpdatedAt: now,
    });
    expect(api.upsertCalendarAttentionItem).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ kind: "upcoming", summary: "Prepare the agenda." }),
    );
    expect(api.previewCalendarCommitment).toHaveBeenCalledWith(
      expect.objectContaining({
        candidate: commitmentCandidate,
        requestedPolicy: "approved_rule",
      }),
    );
    expect(api.listActivityPage).toHaveBeenCalledWith({ cursor: undefined, limit: 50 });
    expect(api.proposeFinanceCategorizations).toHaveBeenCalledWith({
      cursor: "next-review-page",
      limit: 50,
      review: "needs_review",
    });
    expect(api.compareFinanceScenarios).toHaveBeenCalledWith(
      expect.objectContaining({
        alternatives: [],
        asOf: "2026-07-13",
        baseline: expect.objectContaining({
          label: "Baseline",
          monthlyIncome: 3_000,
          startingCash: 1_000,
        }),
        horizonMonths: 3,
      }),
    );
    expect(api.setFinanceBudgetPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        allocations: [{ categoryId: id, limit: 250 }],
        month: "2026-07",
        rationale: "Match current spending.",
      }),
    );
    expect(api.upsertFinanceAttentionItem).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ importance: "high", kind: "important" }),
    );
    expect(api.applyFinanceCategorizations).toHaveBeenCalledTimes(1);
    expect(api.answerFinanceQuestion).toHaveBeenCalledWith(
      id,
      {
        amount: 220,
        dueDate: null,
        kind: "reimbursable",
        payer: "Alex",
        rationale: "Alex owes their share.",
      },
      "f".repeat(64),
    );
    expect(api.listMailThreads).toHaveBeenCalledWith({
      accountIds: [accountId],
      limit: 100,
      mailboxId: id,
      query: "Test",
      unread: true,
    });
    expect(api.updateMailThread).toHaveBeenCalledWith(id, {
      expectedUpdatedAt: now,
      starred: true,
    });
    expect(api.bulkUpdateMail).toHaveBeenCalledWith({
      items: [{ expectedUpdatedAt: now, id }],
      unread: false,
    });
    expect(api.snoozeMailThread).toHaveBeenCalledWith(id, "2026-07-14T12:00:00.000Z");
    expect(api.unsnoozeMailThread).toHaveBeenCalledExactlyOnceWith(id);
    expect(api.upsertDomainProfile).toHaveBeenCalledWith(
      expect.objectContaining({ domain: "mail", status: "draft" }),
    );
    expect(api.previewMailRule).toHaveBeenCalledWith(
      expect.objectContaining({ sourceIds: [accountId] }),
    );
    expect(api.previewSavedMailRule).toHaveBeenCalledWith(id);
    expect(api.upsertMailAttentionItem).toHaveBeenCalledWith(
      id,
      expect.objectContaining({ importance: "high", kind: "important" }),
    );
    expect(api.updateMailRule).toHaveBeenCalledWith(id, {
      enabled: false,
      expectedVersion: 1,
    });

    const resources = await client.listResources();
    expect(resources.resources.map((resource) => resource.uri)).toEqual([
      "personal-os://agenda/today",
      "personal-os://brief/daily",
      "nohmi://context/self",
      "ui://nohmi/finances/budget",
      "ui://nohmi/finances/period-verification",
      "ui://nohmi/finances/review",
      "ui://nohmi/finances/snapshot",
    ]);
    const templates = await client.listResourceTemplates();
    expect(templates.resourceTemplates.map((template) => template.uriTemplate)).toEqual([
      "nohmi://setup/{domain}/{step}",
      "nohmi://guidance/{domain}",
    ]);
    const prompts = await client.listPrompts();
    expect(prompts.prompts.map((prompt) => prompt.name)).toEqual([
      "set_up_nohmi",
      "plan_today",
      "triage_mail",
      "prepare_calendar_commitment",
      "review_overdue_reminders",
      "review_finances",
      "weekly_review",
    ]);
    const snapshotPresentation = await client.readResource({ uri: "ui://nohmi/finances/snapshot" });
    expect(snapshotPresentation.contents[0]).toMatchObject({
      _meta: { ui: { prefersBorder: true } },
      mimeType: "text/html;profile=mcp-app",
      uri: "ui://nohmi/finances/snapshot",
    });
    const snapshotContent = snapshotPresentation.contents[0];
    const snapshotHtml = String(
      snapshotContent && "text" in snapshotContent ? snapshotContent.text : "",
    );
    expect(snapshotHtml).toContain("ui/initialize");
    expect(snapshotHtml).toContain("ui/notifications/tool-result");
    expect(snapshotHtml).not.toContain("<pre");
    expect(snapshotHtml).not.toContain("JSON.stringify(data.result");
    const agenda = await client.readResource({ uri: "personal-os://agenda/today" });
    const agendaContent = agenda.contents[0];
    expect(agendaContent && "text" in agendaContent).toBe(true);
    const value = JSON.parse(
      String(agendaContent && "text" in agendaContent && agendaContent.text),
    );
    expect(value).toMatchObject({
      from: "2026-07-13T04:00:00.000Z",
      to: "2026-07-14T04:00:00.000Z",
    });
    expect(value.events).toHaveLength(1);
    expect(value.reminders).toHaveLength(1);
    expect(api.listEvents).toHaveBeenLastCalledWith({ from: value.from, to: value.to });
    expect(api.listReminders).toHaveBeenLastCalledWith({ completed: false, dueBefore: value.to });
    const dailyBrief = await client.readResource({ uri: "personal-os://brief/daily" });
    const dailyBriefContent = dailyBrief.contents[0];
    expect(
      JSON.parse(
        String(dailyBriefContent && "text" in dailyBriefContent && dailyBriefContent.text),
      ),
    ).toEqual(brief);

    await client.close();
    await server.close();
  });

  it("uses the real current time when a clock is not injected", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-13T12:00:00.000Z"));
    const api = mockApi();
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      timeZone: "UTC",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const agenda = await client.readResource({ uri: "personal-os://agenda/today" });
    const content = agenda.contents[0];
    expect(content && "text" in content).toBe(true);
    expect(JSON.parse(String(content && "text" in content && content.text)).from).toBe(
      "2026-07-13T00:00:00.000Z",
    );
    await client.close();
    await server.close();
    vi.useRealTimers();
  });

  it("scopes each Today compatibility source independently", async () => {
    for (const expectation of [
      { events: 1, reminders: 0, scope: "calendar:read" },
      { events: 0, reminders: 1, scope: "reminders:read" },
    ] as const) {
      const api = mockApi();
      const server = createPersonalOsMcpServer({
        api: api as unknown as PersonalOsApiClient,
        now: () => new Date("2026-07-13T12:00:00.000Z"),
        scopes: new Set([expectation.scope]),
        timeZone: "UTC",
      });
      const client = new Client({ name: "test", version: "1.0.0" });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

      const agenda = await client.readResource({ uri: "personal-os://agenda/today" });
      const content = agenda.contents[0];
      const value = JSON.parse(String(content && "text" in content && content.text));
      expect(value.events).toHaveLength(expectation.events);
      expect(value.reminders).toHaveLength(expectation.reminders);

      await client.close();
      await server.close();
    }
  });

  it("teaches saving memory only to sessions that can save it", async () => {
    async function guidance(scopes: AccessScope[], readOnly = false) {
      const server = createPersonalOsMcpServer({
        api: mockApi() as unknown as PersonalOsApiClient,
        readOnly,
        scopes: new Set(scopes),
        timeZone: "UTC",
      });
      const client = new Client({ name: "test", version: "1.0.0" });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      const context = await client.callTool({ arguments: {}, name: "get_nohmi_context" });
      await client.close();
      await server.close();
      return (context.structuredContent as { result: { mcp: { memoryGuidance?: string[] } } })
        .result.mcp.memoryGuidance;
    }
    const saving = /save|saving|mark lasting/iu;

    const writer = await guidance(["knowledge:read", "knowledge:write"]);
    expect(writer).toEqual(expect.arrayContaining([expect.stringMatching(/^Save memory/u)]));
    for (const reader of [
      await guidance(["knowledge:read"]),
      await guidance(["knowledge:read", "knowledge:write"], true),
    ]) {
      expect(reader).toEqual(expect.arrayContaining([expect.stringMatching(/memory core/u)]));
      expect(reader?.filter((line) => saving.test(line))).toEqual([]);
    }
    expect(await guidance(["tasks:read"])).toBeUndefined();
  });

  it("filters task discovery by scopes and read-only posture while keeping typed nohmi metadata", async () => {
    const api = mockApi();
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      appBaseUrl: "https://app.example.com",
      readOnly: true,
      scopes: new Set(["tasks:read"]),
      timeZone: "America/New_York",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const tools = await client.listTools();
    const names = tools.tools.map((tool) => tool.name);
    expect(names).toContain("get_nohmi_context");
    expect(names).toEqual(
      expect.arrayContaining([
        "list_task_lists",
        "get_task_list",
        "list_task_projects",
        "get_task_project",
        "preview_task_project_move",
        "list_tasks",
        "get_task",
        "preview_task_move",
      ]),
    );
    expect(names).not.toContain("get_daily_brief");
    expect(names).not.toContain("create_task");
    expect(names).not.toContain("archive_task_list");
    expect(names).not.toContain("move_task_project");
    expect(names).not.toContain("trash_task");
    expect(names).not.toContain("list_mail");
    expect(tools.tools.every((tool) => tool.annotations?.readOnlyHint === true)).toBe(true);
    expect(tools.tools.find((tool) => tool.name === "get_nohmi_context")).toMatchObject({
      outputSchema: { type: "object" },
    });
    expect(tools.tools.find((tool) => tool.name === "get_nohmi_context")?._meta).not.toHaveProperty(
      "ui",
    );
    const resources = await client.listResources();
    expect(resources.resources.map((resource) => resource.uri)).not.toContainEqual(
      expect.stringMatching(/^ui:\/\/nohmi\/finances\//u),
    );

    const context = await client.callTool({ arguments: {}, name: "get_nohmi_context" });
    expect(context.structuredContent).toMatchObject({
      _nohmi: {
        domain: "assistant",
        links: { today: "https://app.example.com/today" },
        policy: "read_only",
        stage: "context",
      },
      result: {
        mcp: {
          availableTools: expect.arrayContaining(["get_nohmi_context", "list_tasks"]),
          readOnly: true,
        },
      },
    });

    await client.callTool({
      name: "preview_task_project_move",
      arguments: { destinationListId: accountId, expectedRevision: 1, id: projectId },
    });
    await client.callTool({
      name: "preview_task_move",
      arguments: { destinationListId: accountId, expectedRevision: 1, id },
    });
    expect(api.previewTaskProjectMove).toHaveBeenCalledWith(projectId, {
      destinationListId: accountId,
      expectedRevision: 1,
    });
    expect(api.previewTaskMove).toHaveBeenCalledWith(id, {
      destinationListId: accountId,
      expectedRevision: 1,
    });

    await client.close();
    await server.close();

    const writeOnlyServer = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      scopes: new Set(["tasks:write"]),
      timeZone: "UTC",
    });
    const writeOnlyClient = new Client({ name: "test", version: "1.0.0" });
    const [writeOnlyClientTransport, writeOnlyServerTransport] =
      InMemoryTransport.createLinkedPair();
    await Promise.all([
      writeOnlyServer.connect(writeOnlyServerTransport),
      writeOnlyClient.connect(writeOnlyClientTransport),
    ]);
    const writeOnlyNames = (await writeOnlyClient.listTools()).tools.map((tool) => tool.name);
    expect(writeOnlyNames).toContain("move_task");
    expect(writeOnlyNames).toContain("move_task_project");
    expect(writeOnlyNames).not.toContain("preview_task_move");
    expect(writeOnlyNames).not.toContain("preview_task_project_move");
    expect(writeOnlyNames).not.toContain("get_task");
    await writeOnlyClient.close();
    await writeOnlyServer.close();
  });

  it("exposes complete-workspace Finance status and maintenance intents", async () => {
    const api = mockApi();
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      appBaseUrl: "https://app.example.com",
      timeZone: "America/New_York",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const tools = await client.listTools();
    expect(tools.tools.find((tool) => tool.name === "get_finance_status")).toMatchObject({
      _meta: {
        "nohmi/domain": "finances",
        "nohmi/policy": "read_only",
        "nohmi/stage": "inspect",
      },
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
      inputSchema: { additionalProperties: false, properties: { scope: expect.any(Object) } },
    });
    expect(tools.tools.find((tool) => tool.name === "maintain_finances")).toMatchObject({
      _meta: {
        "nohmi/domain": "finances",
        "nohmi/policy": "approved_rule",
        "nohmi/stage": "commit",
      },
      annotations: {
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
        readOnlyHint: false,
      },
      inputSchema: { oneOf: expect.any(Array) },
    });
    expect(tools.tools.find((tool) => tool.name === "get_finance_ledger_challenge")).toMatchObject({
      _meta: { "nohmi/domain": "finances", "nohmi/policy": "read_only", "nohmi/stage": "inspect" },
      annotations: { readOnlyHint: true },
    });
    expect(
      tools.tools.find((tool) => tool.name === "submit_finance_ledger_challenge"),
    ).toMatchObject({
      _meta: {
        "nohmi/domain": "finances",
        "nohmi/policy": "approved_rule",
        "nohmi/stage": "commit",
      },
      annotations: { readOnlyHint: false },
    });
    expect(tools.tools.find((tool) => tool.name === "get_finance_period_review")).toMatchObject({
      _meta: {
        "nohmi/domain": "finances",
        "nohmi/policy": "read_only",
        "nohmi/stage": "inspect",
        ui: { resourceUri: "ui://nohmi/finances/period-verification" },
      },
      annotations: { readOnlyHint: true },
    });

    const maintenance = await client.callTool({
      arguments: { operation: "start" },
      name: "maintain_finances",
    });
    expect(api.maintainFinances).toHaveBeenCalledWith({
      operation: "start",
      scope: { type: "all_outstanding" },
    });
    expect(maintenance).toMatchObject({
      structuredContent: {
        _nohmi: {
          domain: "finances",
          links: { recovery: "https://app.example.com/settings?section=connections" },
          policy: "approved_rule",
          readOnly: false,
          stage: "commit",
        },
        data: {
          run: { id, status: "awaiting_agent_challenge" },
          challengeId: id,
          nextAction: { tool: "get_finance_ledger_challenge", arguments: { challengeId: id } },
          recovery: null,
        },
      },
    });

    await client.callTool({
      arguments: {
        operation: "start",
        scope: { start: "2026-08-01", end: "2026-08-31", type: "window" },
      },
      name: "maintain_finances",
    });
    expect(api.maintainFinances).toHaveBeenLastCalledWith({
      operation: "start",
      scope: { start: "2026-08-01", end: "2026-08-31", type: "window" },
    });
    await client.callTool({
      arguments: { scope: { entityType: "finance_transaction", id, type: "target" } },
      name: "get_finance_status",
    });
    expect(api.getFinanceStatus).toHaveBeenLastCalledWith({
      entityType: "finance_transaction",
      id,
      type: "target",
    });

    await client.callTool({ arguments: { challengeId: id }, name: "get_finance_ledger_challenge" });
    expect(api.getFinanceLedgerChallenge).toHaveBeenCalledWith(id, undefined);
    await client.callTool({
      arguments: {
        candidateRevision: `sha256:${"a".repeat(64)}`,
        challengeId: id,
        checked: [
          "mixed_merchants",
          "conflicting_evidence",
          "rule_breadth",
          "prior_corrections",
          "unusual_amounts",
          "reimbursements",
          "refunds_and_transfers",
          "duplicates_and_reversals",
          "allocation_integrity",
          "vague_categories",
          "stale_profile_and_budget_facts",
          "misleading_unresolved_totals",
        ],
        findings: [],
        reviewedItemIds: [],
        rubricVersion: "finance-ledger-challenge-v1",
      },
      name: "submit_finance_ledger_challenge",
    });
    expect(api.submitFinanceLedgerChallenge).toHaveBeenCalledOnce();
    await client.callTool({ arguments: { reviewId: id }, name: "get_finance_period_review" });
    expect(api.getFinancePeriodReviewPresentation).toHaveBeenCalledWith(id);
    await client.callTool({ arguments: {}, name: "list_finance_reimbursements" });
    expect(api.listFinanceReimbursements).toHaveBeenCalledOnce();
    await client.callTool({
      arguments: {
        allocationId: id,
        dueDate: null,
        evidence: {
          sourceRefs: [
            {
              accountId,
              provider: "plaid",
              remoteId: "transaction-1",
              revision: now,
              sourceType: "finance_transaction",
            },
          ],
          summary: "The receipt identifies a shared purchase.",
        },
        expectedAmount: 12,
        operation: "create",
        payer: "Alex",
        rationale: "Track the expected shared-expense repayment.",
      },
      name: "reconcile_finance_reimbursement",
    });
    expect(api.reconcileFinanceReimbursement).toHaveBeenCalledOnce();
    await client.callTool({
      arguments: { answer: "Confirmed", id, expectedQuestionRevision: "f".repeat(64) },
      name: "resolve_finance_review",
    });
    await client.callTool({
      arguments: {
        categoryId: id,
        confidence: 1,
        expectedTransactionUpdatedAt: now,
        id,
        learnMerchant: "suggest",
        rationale: "Known merchant history.",
        transactionId: accountId,
        expectedQuestionRevision: "f".repeat(64),
      },
      name: "resolve_finance_review",
    });
    expect(api.answerFinanceQuestion).toHaveBeenCalledTimes(2);
    await client.callTool({
      arguments: {
        allocations: [
          {
            amount: 12,
            categoryId: id,
            rationale: "Receipt allocation.",
            treatment: "personal",
          },
        ],
        expectedTransactionUpdatedAt: now,
        id: accountId,
        rationale: "One-off receipt breakdown.",
      },
      name: "set_finance_transaction_breakdown",
    });
    expect(api.setFinanceTransactionBreakdown).toHaveBeenCalledWith(accountId, {
      allocations: [
        {
          amount: 12,
          categoryId: id,
          rationale: "Receipt allocation.",
          treatment: "personal",
        },
      ],
      expectedTransactionUpdatedAt: now,
      futureRule: null,
      rationale: "One-off receipt breakdown.",
    });
    await client.callTool({
      arguments: { id, expectedRevision: 3, status: "active" },
      name: "update_finance_income_stream",
    });
    expect(api.updateFinanceIncomeStream).toHaveBeenCalledWith(id, {
      expectedRevision: 3,
      status: "active",
    });
    const schedule = {
      cadence: "semimonthly",
      nextDate: "2026-12-31",
      semimonthlyDays: [15, 31],
    };
    await client.callTool({
      arguments: { id, expectedRevision: 3, status: "active", schedule },
      name: "update_finance_income_stream",
    });
    expect(api.updateFinanceIncomeStream).toHaveBeenLastCalledWith(id, {
      expectedRevision: 3,
      status: "active",
      schedule,
    });
    await client.callTool({
      arguments: {
        effectiveDate: "2026-07-01",
        employer: null,
        employmentType: null,
        expectedNetPay: null,
        grossAnnualIncome: null,
        nextPayday: null,
        payAccountId: null,
        payFrequency: null,
        role: null,
      },
      name: "update_finance_profile",
    });
    expect(api.updateFinanceProfile).toHaveBeenCalledOnce();

    const unsupported = await client.callTool({
      arguments: { batch: 5, operation: "start", scope: { type: "all_outstanding" } },
      name: "maintain_finances",
    });
    expect(unsupported.isError).toBe(true);
    for (const arguments_ of [
      { operation: "submit_judgments", runId: id, expectedVersion: 1, judgments: [] },
      { operation: "submit_audit", runId: id, expectedVersion: 1, findings: [] },
      { operation: "start", scope: { type: "since", from: "2026-08-01" } },
      { operation: "start", scope: { type: "account", accountId: id } },
    ]) {
      const rejected = await client.callTool({ name: "maintain_finances", arguments: arguments_ });
      expect(rejected.isError).toBe(true);
    }
    expect(api.maintainFinances).toHaveBeenCalledTimes(2);

    await client.close();
    await server.close();
  });

  it("exposes Mail stewardship as two stateless API intents", async () => {
    const api = mockApi();
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      appBaseUrl: "https://app.example.com",
      scopes: new Set(["mail:read", "mail:write"]),
      timeZone: "America/New_York",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const tools = await client.listTools();
    expect(tools.tools.find((tool) => tool.name === "get_mail_status")).toMatchObject({
      _meta: {
        "nohmi/domain": "mail",
        "nohmi/policy": "read_only",
        "nohmi/stage": "inspect",
      },
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
    });
    const maintainMail = tools.tools.find((tool) => tool.name === "maintain_mail");
    expect(maintainMail?.description).toMatch(/memory section/);
    expect(maintainMail?.description).not.toMatch(/has no memory/);
    expect(maintainMail).toMatchObject({
      _meta: {
        "nohmi/domain": "mail",
        "nohmi/policy": "approved_rule",
        "nohmi/stage": "commit",
      },
      annotations: {
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
        readOnlyHint: false,
      },
    });

    const status = await client.callTool({ arguments: {}, name: "get_mail_status" });
    expect(api.getMailStatus).toHaveBeenCalledTimes(1);
    expect(status.structuredContent).toMatchObject({ result: { domain: "mail" } });

    const maintenance = await client.callTool({
      arguments: { scope: { type: "all_outstanding" } },
      name: "maintain_mail",
    });
    expect(api.maintainMail).toHaveBeenCalledTimes(1);
    expect(api.maintainMail).toHaveBeenCalledWith({ scope: { type: "all_outstanding" } });
    expect(maintenance.structuredContent).toMatchObject({
      result: { run: { domain: "mail", status: "completed_with_questions" } },
    });

    await client.close();
    await server.close();
  });

  it("preserves Finance maintenance API errors at the durable handoff boundary", async () => {
    const api = mockApi();
    api.maintainFinances.mockRejectedValueOnce(
      new ApiClientError({
        code: "conflict",
        details: { activeRunId: id },
        message: "A Finance maintenance run is already active.",
        requestId: "finance-maintenance-request-123",
        status: 409,
      }),
    );
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      appBaseUrl: "https://app.example.com",
      timeZone: "America/New_York",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const response = await client.callTool({
      arguments: { operation: "start" },
      name: "maintain_finances",
    });
    const expectedError = {
      code: "conflict",
      details: { activeRunId: id },
      message: "A Finance maintenance run is already active.",
      requestId: "finance-maintenance-request-123",
      status: 409,
    };
    expect(response).toMatchObject({
      isError: true,
      structuredContent: {
        _nohmi: { domain: "finances", policy: "approved_rule", stage: "commit" },
        error: expectedError,
      },
    });
    expect(response.content).toEqual([
      { text: JSON.stringify({ error: expectedError }, null, 2), type: "text" },
    ]);

    await client.close();
    await server.close();
  });

  it("keeps account-scoped Finance synchronization autonomous when individual sources fail", async () => {
    const thirdAccountId = "33333333-3333-4333-8333-333333333333";
    const api = mockApi();
    api.syncFinanceAccount
      .mockResolvedValueOnce({ synced: true })
      .mockRejectedValueOnce(new Error("Provider authorization expired."))
      .mockRejectedValueOnce("Provider unavailable");
    api.maintainFinances.mockRejectedValueOnce(new Error("Unexpected maintenance failure."));
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      timeZone: "America/New_York",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const response = await client.callTool({
      arguments: {
        accountIds: [id, accountId, thirdAccountId],
        idempotencyKey: "sync-three-accounts",
      },
      name: "sync_finance_accounts",
    });
    expect(response.structuredContent).toMatchObject({
      data: { syncedAccountIds: [id] },
      diagnostics: {
        issues: [
          {
            affectedWork: [accountId],
            plainLanguage: "Provider authorization expired.",
            unaffectedWork: [id, thirdAccountId],
          },
          {
            affectedWork: [thirdAccountId],
            plainLanguage: "This account did not sync.",
            unaffectedWork: [id, accountId],
          },
        ],
      },
    });
    expect(api.syncFinanceAccount).toHaveBeenCalledTimes(3);
    const syncText = response.content.find((block) => block.type === "text");
    expect(syncText?.type).toBe("text");
    const { _nohmi: syncMetadata, ...syncPayload } = response.structuredContent as Record<
      string,
      unknown
    >;
    expect(JSON.parse(syncText?.text as string)).toEqual(syncPayload);

    const healthySync = await client.callTool({
      arguments: { accountIds: [id], idempotencyKey: "sync-one-account" },
      name: "sync_finance_accounts",
    });
    expect(healthySync.structuredContent).not.toHaveProperty("diagnostics");

    const unexpected = await client.callTool({
      arguments: { operation: "start" },
      name: "maintain_finances",
    });
    expect(unexpected.isError).toBe(true);

    const profile = await client.callTool({ arguments: {}, name: "get_financial_profile" });
    const profileText = profile.content.find((block) => block.type === "text");
    expect(profileText?.type).toBe("text");
    expect(JSON.parse(profileText?.text as string)).toMatchObject({
      communication: {
        headline: "Financial profile needs one answer.",
        nextQuestion: { prompt: "What is your monthly take-home pay?" },
      },
      outcome: "work_remaining",
      remainingWork: { categories: ["profile"], count: 1 },
    });

    await client.close();
    await server.close();
  });

  it("renders the Finance review prompt without a maintenance handoff on read-only or status-only access", async () => {
    const limitedAccessOptions: Array<{ readOnly: boolean; scopes: Set<AccessScope> }> = [
      { readOnly: true, scopes: new Set(["finances:read", "finances:maintain"]) },
      { readOnly: false, scopes: new Set(["finances:read"]) },
      { readOnly: false, scopes: new Set(["finances:read", "finances:write"]) },
    ];
    for (const options of limitedAccessOptions) {
      const api = mockApi();
      const server = createPersonalOsMcpServer({
        api: api as unknown as PersonalOsApiClient,
        ...options,
        timeZone: "America/New_York",
      });
      const client = new Client({ name: "test", version: "1.0.0" });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

      const prompts = await client.listPrompts();
      expect(prompts.prompts.map((prompt) => prompt.name)).toContain("review_finances");
      const prompt = await client.getPrompt({ arguments: {}, name: "review_finances" });
      const text =
        prompt.messages[0]?.content.type === "text" ? prompt.messages[0].content.text : "";
      expect(text).toContain("get_finance_status");
      expect(text).toContain("Present pending work");
      expect(text).not.toContain("maintain_finances");
      expect((await client.listTools()).tools.map((tool) => tool.name)).not.toContain(
        "maintain_finances",
      );

      await client.close();
      await server.close();
    }
  });

  it("preserves structured Mail API partial-effect errors at the tool boundary", async () => {
    const api = mockApi();
    api.updateMailThread.mockRejectedValueOnce(
      new ApiClientError({
        code: "provider_partial_effect",
        details: {
          accountId,
          partialEffect: true,
          remoteThreadId: "remote-thread-1",
          repairAction: "reconnect_then_sync_mail_account",
        },
        message:
          "The provider update may have committed, but nohmi could not persist rotated credentials.",
        requestId: "mail-request-123",
        status: 502,
      }),
    );
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      now: () => new Date("2026-07-13T16:00:00.000Z"),
      timeZone: "America/New_York",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const response = await client.callTool({
      arguments: { expectedUpdatedAt: now, id, unread: false },
      name: "update_mail",
    });
    const expectedError = {
      code: "provider_partial_effect",
      details: {
        accountId,
        partialEffect: true,
        remoteThreadId: "remote-thread-1",
        repairAction: "reconnect_then_sync_mail_account",
      },
      message:
        "The provider update may have committed, but nohmi could not persist rotated credentials.",
      requestId: "mail-request-123",
      status: 502,
    };
    expect(response).toMatchObject({
      isError: true,
      structuredContent: { error: expectedError },
    });
    expect(response.content).toEqual([
      { text: JSON.stringify({ error: expectedError }, null, 2), type: "text" },
    ]);

    await client.close();
    await server.close();
  });

  it("preserves structured Calendar API partial-effect errors at the tool boundary", async () => {
    const api = mockApi();
    api.updateEvent.mockRejectedValueOnce(
      new ApiClientError({
        code: "provider_partial_effect",
        details: {
          completedEffects: [
            {
              action: "update",
              calendarId: id,
              eventId: id,
              provider: "google",
              remoteEventId: "remote-event-1",
              role: "source",
            },
          ],
          operation: "update_event",
          partialEffect: true,
          pendingEffects: [],
          provider: "google",
          recovery: "Synchronize Calendar before retrying.",
          remoteEventId: "remote-event-1",
        },
        message:
          "The provider event changed, but nohmi could not finish its local Calendar projection.",
        requestId: "calendar-request-123",
        status: 502,
      }),
    );
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      now: () => new Date("2026-07-13T16:00:00.000Z"),
      timeZone: "America/New_York",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const response = await client.callTool({
      arguments: {
        expectedBlockUpdatedAtById: {},
        expectedUpdatedAt: now,
        id,
        title: "Updated focus",
      },
      name: "update_event",
    });
    const expectedError = {
      code: "provider_partial_effect",
      details: {
        completedEffects: [
          {
            action: "update",
            calendarId: id,
            eventId: id,
            provider: "google",
            remoteEventId: "remote-event-1",
            role: "source",
          },
        ],
        operation: "update_event",
        partialEffect: true,
        pendingEffects: [],
        provider: "google",
        recovery: "Synchronize Calendar before retrying.",
        remoteEventId: "remote-event-1",
      },
      message:
        "The provider event changed, but nohmi could not finish its local Calendar projection.",
      requestId: "calendar-request-123",
      status: 502,
    };
    expect(response).toMatchObject({
      isError: true,
      structuredContent: { error: expectedError },
    });
    expect(response.content).toEqual([
      { text: JSON.stringify({ error: expectedError }, null, 2), type: "text" },
    ]);

    await client.close();
    await server.close();
  });

  it("preserves structured Finance conflicts at the proposal tool boundary", async () => {
    const api = mockApi();
    api.proposeFinanceCategorizations.mockRejectedValueOnce(
      new ApiClientError({
        code: "conflict",
        details: { currentCursor: "opaque-current" },
        message: "The Finance proposal page changed.",
        requestId: "finance-request-123",
        status: 409,
      }),
    );
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      now: () => new Date("2026-07-13T16:00:00.000Z"),
      timeZone: "America/New_York",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const response = await client.callTool({
      arguments: { cursor: "opaque-stale" },
      name: "propose_finance_categorizations",
    });
    expect(response).toMatchObject({
      isError: true,
      structuredContent: {
        error: {
          code: "conflict",
          details: { currentCursor: "opaque-current" },
          message: "The Finance proposal page changed.",
          requestId: "finance-request-123",
          status: 409,
        },
      },
    });

    await client.close();
    await server.close();
  });

  it("preserves domain profile validation errors at the shared setup tool boundary", async () => {
    const api = mockApi();
    api.upsertDomainProfile.mockRejectedValueOnce(
      new ApiClientError({
        code: "invalid_request",
        details: {
          domain: "mail",
          reason: "source_disconnected",
          sourceIds: [accountId],
        },
        message: "Active Mail setup requires an owned connected Mail source.",
        requestId: "profile-request-123",
        status: 400,
      }),
    );
    const server = createPersonalOsMcpServer({
      api: api as unknown as PersonalOsApiClient,
      now: () => new Date("2026-07-13T16:00:00.000Z"),
      timeZone: "America/New_York",
    });
    const client = new Client({ name: "test", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const response = await client.callTool({
      arguments: {
        categories: [],
        domain: "mail",
        instructions: [],
        objective: "Keep a focused inbox.",
        preferences: {},
        sourceContexts: [
          {
            notes: null,
            purpose: "Primary inbox",
            sourceId: accountId,
            sourceLabel: "Personal",
          },
        ],
        status: "active",
        summary: "Only high-signal mail stays visible.",
      },
      name: "save_domain_profile",
    });
    const expectedError = {
      code: "invalid_request",
      details: {
        domain: "mail",
        reason: "source_disconnected",
        sourceIds: [accountId],
      },
      message: "Active Mail setup requires an owned connected Mail source.",
      requestId: "profile-request-123",
      status: 400,
    };
    expect(response).toMatchObject({
      isError: true,
      structuredContent: { error: expectedError },
    });
    expect(response.content).toEqual([
      { text: JSON.stringify({ error: expectedError }, null, 2), type: "text" },
    ]);

    await client.close();
    await server.close();
  });

  it("exposes the Today glance as a thin read-only tool behind today:read", async () => {
    const glance = {
      version: 1,
      verdict: { kind: "clear", count: 0, lastCheckedAt: "2026-12-07T11:10:00.000Z" },
      needsYou: [],
    };
    const api = { ...mockApi(), getTodayGlance: vi.fn(async () => glance) };
    async function connect(scopes: string[]) {
      const server = createPersonalOsMcpServer({
        api: api as unknown as PersonalOsApiClient,
        appBaseUrl: "https://app.example.com",
        readOnly: true,
        scopes: new Set(scopes) as never,
        timeZone: "America/New_York",
      });
      const client = new Client({ name: "test", version: "1.0.0" });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      return { client, server };
    }

    const granted = await connect(["today:read"]);
    const tool = (await granted.client.listTools()).tools.find(
      (entry) => entry.name === "get_today_glance",
    );
    expect(tool?.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    const called = await granted.client.callTool({ name: "get_today_glance", arguments: {} });
    expect(api.getTodayGlance).toHaveBeenCalledTimes(1);
    expect(called.structuredContent).toMatchObject({ result: glance });
    await granted.client.close();
    await granted.server.close();

    const withheld = await connect(["tasks:read", "mail:read"]);
    expect((await withheld.client.listTools()).tools.map((entry) => entry.name)).not.toContain(
      "get_today_glance",
    );
    await withheld.client.close();
    await withheld.server.close();
  });
});
