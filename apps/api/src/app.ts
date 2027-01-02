import { randomUUID } from "node:crypto";
import {
  createDropboxConnector,
  createGoogleConnector,
  createICloudConnector,
  createPlaidConnector,
  createPlaidWebhookVerifier,
  createTwilioConnector,
  createXConnector,
} from "@personal-os/connectors";
import { financeOnboardingLegacyAccess, mailThreads } from "@personal-os/database";
import {
  type AgentConnectionGuide,
  assistantDomains,
  calendarHostScopes,
  connectionProblemsSchema,
  coordinatorHostScopes,
  desktopActivityQuerySchema,
  featureAccessPolicies,
  managedMailHostScopes,
  notesHostScopes,
  tasksHostScopes,
} from "@personal-os/domain";
import { and, eq, isNull, sql } from "drizzle-orm";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie } from "hono/cookie";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { createAgentAccessWorkItemService } from "./agents/access-work-items.js";
import { createAgentAccountService } from "./agents/account-service.js";
import { createAssistantService } from "./agents/assistant-service.js";
import { createAutomationHostService } from "./agents/automation-host-service.js";
import { createCoordinatorHostService } from "./agents/coordinator-host-service.js";
import { createCustomAutomationService } from "./agents/custom-automation-service.js";
import { createExecutionPolicyService } from "./agents/execution-policy-service.js";
import { createAgentOverviewService } from "./agents/overview-service.js";
import { createAgentSetupService, workspaceAgentHost } from "./agents/setup-service.js";
import { createWorkspaceMaintenanceService } from "./agents/workspace-maintenance-service.js";
import { createAppearanceService } from "./appearance-service.js";
import { createAuditService } from "./audit.js";
import { createAccountDeletionService } from "./auth/account-deletion-service.js";
import { createAccountEmails } from "./auth/account-emails.js";
import { type AuthenticatedPrincipal, requireEntitledRoute } from "./auth/account-entitlements.js";
import { createConnectionAccessService } from "./auth/connection-access-service.js";
import { invitationPhoneVerification } from "./auth/invitation-phone.js";
import { createResourceGrants } from "./auth/oauth-resource-grants.js";
import { createAuthService } from "./auth/service.js";
import { createWaitlist } from "./auth/waitlist.js";
import { type BackgroundJobs, createBackgroundJobs } from "./background-jobs.js";
import {
  createCalendarAgentHostService,
  createCalendarAgentService,
} from "./calendar/agent-service.js";
import { calendarProviderReconciliationLog } from "./calendar/provider-log.js";
import { createCalendarService } from "./calendar/service.js";
import { createCalendarStewardshipService } from "./calendar/stewardship-service.js";
import { createCalendarTodayService } from "./calendar/today-service.js";
import { createCloudStorageFilesService } from "./cloud-storage/files-service.js";
import { createICloudService } from "./cloud-storage/icloud-service.js";
import { createCloudStorageService } from "./cloud-storage/service.js";
import { createDesktopActivityService } from "./computers/desktop-activity-service.js";
import { createDesktopReleaseService } from "./computers/desktop-release-service.js";
import { createComputerService } from "./computers/service.js";
import { officialAgentSkill } from "./config.js";
import { findConnectionProblems } from "./connectors/connection-problems.js";
import { createGooglePubSubAuth } from "./connectors/google-pubsub-auth.js";
import { createPinterestService } from "./connectors/pinterest-service.js";
import { createConnectorService } from "./connectors/service.js";
import { createXBookmarksService } from "./connectors/x-bookmarks-service.js";
import { createEmailDelivery } from "./email-delivery.js";
import { AppError, errorResponse } from "./errors.js";
import { createFinanceActionService } from "./finance/action-service.js";
import { createFinanceActivityService } from "./finance/activity-service.js";
import { createFinanceAgentStepsService } from "./finance/agent-steps-service.js";
import { createFinanceAttentionService } from "./finance/attention-service.js";
import { createFinanceBalanceHistoryService } from "./finance/balance-history-service.js";
import { createFinanceBudgetBaselineQualificationService } from "./finance/baseline-qualification-service.js";
import { createFinanceBudgetCloseService } from "./finance/budget-close-service.js";
import { createFinanceBudgetPolicyService } from "./finance/budget-policy-service.js";
import { createFinanceChallengeExpiry } from "./finance/challenge-expiry.js";
import { createFinanceChallengeService } from "./finance/challenge-service.js";
import { loadFinanceAuthorization } from "./finance/context.js";
import { createFinanceContextualQuestionService } from "./finance/contextual-question-service.js";
import {
  type ContextualPrincipal,
  contextualTransaction,
} from "./finance/contextual-question-store.js";
import { createFinanceConversationEvidenceService } from "./finance/conversation-evidence-service.js";
import { createFinanceConversationService } from "./finance/conversation-persistence.js";
import { createFinanceConversationUnreadService } from "./finance/conversation-unread-service.js";
import { createFinanceDiagnosticsService } from "./finance/diagnostics-service.js";
import { createFinanceEvidenceRefreshService } from "./finance/evidence-refresh-service.js";
import { createFinanceForecastScoringService } from "./finance/forecast-scoring-service.js";
import { createFinanceGlanceService } from "./finance/glance-service.js";
import { createFinanceHostDispatcher } from "./finance/host-dispatcher.js";
import { createFinanceMailAccountsService } from "./finance/mail-accounts-service.js";
import { createFinanceMaintenanceExecutionService } from "./finance/maintenance-execution-service.js";
import { createFinanceMaintenanceIntentService } from "./finance/maintenance-intent-service.js";
import { createFinanceMaintenanceService } from "./finance/maintenance-service.js";
import { createFinanceMonthsService } from "./finance/months-service.js";
import {
  createFinanceNotificationDispatcher,
  runFinanceReconciliationStages,
} from "./finance/notification-runtime.js";
import { createFinanceOnboardingEvidenceLoader } from "./finance/onboarding-evidence.js";
import { createFinanceOnboardingRepository } from "./finance/onboarding-repository.js";
import { createFinanceOnboardingService } from "./finance/onboarding-service.js";
import { createFinanceOpeningPositionService } from "./finance/opening-position-service.js";
import { createFinancePaydayService } from "./finance/payday-service.js";
import { createFinancePeriodReviewService } from "./finance/period-review-service.js";
import { createFinancePersonFactQuestions } from "./finance/person-fact-questions.js";
import { createFinancePersonFactsService } from "./finance/person-facts-service.js";
import { createFinancePlaybookService } from "./finance/playbook-service.js";
import { createFinancePositionService } from "./finance/position-service.js";
import { createFinanceProviderItemService } from "./finance/provider-item-service.js";
import { createFinanceReviewBacklogService } from "./finance/review-backlog-service.js";
import { createFinanceReviewBatchService } from "./finance/review-batch-service.js";
import { createFinanceService } from "./finance/service.js";
import { createFinanceSetupDraftService } from "./finance/setup-draft-service.js";
import { createFinanceSmsAcknowledgementDispatcher } from "./finance/sms-acknowledgement.js";
import { createFinanceSmsPort } from "./finance/sms-answer-port.js";
import { createFinanceSmsApprovalService } from "./finance/sms-approval-service.js";
import { createFinanceSmsContextDispatcher } from "./finance/sms-context-dispatcher.js";
import { createFinanceSpendingService } from "./finance/spending-service.js";
import { createFinanceStatedDecisionService } from "./finance/stated-decision-service.js";
import { createFinanceStatusService } from "./finance/status-service.js";
import { resolveFinanceWorks } from "./finance/work-resolver.js";
import { createGoalsService } from "./goals/service.js";
import { createKnowledgeContextService } from "./knowledge/context-service.js";
import { createKnowledgeCoreService } from "./knowledge/core-service.js";
import { createKnowledgeExportService } from "./knowledge/export-service.js";
import { createKnowledgeLifecycleService } from "./knowledge/lifecycle-service.js";
import { createKnowledgePurgeService } from "./knowledge/purge-service.js";
import { createKnowledgeRecordService } from "./knowledge/record-service.js";
import { createKnowledgeSearchService } from "./knowledge/search-service.js";
import { createKnowledgeTagService } from "./knowledge/tag-service.js";
import { createKnowledgeWorkflowMemory } from "./knowledge/workflow-memory.js";
import { createManagedMailHostService } from "./mail/host-service.js";
import { createMailMaintenanceService } from "./mail/maintenance-service.js";
import { createManagedMailNoticeDispatcher } from "./mail/managed-notices.js";
import { createMailService } from "./mail/service.js";
import { createMailStewardshipService } from "./mail/stewardship-service.js";
import { createNotesAgentHostService } from "./notes/agent-host.js";
import { createNoteFiles } from "./notes/files.js";
import { createNoteRecords } from "./notes/records.js";
import { createNotesService } from "./notes/service.js";
import { createNoteUpkeep } from "./notes/upkeep.js";
import { createNativePushRuntime } from "./notifications/native-push-runtime.js";
import { createNativePushService } from "./notifications/native-push-service.js";
import { createApnsTransport } from "./notifications/native-push-transport.js";
import { createNotificationService } from "./notifications/service.js";
import { createWorkspaceAlerts } from "./notifications/workspace-alerts.js";
import { createOpenApiDocument } from "./openapi.js";
import { qaFixtureClockEnabled } from "./qa/fixture-clock.js";
import { createLocalManagerDemo } from "./qa/local-manager-demo.js";
import { createFixedWindowRateLimiter } from "./rate-limit.js";
import { readinessPayload } from "./release-revision.js";
import { registerActiveReminderRoutes } from "./routes/active-reminders.js";
import { registerAgentAccountRoutes } from "./routes/agent-accounts.js";
import { registerAgentOverviewRoutes } from "./routes/agent-overview.js";
import { registerAgentSetupRoutes } from "./routes/agent-setup.js";
import { registerAppearanceRoutes } from "./routes/appearances.js";
import { registerAssistantRoutes } from "./routes/assistant.js";
import { registerAuditRoutes } from "./routes/audit.js";
import { registerAccountRoutes, registerSignInRoutes } from "./routes/auth.js";
import { registerAutomationHostRoutes } from "./routes/automation-hosts.js";
import { registerCalendarRoutes } from "./routes/calendar.js";
import { registerCalendarAgentRoutes } from "./routes/calendar-agent.js";
import { registerCloudStorageRoutes } from "./routes/cloud-storage.js";
import { registerComputerReportRoutes, registerComputerRoutes } from "./routes/computers.js";
import { registerConnectorCallbackRoutes, registerConnectorRoutes } from "./routes/connectors.js";
import { registerCoordinatorHostRoutes } from "./routes/coordinator-hosts.js";
import { registerCustomAutomationRoutes } from "./routes/custom-automations.js";
import { registerDailyBriefRoutes } from "./routes/daily-brief.js";
import { registerDecisionDeferrals } from "./routes/decision-deferrals.js";
import { registerFinanceActivityRoutes } from "./routes/finance-activity.js";
import { registerFinanceAgentStepsRoutes } from "./routes/finance-agent-steps.js";
import { registerFinanceAttentionRoutes } from "./routes/finance-attention.js";
import { registerFinanceBalanceHistoryRoutes } from "./routes/finance-balance-history.js";
import { registerFinanceConversationRoutes } from "./routes/finance-conversation.js";
import { registerFinanceConversationEvidenceRoutes } from "./routes/finance-conversation-evidence.js";
import { registerFinanceConversationUnreadRoutes } from "./routes/finance-conversation-unread.js";
import { registerFinanceGlanceRoutes } from "./routes/finance-glance.js";
import { registerFinanceMaintenanceExecutionRoutes } from "./routes/finance-maintenance-execution.js";
import { registerFinanceMonthCloseRoutes } from "./routes/finance-month-close.js";
import { registerFinanceMonthsRoutes } from "./routes/finance-months.js";
import { registerFinanceOnboardingRoutes } from "./routes/finance-onboarding.js";
import { registerFinancePaydayRoutes } from "./routes/finance-payday.js";
import { registerFinancePersonFactRoutes } from "./routes/finance-person-facts.js";
import { registerFinanceSetupDraftRoutes } from "./routes/finance-setup-draft.js";
import { registerFinanceSetupMailAccountRoutes } from "./routes/finance-setup-mail-accounts.js";
import { registerFinanceStatedDecisionRoutes } from "./routes/finance-stated-decisions.js";
import { registerFinanceRoutes } from "./routes/finances.js";
import { registerGoalsRoutes } from "./routes/goals.js";
import { registerHabitRoutes } from "./routes/habits.js";
import { registerKnowledgeRoutes } from "./routes/knowledge.js";
import { registerMailRoutes } from "./routes/mail.js";
import { registerManagedMailHostRoutes } from "./routes/mail-hosts.js";
import { registerMailStewardshipRoutes } from "./routes/mail-stewardship.js";
import { registerManagerConversationRoutes } from "./routes/manager-conversation.js";
import { registerNativePushRoutes } from "./routes/native-push.js";
import { registerNotesRoutes } from "./routes/notes.js";
import { registerNotificationRoutes } from "./routes/notifications.js";
import { registerOAuthApprovalRoutes, registerOAuthRoutes } from "./routes/oauth.js";
import { registerObservationRoutes } from "./routes/observations.js";
import { registerOpenDecisions } from "./routes/open-decisions.js";
import { registerPinterestRoutes } from "./routes/pinterest.js";
import { registerPlaidWebhookRoutes } from "./routes/plaid-webhooks.js";
import { registerReminderRoutes } from "./routes/reminders.js";
import { registerRitualRoutes } from "./routes/rituals.js";
import {
  registerScheduleProposals,
  scheduleProposalPreparer,
} from "./routes/schedule-proposals.js";
import { registerSharingRoutes } from "./routes/sharing.js";
import { registerSpecialistRequests } from "./routes/specialist-requests.js";
import { requestSource, requireHuman, requireScope } from "./routes/support.js";
import { registerTaskListRoutes } from "./routes/task-lists.js";
import { registerTaskProjectRoutes } from "./routes/task-projects.js";
import { registerTaskTemplateRoutes } from "./routes/task-templates.js";
import { registerTaskWorkspaceRoutes } from "./routes/task-workspace.js";
import { registerTaskRoutes } from "./routes/tasks.js";
import { registerTasksAgentRoutes } from "./routes/tasks-agent.js";
import { registerTextingRoutes } from "./routes/texting.js";
import { registerTextingAgentRoutes } from "./routes/texting-agent.js";
import { registerTextingRecoveryRoutes } from "./routes/texting-recovery.js";
import { registerTodayDashboard } from "./routes/today-dashboard.js";
import { registerTodayGlance } from "./routes/today-glance.js";
import { registerTodaySetup, workspaceSetUpSignal } from "./routes/today-setup.js";
import { registerWaitlistRoutes } from "./routes/waitlist.js";
import { registerWeekPlanRoutes } from "./routes/week-plan.js";
import { registerWeeklyReview } from "./routes/weekly-review.js";
import { registerWorkspaceAgentChatRoutes } from "./routes/workspace-agent-chat.js";
import { registerWorkspaceSearchRoutes } from "./routes/workspace-search.js";
import { registerXBookmarkRoutes } from "./routes/x-bookmarks.js";
import { secretMatches } from "./security.js";
import { createActiveReminderService } from "./tasks/active-reminder-service.js";
import { createTasksAgentHostService, createTasksAgentService } from "./tasks/agent-service.js";
import { createDueTasks } from "./tasks/due-tasks.js";
import { createHabitService } from "./tasks/habit-service.js";
import { createTaskListService } from "./tasks/list-service.js";
import { createTaskProjectService } from "./tasks/project-service.js";
import { createReminderService } from "./tasks/reminder-service.js";
import { createTaskService } from "./tasks/service.js";
import { createSharingService } from "./tasks/sharing-service.js";
import { createTaskTemplateService } from "./tasks/template-service.js";
import { createTaskWorkspaceService } from "./tasks/workspace-service.js";
import { createTextingAgentDispatcher } from "./texting/agent-dispatcher.js";
import { createTextingAgentNotices } from "./texting/agent-notices.js";
import { createTextingAgentService } from "./texting/agent-service.js";
import { createTextingRecoveryDispatcher } from "./texting/recovery-dispatcher.js";
import { createTextingRecoveryRuntime } from "./texting/recovery-runtime.js";
import { createTextingRecoveryService } from "./texting/recovery-service.js";
import { createTextingService } from "./texting/service.js";
import { createSmsAdmission, createSmsApprovalAdmission } from "./texting/sms-admission.js";
import { listClosingChoices } from "./today/choices.js";
import {
  createDailyBriefService,
  listAllIncompleteReminders,
} from "./today/daily-brief-service.js";
import { createDashboardNotices } from "./today/dashboard-notices.js";
import { createTodayGlanceWiring } from "./today/glance-wiring.js";
import { createTodayBriefingBody } from "./today/morning-briefing.js";
import { createOpenDecisionsService } from "./today/open-decisions-service.js";
import { createRitualService } from "./today/ritual-service.js";
import { createWeatherService } from "./today/weather-service.js";
import { createWeekPlanService } from "./today/week-plan-service.js";
import type { AppDependencies, AppEnv, Principal } from "./types.js";
import { requireWorkspaceSourceExecution } from "./workspace-execution.js";

export type PersonalOsApp = Hono<AppEnv> & BackgroundJobs;

/** A caller's own request id is kept in logs and Activity, so it stays short and plain. */
const requestIdPattern = /^[\w.:-]{1,128}$/;
const agentDomainSupport = {
  calendar: "profile_and_attention",
  finances: "profile_and_attention",
  goals: "profile_and_attention",
  mail: "executable_rules",
  reminders: "profile_and_attention",
  tasks: "profile_and_attention",
} as const satisfies Record<
  (typeof assistantDomains)[number],
  AgentConnectionGuide["domains"][number]["support"]
>;
export function createApp(dependencies: AppDependencies): PersonalOsApp {
  const app = new Hono<AppEnv>();
  const now = dependencies.now ?? (() => new Date());
  const textingConfig = dependencies.config.texting ?? {
    accountSid: "",
    authToken: "",
    enabled: false,
    messagingServiceSid: "",
    senderPhoneNumber: "",
    verifyServiceSid: "",
  };
  const authRateLimiter = createFixedWindowRateLimiter({
    maxRequests: dependencies.config.authRateLimitMaxRequests ?? 20,
    now: () => now().getTime(),
    windowMs: (dependencies.config.authRateLimitWindowSeconds ?? 300) * 1_000,
  });
  // Every connected app renews hourly, often from a few shared addresses, so this has more room.
  const tokenRateLimiter = createFixedWindowRateLimiter({
    maxRequests: 20 * (dependencies.config.authRateLimitMaxRequests ?? 20),
    now: () => now().getTime(),
    windowMs: (dependencies.config.authRateLimitWindowSeconds ?? 300) * 1_000,
  });
  // A computer reports twice a minute, and all of one home's computers share an address.
  const computerReportRateLimiter = createFixedWindowRateLimiter({
    maxRequests: 400,
    now: () => now().getTime(),
    windowMs: 300_000,
  });
  // A full list of iCloud Drive arrives a thousand names at a time, now and then.
  const icloudNamesRateLimiter = createFixedWindowRateLimiter({
    maxRequests: 1_000,
    now: () => now().getTime(),
    windowMs: 300_000,
  });
  // Each IMAP test or connect dials a person-supplied server; bound how often one owner can.
  const mailServerRateLimiter = createFixedWindowRateLimiter({
    maxRequests: 10,
    now: () => now().getTime(),
    windowMs: 5 * 60_000,
  });
  const auth = createAuthService({
    db: dependencies.db,
    now,
    ...(dependencies.config.ownerEmails ? { ownerEmails: dependencies.config.ownerEmails } : {}),
    registrationMode:
      dependencies.config.registrationMode ?? (dependencies.config.production ? "invite" : "open"),
    sessionTtlDays: dependencies.config.sessionTtlDays,
    withholdGoogleFromAgents: dependencies.config.googleAgentAccessWithheld ?? false,
  });
  const resourceGrants = createResourceGrants(dependencies, now);
  const email =
    dependencies.email ??
    createEmailDelivery({
      from: dependencies.config.emailFrom,
      resendApiKey: dependencies.config.resendApiKey,
    });
  const activeReminders = createActiveReminderService({
    db: dependencies.db,
    now,
    cursorSecret: dependencies.config.encryptionKey,
  });
  const reminders = createReminderService({ db: dependencies.db, now });
  const taskWorkspace = createTaskWorkspaceService({
    db: dependencies.db,
    now,
    cursorSecret: dependencies.config.encryptionKey,
  });
  const taskLists = createTaskListService({ db: dependencies.db, now });
  const taskProjects = createTaskProjectService({
    db: dependencies.db,
    movePreviewSecret: dependencies.config.encryptionKey,
    now,
  });
  const tasks = createTaskService({
    db: dependencies.db,
    movePreviewSecret: dependencies.config.encryptionKey,
    now,
  });
  const sharing = createSharingService({ db: dependencies.db, now });
  const google =
    dependencies.google ??
    createGoogleConnector({
      clientId: dependencies.config.googleClientId,
      clientSecret: dependencies.config.googleClientSecret,
      now,
      redirectUri: dependencies.config.googleRedirectUri,
    });
  const verifyGooglePubSubToken =
    dependencies.verifyGooglePubSubToken ??
    (dependencies.config.googleGmailPushEnabled &&
    dependencies.config.googleGmailPushAudience &&
    dependencies.config.googleGmailPushServiceAccount
      ? createGooglePubSubAuth({
          audience: dependencies.config.googleGmailPushAudience,
          serviceAccount: dependencies.config.googleGmailPushServiceAccount,
        })
      : null);
  const connectors = createConnectorService({
    db: dependencies.db,
    encryptionKey: dependencies.config.encryptionKey,
    google,
    ...(dependencies.config.googleCalendarPushEnabled &&
    dependencies.config.googleCalendarWebhookUrl
      ? { googleCalendarWebhookUrl: dependencies.config.googleCalendarWebhookUrl }
      : {}),
    ...(dependencies.config.googleGmailPushEnabled && dependencies.config.googleGmailPubsubTopic
      ? { googleGmailTopicName: dependencies.config.googleGmailPubsubTopic }
      : {}),
    googleRedirectUri: dependencies.config.googleRedirectUri,
    icloud: dependencies.icloud ?? createICloudConnector(),
    ...(dependencies.config.icloudMailIdleConcurrency
      ? { icloudMailIdleConcurrency: dependencies.config.icloudMailIdleConcurrency }
      : {}),
    ...(dependencies.config.icloudMailIdleEnabled ? { icloudMailIdleEnabled: true } : {}),
    now,
    ...(dependencies.log ? { log: dependencies.log } : {}),
    observeRecoveryFailure: (entry) =>
      dependencies.log?.({
        durationMs: 0,
        event: "connector_recovery_failed",
        method: "SCHEDULER",
        path: `/internal/connectors/recovery/${entry.operation}`,
        requestId: entry.claimId,
        status: 503,
      }),
    ...(dependencies.runtimeLifecycle
      ? {
          shutdown: {
            deadlineMs: dependencies.runtimeLifecycle.deadlineMs,
            signal: dependencies.runtimeLifecycle.signal,
          },
        }
      : {}),
  });
  const x =
    dependencies.x ??
    createXConnector({
      clientId: dependencies.config.xClientId,
      clientSecret: dependencies.config.xClientSecret,
      now,
      redirectUri: dependencies.config.xRedirectUri,
    });
  const dropboxRedirectUri = new URL(
    "/v1/cloud-storage/callback/dropbox",
    dependencies.config.apiBaseUrl,
  ).href;
  const dropbox =
    dependencies.dropbox ??
    createDropboxConnector({
      clientId: dependencies.config.dropboxClientId ?? "",
      clientSecret: dependencies.config.dropboxClientSecret ?? "",
      now,
      redirectUri: dropboxRedirectUri,
    });
  const cloudFiles = createCloudStorageFilesService({
    db: dependencies.db,
    dropbox,
    encryptionKey: dependencies.config.encryptionKey,
    google,
    now,
  });
  const cloudStorage = createCloudStorageService({
    db: dependencies.db,
    dropbox,
    dropboxConfigured:
      !!dependencies.dropbox ||
      !!(dependencies.config.dropboxClientId && dependencies.config.dropboxClientSecret),
    dropboxRedirectUri,
    encryptionKey: dependencies.config.encryptionKey,
    files: cloudFiles,
    google,
    googleConfigured: !!dependencies.config.googleClientId,
    googleRedirectUri: dependencies.config.googleRedirectUri,
    now,
  });
  const icloud = createICloudService({ db: dependencies.db, now });
  const runCloudStorage = async () => {
    await icloud.expire();
    await cloudFiles.runChanges();
    await cloudStorage.readDue();
  };
  /** Starts work someone is waiting for. If this process stops, the next scheduled pass has it. */
  const kickCloudStorage = (pass: () => Promise<unknown>) => {
    const run = async () => {
      await pass().catch(() => undefined);
    };
    if (dependencies.runtimeLifecycle)
      dependencies.runtimeLifecycle.startBackgroundTask(`cloud-storage-${randomUUID()}`, run);
    else void run();
  };
  const xBookmarks = createXBookmarksService({
    db: dependencies.db,
    encryptionKey: dependencies.config.encryptionKey,
    now,
    xRedirectUri: dependencies.config.xRedirectUri,
    x,
  });
  const calendar = createCalendarService({
    connectedEvents: connectors.eventGateway,
    db: dependencies.db,
    now,
    observeProviderFailure: (entry) =>
      dependencies.log?.({
        calendarProviderReconciliation: calendarProviderReconciliationLog(entry),
        durationMs: 0,
        event: "calendar_provider_reconciliation",
        method: "CALENDAR",
        path: `/internal/calendar/provider-effects/${entry.operation}`,
        requestId: entry.requestId,
        status: entry.status,
      }),
  });
  const calendarStewardship = createCalendarStewardshipService({ db: dependencies.db, now });
  const dailyBrief = createDailyBriefService({
    db: dependencies.db,
    listEvents: calendar.listEvents,
    listReminders: listAllIncompleteReminders(reminders.list),
    // Desktop notification planning consumes the daily brief.
    listTasks: (userId, query) => tasks.list(userId, query, true),
    now,
  });
  const calendarToday = createCalendarTodayService({
    db: dependencies.db,
    listCalendars: calendar.list,
    listEvents: calendar.listEvents,
    listTasks: (userId, query) => tasks.list(userId, query),
    now,
  });
  const audit = createAuditService(dependencies.db, { now });
  const executionPolicy = createExecutionPolicyService({ db: dependencies.db, now });
  const mail = createMailService({
    db: dependencies.db,
    gateway: connectors.mailGateway,
    now,
    reviewSigningKey: dependencies.config.encryptionKey,
  });
  const mailStewardship = createMailStewardshipService({ db: dependencies.db, now });
  const plaid =
    dependencies.plaid ??
    (dependencies.config.plaidClientId && dependencies.config.plaidSecret
      ? createPlaidConnector({
          clientId: dependencies.config.plaidClientId,
          environment: dependencies.config.plaidEnvironment,
          ...(dependencies.fetch ? { fetch: dependencies.fetch } : {}),
          secret: dependencies.config.plaidSecret,
        })
      : undefined);
  const accountEmails = createAccountEmails({
    appBaseUrl: dependencies.config.appBaseUrl,
    auth,
    db: dependencies.db,
    email,
    encryptionKey: dependencies.config.encryptionKey,
    log: dependencies.log,
    now,
  });
  const accountDeletion = createAccountDeletionService({
    db: dependencies.db,
    dropbox,
    encryptionKey: dependencies.config.encryptionKey,
    google,
    now,
    plaid,
    x,
  });
  const financeProviderItems = createFinanceProviderItemService({
    db: dependencies.db,
    encryptionKey: dependencies.config.encryptionKey,
    now,
  });
  const finances = createFinanceService({
    db: dependencies.db,
    plaidEnvironment: dependencies.config.plaidEnvironment,
    ...(dependencies.config.plaidIosRedirectUri
      ? { plaidIosRedirectUri: dependencies.config.plaidIosRedirectUri }
      : {}),
    ...(dependencies.config.plaidWebhookUrl
      ? { plaidWebhookUrl: dependencies.config.plaidWebhookUrl }
      : {}),
    encryptionKey: dependencies.config.encryptionKey,
    ...(dependencies.log ? { log: dependencies.log } : {}),
    now,
    searchReceiptCandidates: mail.searchReceiptCandidates,
    ...(plaid ? { plaid } : {}),
    providerItems: financeProviderItems,
  });
  const baselineQualification = createFinanceBudgetBaselineQualificationService({
    db: dependencies.db,
    now,
  });
  const financeBudgetPolicies = createFinanceBudgetPolicyService({ db: dependencies.db, now });
  const financeContextualQuestions = createFinanceContextualQuestionService({
    db: dependencies.db,
    now,
  });
  const financeEvidenceRefresh = createFinanceEvidenceRefreshService({ db: dependencies.db, now });
  const financeReviewBatches = createFinanceReviewBatchService({
    db: dependencies.db,
    now,
    finance: finances,
  });
  const financeActions = createFinanceActionService({
    db: dependencies.db,
    finances,
    now,
    reviewSigningKey: dependencies.config.encryptionKey,
  });
  const financeSms = createFinanceSmsPort({
    decideSmsApproval: createFinanceSmsApprovalService({
      db: dependencies.db,
      actions: financeActions,
      admit: createSmsApprovalAdmission({
        enabled: () => textingConfig.enabled && textingConfig.financeSmsEnabled === true,
      }),
      now,
    }),
    admitSmsAnswer: createSmsAdmission({
      enabled: () => textingConfig.enabled && textingConfig.financeSmsEnabled === true,
    }),
    db: dependencies.db,
    now,
  });
  const financePlaybook = createFinancePlaybookService({ finances, now });
  const knowledgeTags = createKnowledgeTagService({ db: dependencies.db, now });
  const assistant = createAssistantService({
    appBaseUrl: dependencies.config.appBaseUrl,
    db: dependencies.db,
    knowledgeCore: createKnowledgeCoreService({ db: dependencies.db, now, tags: knowledgeTags }),
    log: dependencies.log,
    now,
    profileRequiresApproval: (domain) => domain === "finances",
    validateProfileSources: async (
      transaction,
      domain,
      userId,
      sourceIds,
      status,
      actorType,
      preferences,
      principal,
    ) => {
      if (domain === "mail") {
        await mail.validateProfileSources(transaction, userId, sourceIds);
      }
      if (domain === "calendar") {
        await calendar.validateProfileSources(transaction, userId, sourceIds, status, preferences);
      }
      if (domain === "reminders") {
        return reminders.validateProfileSources(
          transaction,
          userId,
          sourceIds,
          status,
          preferences,
        );
      }
      if (domain === "finances") {
        await finances.validateProfileSources(
          transaction,
          userId,
          sourceIds,
          status,
          actorType,
          principal,
        );
      }
    },
  });
  const agentAccessWorkItems = createAgentAccessWorkItemService({
    cursorSigningKey: dependencies.config.encryptionKey,
    db: dependencies.db,
    now,
    ...(dependencies.log ? { log: dependencies.log } : {}),
  });
  const agentSkillRevision = dependencies.config.agentSkillRevision ?? officialAgentSkill.revision;
  const agentSkillSourceUrl =
    dependencies.config.agentSkillSourceUrl ??
    new URL(officialAgentSkill.sourcePath, dependencies.config.appBaseUrl).href;
  const agentSkillVersion = dependencies.config.agentSkillVersion ?? officialAgentSkill.version;
  const agentConnectionGuide: AgentConnectionGuide = {
    domains: assistantDomains.map((domain) => ({
      domain,
      readScope: featureAccessPolicies[domain].readScope,
      support: agentDomainSupport[domain],
      writeScope: featureAccessPolicies[domain].writeScope,
    })),
    mcpUrl: resourceGrants.current.resource,
    skill: {
      displayName: "nohmi Guided Setup",
      installPrompt: `Install the nohmi-setup skill from ${agentSkillSourceUrl}.`,
      invocation: "$nohmi-setup",
      name: "nohmi-setup",
      revision: agentSkillRevision,
      setupPrompt:
        "Set up nohmi for me. Start with get_nohmi_context, then call get_nohmi_setup and do the work it assigns before asking me for input.",
      sourceUrl: agentSkillSourceUrl,
      version: agentSkillVersion,
    },
  };
  const weather = createWeatherService({
    ...(dependencies.fetch ? { fetch: dependencies.fetch } : {}),
    now,
  });
  const knowledgePersistence = { db: dependencies.db, now };
  const knowledgeRetrieval = {
    db: dependencies.db,
    now,
    encryptionKey: dependencies.config.encryptionKey,
  };
  const knowledgePurge = createKnowledgePurgeService(knowledgePersistence);
  const goalService = createGoalsService({ db: dependencies.db, now });
  const maintenance = createWorkspaceMaintenanceService({ db: dependencies.db, now });
  const managedMailHosts = createManagedMailHostService(dependencies.db, now);
  const coordinatorHosts = createCoordinatorHostService(dependencies.db, now);
  const calendarAgentHosts = createCalendarAgentHostService(dependencies.db, now);
  const notesAgentHosts = createNotesAgentHostService(dependencies.db, now);
  const tasksAgentHosts = createTasksAgentHostService(dependencies.db, now);
  const mailMaintenance = createMailMaintenanceService({
    beginHostRun: managedMailHosts.beginRun,
    refreshManagedMail: mail.managed.state,
    dispatchApprovedRules: async (userId, threadIds) => {
      const result = await connectors.dispatchDueMailRuleWork(userId, threadIds);
      return {
        dispatched: result.claimed,
        failed: result.failed,
        pending: result.pending,
        reconcile: result.reconciliation,
      };
    },
    now,
    refreshSources: async (userId, scope) => {
      let scopedAccountIds: Set<string> | null = null;
      if (scope.type === "target") {
        const scopeConditions = [
          eq(mailThreads.userId, userId),
          isNull(mailThreads.deletedAt),
          eq(mailThreads.id, scope.id),
        ];
        scopedAccountIds = new Set(
          (
            await dependencies.db
              .selectDistinct({ accountId: mailThreads.accountId })
              .from(mailThreads)
              .where(and(...scopeConditions))
          ).map((row) => row.accountId),
        );
      }
      const accounts = (await connectors.listAccounts(userId))
        .filter((account) => account.mailEnabled)
        .filter((account) => scopedAccountIds === null || scopedAccountIds.has(account.id));
      for (const account of accounts) {
        await connectors.enqueueSyncTrigger(account.id, "reconciliation");
      }
      return {
        enqueued: accounts.length,
        readiness: accounts.length === 0 ? ("unavailable" as const) : ("pending" as const),
      };
    },
    stewardship: mailStewardship,
    workspace: maintenance,
  });
  const financeStatus = createFinanceStatusService({
    assistant,
    db: dependencies.db,
    finances,
    goals: goalService,
    maintenance,
    now,
  });
  const financeSpending = createFinanceSpendingService({
    db: dependencies.db,
    now,
    readBudgetQualification: baselineQualification.getQualification,
  });
  const financeActivity = createFinanceActivityService({
    db: dependencies.db,
    cursorSecret: dependencies.config.encryptionKey,
  });
  const financeConversationEvidence = createFinanceConversationEvidenceService({
    db: dependencies.db,
    cursorSecret: dependencies.config.encryptionKey,
    now,
  });
  const financeMaintenanceExecution = createFinanceMaintenanceExecutionService({
    db: dependencies.db,
  });
  const financeConversationUnread = createFinanceConversationUnreadService({ db: dependencies.db });
  const financeConversation = createFinanceConversationService({ db: dependencies.db, now });
  const loadFinanceOnboardingEvidence = createFinanceOnboardingEvidenceLoader({
    now,
    onChatFailure: ({ category, durationMs }) =>
      dependencies.log?.({
        event: "finance_onboarding_chat_unavailable",
        category,
        durationMs,
        method: "INTERNAL",
        path: "finance/onboarding/chat-readiness",
        requestId: randomUUID(),
        status: 503,
      }),
    hasLegacyAccess: async (executor, userId) => {
      const [grant] = await executor
        .select({ userId: financeOnboardingLegacyAccess.userId })
        .from(financeOnboardingLegacyAccess)
        .where(eq(financeOnboardingLegacyAccess.userId, userId))
        .limit(1);
      return grant !== undefined;
    },
  });
  const financeOnboarding = createFinanceOnboardingService({
    now,
    repository: createFinanceOnboardingRepository({
      db: dependencies.db,
      now,
      loadEvidence: loadFinanceOnboardingEvidence,
    }),
  });
  const financePosition = createFinancePositionService({ db: dependencies.db, now });
  const financePersonFactQuestions = createFinancePersonFactQuestions({ db: dependencies.db, now });
  const financePersonFacts = createFinancePersonFactsService({
    db: dependencies.db,
    now,
    questions: financePersonFactQuestions,
  });
  const financeChallenges = createFinanceChallengeService({
    actions: financeActions,
    db: dependencies.db,
    finances,
    now,
  });
  const financePeriodReviews = createFinancePeriodReviewService({
    db: dependencies.db,
    finances,
    status: financeStatus,
  });
  const financeMaintenance = createFinanceMaintenanceService({
    actions: financeActions,
    budget: financeBudgetPolicies,
    challenge: financeChallenges,
    finances,
    maintenance,
    now,
    periodReviews: financePeriodReviews,
    personFactQuestions: financePersonFactQuestions,
    personFacts: financePersonFacts,
    position: financePosition,
    status: financeStatus,
    forecasts: createFinanceForecastScoringService({ db: dependencies.db, finances }),
  });
  const canonicalFinanceMaintenance = createFinanceMaintenanceIntentService({
    db: dependencies.db,
    maintenance: financeMaintenance,
    status: financeStatus,
    recoverHandoff: financeActions.recoverFinanceMaintenanceHandoff,
    now,
  });
  const expireUnreviewedChallenges = createFinanceChallengeExpiry({ db: dependencies.db, now });
  const pinterest = createPinterestService({ db: dependencies.db, now });
  const twilio =
    dependencies.twilio ??
    (textingConfig.accountSid && textingConfig.authToken
      ? createTwilioConnector({
          accountSid: textingConfig.accountSid,
          authToken: textingConfig.authToken,
          messagingServiceSid: textingConfig.messagingServiceSid,
          verifyServiceSid: textingConfig.verifyServiceSid,
        })
      : undefined);
  // Texting may be disabled with account credentials but no Verify service. Leave the
  // connector out then so invitation phone checks return 503 instead of calling Twilio.
  const invitePhone = invitationPhoneVerification(
    dependencies.twilio ?? (textingConfig.verifyServiceSid ? twilio : undefined),
    dependencies.config.encryptionKey,
    now,
  );
  const texting = createTextingService({
    apiBaseUrl: dependencies.config.apiBaseUrl,
    db: dependencies.db,
    enabled: textingConfig.enabled,
    encryptionKey: dependencies.config.encryptionKey,
    senderPhoneNumber: textingConfig.senderPhoneNumber,
    ...(twilio ? { twilio } : {}),
    now,
  });
  const textingAgent = createTextingAgentService({
    encryptionKey: dependencies.config.encryptionKey,
    db: dependencies.db,
    enabled: () => textingConfig.enabled,
    now,
    texting,
  });
  const dispatchTextingAgent = createTextingAgentDispatcher({
    db: dependencies.db,
    enabled: () => textingConfig.enabled,
    now,
    encryptionKey: dependencies.config.encryptionKey,
    fetch: dependencies.fetch ?? globalThis.fetch,
  });
  const dispatchTextingAgentNotices = createTextingAgentNotices({
    db: dependencies.db,
    enabled: () => textingConfig.enabled,
    now,
    texting,
  });
  const textingRecovery = createTextingRecoveryService({
    db: dependencies.db,
    enabled: () => textingConfig.enabled,
    finance: {
      inspectSmsReceipt: financeSms.inspectSmsReceipt,
      executeAnswer: (userId, command) => {
        const context: ContextualPrincipal = {
          principal: {
            actorId: userId,
            actorType: "user",
            scopes: new Set(["finances:write"]),
            userId,
          },
          requestId: command.operationId,
        };
        return contextualTransaction(dependencies.db, undefined, (tx) =>
          financeSms.answerSmsWork(command, context, tx),
        );
      },
    },
    now,
  });
  const textingRecoveryDispatcher = createTextingRecoveryDispatcher({
    db: dependencies.db,
    recovery: textingRecovery,
  });
  const localManagerDemo =
    qaFixtureClockEnabled(process.env, dependencies.config.databaseUrl) &&
    ["localhost", "127.0.0.1", "[::1]"].includes(new URL(dependencies.config.appBaseUrl).hostname)
      ? createLocalManagerDemo(dependencies.db, dependencies.config.encryptionKey, now)
      : undefined;
  const dashboardNotices = createDashboardNotices({
    db: dependencies.db,
    now,
    enabled: () => !localManagerDemo && textingConfig.enabled,
    texting,
  });
  const dispatchManagedMailNotices = createManagedMailNoticeDispatcher({
    db: dependencies.db,
    now,
    enabled: () => !localManagerDemo && textingConfig.enabled,
    origin: dependencies.config.appBaseUrl,
    texting,
  });
  // Looks through Mail run as durable, leased jobs; the 30-second scheduler is authoritative and
  // a newly queued look only wakes the same single-flight runtime sooner.
  let financeMailScanRuntime: ReturnType<typeof createTextingRecoveryRuntime<{ claimed: number }>>;
  const financeMailAccounts = createFinanceMailAccountsService({
    db: dependencies.db,
    now,
    gateway: connectors.mailGateway,
    wake: () => {
      dependencies.runtimeLifecycle?.startBackgroundTask("finance-mail-scan", async () => {
        await financeMailScanRuntime.run();
      });
    },
  });
  financeMailScanRuntime = createTextingRecoveryRuntime((shouldContinue) =>
    financeMailAccounts.runDueScans({ continuing: shouldContinue }),
  );
  const textingRecoveryRuntime = createTextingRecoveryRuntime(async (shouldContinue) => {
    await dispatchTextingAgent(shouldContinue);
    await dispatchTextingAgentNotices(shouldContinue);
    await dashboardNotices.dispatch(shouldContinue);
    await dispatchManagedMailNotices(shouldContinue);
    const result = await textingRecoveryDispatcher.runPass({ shouldContinue });
    if (result.failed) {
      throw new Error(`Texting recovery failed for ${result.failed} claims.`);
    }
  });
  const notifications = createNotificationService({
    db: dependencies.db,
    resolveWork: resolveFinanceWorks,
    deliveryEnabled: () => textingConfig.enabled && textingConfig.financeSmsEnabled === true,
    origin: dependencies.config.appBaseUrl,
    transport: texting,
    now,
  });
  const pushConfig = dependencies.config.nativePush ?? {
    enabled: false,
    teamId: "",
    keyId: "",
    privateKey: "",
    topic: "app.personal-os.mobile",
    environment: "production" as const,
  };
  // Built before the push service: the morning briefing reads the same glance Today shows.
  const agentAccounts = createAgentAccountService({ db: dependencies.db, now });
  const financeCloses = createFinanceBudgetCloseService({ db: dependencies.db, now });
  const financeGlance = createFinanceGlanceService({ db: dependencies.db, now, budgets: finances });
  const financePayday = createFinancePaydayService({ db: dependencies.db, now });
  const todayGlance = createTodayGlanceWiring({
    agentAccounts,
    calendar,
    db: dependencies.db,
    financeGlance,
    finances,
    log: dependencies.log,
    mail,
    now,
    payday: financePayday,
    reminders,
    tasks,
  });
  // Today shows schedule choices only while an agent is connected; the alert follows it.
  const closingChoices = async (userId: string, zone: string) => {
    const owner: Principal = { actorId: userId, actorType: "user", scopes: new Set(), userId };
    const { connections } = await agentAccounts.list(owner);
    return connections.some((connection) => connection.active)
      ? listClosingChoices(dependencies.db, userId, now(), zone)
      : [];
  };
  const apnsTransport = createApnsTransport(pushConfig, ({ topic, status, reason }) =>
    dependencies.log?.({
      event: "native_push_refused",
      code: reason,
      source: topic,
      method: "POST",
      path: "/3/device",
      requestId: randomUUID(),
      durationMs: 0,
      status,
    }),
  );
  const nativePush = createNativePushService({
    appBaseUrl: dependencies.config.appBaseUrl,
    db: dependencies.db,
    encryptionKey: dependencies.config.encryptionKey,
    config: pushConfig,
    transport: apnsTransport,
    badgeTransport: apnsTransport,
    ...(dependencies.now ? { now: dependencies.now } : {}),
    log: dependencies.log,
    // The briefing reads the glance as the account owner would see it on Today.
    todayBriefingBody: createTodayBriefingBody(todayGlance),
    closingChoices,
    eventStarts: async (userId, eventId, startsAt) => {
      const at = new Date(startsAt);
      const found = await calendarToday.starting(userId, new Date(at.getTime() - 1), at);
      return found.some((event) => event.id === eventId);
    },
  });
  const workspaceAlerts = createWorkspaceAlerts({
    db: dependencies.db,
    // Both are made further down; by the first count they are there.
    openDecisions: (principal, requestId) => openDecisions.read(principal, requestId),
    noteQuestions: async (principal) => (await noteUpkeep.list(principal)).questions.length,
    now,
  });
  const nativePushRuntime = createNativePushRuntime({
    db: dependencies.db,
    enabled: () => pushConfig.enabled,
    dispatch: nativePush.dispatch,
    closingChoices,
    dueTasks: createDueTasks(taskWorkspace),
    startingEvents: calendarToday.starting,
    decisions: { check: workspaceAlerts.check, badges: nativePush.badges },
    now,
    ...(dependencies.log ? { log: dependencies.log } : {}),
  });
  const dispatchFinanceNotifications = createFinanceNotificationDispatcher({
    db: dependencies.db,
    notifications,
    enabled: () => textingConfig.enabled && textingConfig.financeSmsEnabled === true,
  });
  const dispatchFinanceHosts = createFinanceHostDispatcher({
    db: dependencies.db,
    now,
    encryptionKey: dependencies.config.encryptionKey,
    fetch: dependencies.fetch ?? globalThis.fetch,
    ...(dependencies.log ? { log: dependencies.log } : {}),
  });
  const dispatchFinanceSmsContext = createFinanceSmsContextDispatcher({
    db: dependencies.db,
    enabled: () => textingConfig.enabled && textingConfig.financeSmsEnabled === true,
    now,
  });
  const dispatchFinanceAcknowledgements = createFinanceSmsAcknowledgementDispatcher({
    db: dependencies.db,
    recovery: textingRecovery,
    texting,
    enabled: () => textingConfig.enabled && textingConfig.financeSmsEnabled === true,
    now,
  });
  const financeNotificationRuntime = createTextingRecoveryRuntime(async (shouldContinue) => {
    await runFinanceReconciliationStages([
      { name: "context", run: () => dispatchFinanceSmsContext(shouldContinue) },
      { name: "acknowledgement", run: () => dispatchFinanceAcknowledgements(shouldContinue) },
      { name: "host", run: () => dispatchFinanceHosts(shouldContinue) },
      { name: "notification", run: () => dispatchFinanceNotifications(shouldContinue) },
    ]);
  });

  app.use("*", async (context, next) => {
    const supplied = context.req.header("x-request-id");
    const requestId = supplied && requestIdPattern.test(supplied) ? supplied : randomUUID();
    context.set("requestId", requestId);
    context.header("x-request-id", requestId);
    await next();
  });
  app.use("*", async (_context, next) => {
    if (!dependencies.runtimeLifecycle) {
      await next();
      return;
    }
    const request = dependencies.runtimeLifecycle.runRequest(next);
    if (!request) {
      throw new AppError(
        "service_unavailable",
        "The API is draining and is not accepting new work.",
      );
    }
    await request;
  });
  app.use("*", async (context, next) => {
    const startedAt = performance.now();
    try {
      await next();
    } finally {
      dependencies.log?.({
        durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
        event: "request",
        method: context.req.method,
        path: context.req.path,
        requestId: context.get("requestId"),
        status: context.res.status,
      });
    }
  });
  app.use("*", secureHeaders());
  app.use(
    "*",
    cors({
      allowHeaders: ["Content-Type", "Authorization", "X-Request-Id", "X-Nohmi-Account"],
      allowMethods: ["DELETE", "GET", "OPTIONS", "PATCH", "POST", "PUT"],
      credentials: true,
      exposeHeaders: ["X-Knowledge-Receipt-Version"],
      origin: dependencies.config.allowedOrigins,
    }),
  );
  app.onError(errorResponse);
  app.notFound((_context) => {
    throw new AppError("not_found", "The requested endpoint does not exist.");
  });

  const rateLimitBy =
    (limiter: ReturnType<typeof createFixedWindowRateLimiter>): MiddlewareHandler<AppEnv> =>
    async (context, next) => {
      const source = requestSource(context, dependencies.config.trustProxy);
      const result = limiter.check(`${context.req.path}:${source}`);
      if (!result.allowed) {
        context.header("retry-after", String(result.retryAfterSeconds));
        throw new AppError("rate_limited", "Too many account requests. Please try again shortly.");
      }
      await next();
    };
  const rateLimitAuth = rateLimitBy(authRateLimiter);
  app.use("/oauth/register", rateLimitAuth, bodyLimit({ maxSize: 32 * 1024 }));
  app.use("/oauth/token", rateLimitBy(tokenRateLimiter), bodyLimit({ maxSize: 32 * 1024 }));
  app.use("/v1/computer-reports/pair", rateLimitAuth);
  app.use("/v1/computer-reports", rateLimitBy(computerReportRateLimiter));
  app.use("/v1/computer-reports/icloud-names", rateLimitBy(icloudNamesRateLimiter));
  app.use("/v1/waitlist", rateLimitAuth);
  app.use("/v1/waitlist/confirm", rateLimitAuth);
  app.use("/v1/auth/register", rateLimitAuth);
  app.use("/v1/auth/invitations/validate", rateLimitAuth);
  app.use("/v1/auth/invitations/phone", rateLimitAuth);
  app.use("/v1/auth/login", rateLimitAuth);
  app.use("/v1/auth/recovery", rateLimitAuth);
  app.use("/v1/auth/password-reset", rateLimitAuth);
  app.use("/v1/auth/email-verification/confirm", rateLimitAuth);
  app.use("/v1/auth/email-verification/code", rateLimitAuth);
  app.use("/v1/me/delete", rateLimitAuth);
  // Every field here is short. The waitlist routes set their own limit.
  const limitAuthBody = bodyLimit({
    maxSize: 32 * 1024,
    onError: () => {
      throw new HTTPException(413, { message: "This request is too large." });
    },
  });
  app.use("/v1/auth/register", limitAuthBody);
  app.use("/v1/auth/invitations/validate", limitAuthBody);
  app.use("/v1/auth/invitations/phone", limitAuthBody);
  app.use("/v1/auth/login", limitAuthBody);
  app.use("/v1/auth/recovery", limitAuthBody);
  app.use("/v1/auth/password-reset", limitAuthBody);
  app.use("/v1/auth/email-verification/confirm", limitAuthBody);
  app.use("/v1/auth/email-verification/code", limitAuthBody);
  app.use("/v1/me/delete", limitAuthBody);

  const desktopRelease = createDesktopReleaseService(
    dependencies.config.apiBaseUrl,
    undefined,
    dependencies.log,
  );
  app.get("/v1/desktop-release", async (context) => context.json(await desktopRelease()));

  app.get("/health/live", (context) => context.json({ status: "ok" }));
  app.get("/health/ready", async (context) => {
    await dependencies.db.execute(sql`select 1`);
    context.header("Cache-Control", "no-store");
    return context.json(readinessPayload());
  });
  app.get("/openapi.json", (context) =>
    context.json(createOpenApiDocument(dependencies.config.apiBaseUrl)),
  );

  registerWaitlistRoutes(app, createWaitlist(dependencies, email, now));
  registerSignInRoutes({ app, accountEmails, auth, config: dependencies.config, invitePhone, now });
  registerConnectorCallbackRoutes({
    app,
    config: dependencies.config,
    connectors,
    log: dependencies.log,
    verifyGooglePubSubToken,
  });
  const computers = createComputerService({
    apiBaseUrl: dependencies.config.apiBaseUrl,
    db: dependencies.db,
    icloud: {
      ...icloud,
      read: cloudStorage.recordICloud,
    },
    now,
    tasks,
  });
  registerComputerReportRoutes({
    app,
    apiBaseUrl: dependencies.config.apiBaseUrl,
    computers,
    // Beside both src and the bundled dist.
    scriptFolder: new URL("../reporter/", import.meta.url),
  });
  registerOAuthRoutes({ app, config: dependencies.config, grants: resourceGrants });

  const authenticate: MiddlewareHandler<AppEnv> = async (context, next) => {
    const authorization = context.req.header("authorization");
    let principal: AuthenticatedPrincipal;
    if (authorization?.startsWith("Bearer ")) {
      const audience = context.req.header("x-personal-os-mcp-resource");
      const internal = secretMatches(
        context.req.header("x-personal-os-mcp-key"),
        dependencies.config.mcpInternalSecret,
      );
      principal = await auth.authenticateAccessToken(
        authorization.slice(7),
        audience && internal ? audience : undefined,
        context.get("requestId"),
      );
    } else if (authorization?.startsWith("Session ")) {
      principal = await auth.authenticateSession(authorization.slice(8));
    } else {
      const token = getCookie(context, dependencies.config.sessionCookieName);
      if (!token) {
        throw new AppError("unauthorized", "Authentication is required.");
      }
      principal = await auth.authenticateSession(token);
    }
    requireEntitledRoute(principal, context.req.method, context.req.path);
    context.set("principal", principal);
    await next();
  };
  app.use("/v1/auth/logout", authenticate);
  app.use("/v1/auth/email-verification", authenticate, requireHuman);
  app.use("/v1/auth/email-verification/code", authenticate, requireHuman);
  app.use("/v1/me", authenticate);
  app.use("/v1/me/delete", authenticate, requireHuman);
  app.use("/v1/setup", authenticate, requireHuman);
  app.use("/v1/sessions/*", authenticate, requireHuman);
  app.use("/v1/sessions", authenticate, requireHuman);
  app.use("/v1/access-tokens/*", authenticate, requireHuman);
  app.use("/v1/access-tokens", authenticate, requireHuman);
  app.use("/v1/oauth/clients/*", authenticate, requireHuman);
  app.use("/v1/oauth/clients", authenticate, requireHuman);
  app.use("/v1/invitations", authenticate, requireHuman);
  app.use("/v1/reminders/*", authenticate);
  app.use("/v1/reminders", authenticate);
  app.use("/v1/task-lists/*", authenticate);
  app.use("/v1/task-lists", authenticate);
  app.use("/v1/task-projects/*", authenticate);
  app.use("/v1/task-projects", authenticate);
  app.use("/v1/task-templates/*", authenticate);
  app.use("/v1/task-templates", authenticate);
  app.use("/v1/task-template-copies/*", authenticate);
  app.use("/v1/tasks/*", authenticate);
  app.use("/v1/tasks", authenticate);
  app.use("/v1/task-workspace", authenticate);
  for (const path of [
    "/v1/shared-projects",
    "/v1/shared-projects/*",
    "/v1/shared-tasks/*",
    "/v1/project-invites",
    "/v1/project-invites/*",
    "/v1/friends",
    "/v1/friends/*",
    "/v1/cloud-storage",
    "/v1/cloud-storage/*",
    "/v1/computers",
    "/v1/computers/*",
    "/v1/appearances",
    "/v1/appearances/*",
    "/v1/habits",
    "/v1/habits/*",
    "/v1/trackers",
    "/v1/trackers/*",
    "/v1/tracker-sessions",
    "/v1/tracker-sessions/*",
    "/v1/observations",
    "/v1/observations/*",
  ]) {
    app.use(path, authenticate);
  }
  app.use("/v1/workspaces/*", authenticate);
  // A client cache must never serve another session's private dashboard, decisions or chat.
  for (const prefix of ["/v1/manager/*", "/v1/today/*", "/v1/decisions/*"]) {
    app.use(
      prefix,
      async (c, next) => {
        c.header("Cache-Control", "no-store");
        await next();
      },
      authenticate,
    );
  }

  app.use("/v1/texting/*", authenticate);
  app.use("/v1/texting", authenticate);
  app.use("/v1/calendars/*", authenticate);
  app.use("/v1/calendars", authenticate);
  // The Calendar agent and its channel (routes/calendar-agent.ts).
  app.use(
    "/v1/calendar/*",
    async (c, next) => {
      c.header("Cache-Control", "no-store");
      await next();
    },
    authenticate,
  );
  app.use("/v1/events/*", authenticate);
  app.use("/v1/events", authenticate);
  app.use("/v1/mail/*", authenticate);
  app.use("/v1/goals/*", authenticate);
  app.use("/v1/goals", authenticate);
  app.use("/v1/notes/*", authenticate);
  const authenticateKnowledge: MiddlewareHandler<AppEnv> = async (context, next) => {
    context.header("Cache-Control", "no-store");
    return authenticate(context, next);
  };
  // Hono's `/v1/knowledge/*` also matches the collection itself; one registration authenticates
  // each request once.
  app.use("/v1/knowledge/*", authenticateKnowledge);
  app.use("/v1/rituals", authenticate);
  app.use("/v1/rituals/*", authenticate);
  app.use("/v1/motives/*", authenticate);
  app.use("/v1/motives", authenticate);
  app.use("/v1/agent-accounts", authenticate);
  app.use("/v1/agent-accounts/*", authenticate);
  app.use("/v1/agents/*", authenticate);
  app.use("/v1/automation-hosts", authenticate);
  app.use("/v1/automation-hosts/*", authenticate);
  app.use("/v1/finances/*", authenticate);
  app.use("/v1/finances", authenticate);
  app.use("/v1/native-push/*", authenticate, requireHuman);
  app.use("/v1/mailboxes", authenticate);
  const auditScope = requireScope("audit:read");
  const requireActivity: MiddlewareHandler<AppEnv> = async (context, next) => {
    const principal = context.get("principal");
    if (!principal.scopes.has("audit:read"))
      await audit.recordScopeDenial(principal, context.req.path === "/v1/audit/volume");
    return auditScope(context, next);
  };
  app.use("/v1/audit", authenticate, requireActivity);
  app.use("/v1/audit/*", authenticate, requireActivity);
  app.use("/v1/daily-brief", authenticate, requireScope("automations:read"));
  app.use("/v1/weather", authenticate, requireHuman);
  app.use("/v1/weather/*", authenticate, requireHuman);
  app.use("/v1/assistant/*", authenticate);
  const requireVerifiedEmail: MiddlewareHandler<AppEnv> = async (context, next) => {
    if (!(await auth.getUser(context.get("principal").userId)).emailVerified)
      throw new AppError("forbidden", "Verify your email before connecting an account.");
    await next();
  };
  app.use("/v1/connection-problems", authenticate, requireHuman);
  app.get("/v1/connection-problems", async (context) => {
    const found = await findConnectionProblems(
      dependencies.db,
      context.get("principal").userId,
      now(),
    );
    return context.json(connectionProblemsSchema.parse({ problems: found }));
  });
  app.use("/v1/connectors", authenticate, async (context, next) => {
    if (context.get("principal").actorType === "agent")
      for (const scope of ["mail:read", "calendar:read", "reminders:read"] as const)
        await requireScope(scope)(context, async () => {});
    await next();
  });
  app.use("/v1/connectors/*", authenticate, async (context, next) => {
    if (context.req.method === "GET" && context.req.path === "/v1/connectors") {
      await next();
      return;
    }
    const sharedMutation =
      (context.req.method === "DELETE" && /^\/v1\/connectors\/[^/]+$/.test(context.req.path)) ||
      (context.req.method === "POST" && /^\/v1\/connectors\/[^/]+\/sync$/.test(context.req.path));
    if (sharedMutation) {
      await requireWorkspaceSourceExecution(dependencies.db, context.get("principal"), now());
      await next();
    } else await requireHuman(context, next);
  });
  app.use("/v1/oauth/approval", authenticate, requireHuman, requireVerifiedEmail);
  app.use("/v1/connectors/google/start", requireVerifiedEmail);
  app.use("/v1/connectors/icloud", requireVerifiedEmail);
  const rateLimitMailServer: MiddlewareHandler<AppEnv> = async (context, next) => {
    const result = mailServerRateLimiter.check(context.get("principal").userId);
    if (!result.allowed) {
      context.header("retry-after", String(result.retryAfterSeconds));
      throw new AppError(
        "rate_limited",
        "Too many mail server checks. Try again in a few minutes.",
      );
    }
    await next();
  };
  for (const path of ["/v1/connectors/imap", "/v1/connectors/imap/test"]) {
    app.use(path, requireVerifiedEmail);
    app.use(path, rateLimitMailServer);
  }
  app.use("/v1/x-bookmarks", authenticate);
  app.use("/v1/x-bookmarks/*", authenticate);
  app.use("/v1/desktop/activity", authenticate, requireHuman);
  app.use("/v1/desktop/active-reminders", authenticate, requireHuman);
  app.use("/v1/active-reminders/*", authenticate);
  app.get("/v1/desktop/activity", async (context) => {
    const query = desktopActivityQuerySchema.parse(context.req.query());
    return context.json(
      await createDesktopActivityService(dependencies.db).list(
        context.get("principal").userId,
        query.cursor,
        query.limit,
      ),
    );
  });
  app.use("/v1/pinterest", authenticate, requireHuman);
  app.use("/v1/pinterest/*", authenticate, requireHuman);

  registerAccountRoutes({ app, accountDeletion, accountEmails, auth, dependencies, email, now });
  registerOAuthApprovalRoutes({ app, db: dependencies.db, grants: resourceGrants });

  registerConnectorRoutes({
    app,
    cloudStorage,
    connectors,
    log: dependencies.log,
    mutationContext,
    readCloudStorage: () => kickCloudStorage(cloudStorage.readDue),
    xBookmarks,
  });
  registerXBookmarkRoutes(app, xBookmarks);
  registerPinterestRoutes(app, pinterest);
  registerDailyBriefRoutes({ app, auth, dailyBrief, weather });

  registerSpecialistRequests(app, dependencies.db, now);
  registerWeeklyReview(app, dependencies.db, now, tasks);
  registerScheduleProposals(app, { db: dependencies.db, calendar, tasks, now });
  registerDecisionDeferrals(app, dependencies.db, now);
  registerTodayDashboard(
    app,
    dependencies.db,
    now,
    localManagerDemo?.notifyDashboard ?? dashboardNotices.enqueue,
  );
  registerTodayGlance(app, {
    getTimeZone: async (userId) => (await auth.getUser(userId)).planningTimezone,
    glance: todayGlance,
  });
  registerTodaySetup(
    app,
    dependencies.db,
    now,
    workspaceSetUpSignal((userId) => todayGlance.workspaceSetUp(userId), dependencies.log),
  );
  registerWorkspaceSearchRoutes({
    app,
    now,
    db: dependencies.db,
    mutationContext,
    workItems: agentAccessWorkItems,
  });
  const knowledgeContext = createKnowledgeContextService(knowledgeRetrieval);
  // A memory failure never fails maintenance: the section reads as null and is logged.
  const workflowMemory = createKnowledgeWorkflowMemory({
    context: knowledgeContext,
    log: dependencies.log,
  });
  registerMailRoutes({ app, db: dependencies.db, mail, mutationContext });
  registerManagedMailHostRoutes(app, managedMailHosts);
  registerWorkspaceAgentChatRoutes(app, {
    mail: { hosts: managedMailHosts, scope: "mail:write" },
    calendar: { hosts: calendarAgentHosts, scope: "calendar:write" },
    tasks: { hosts: tasksAgentHosts, scope: "tasks:write" },
  });
  const tasksAgent = createTasksAgentService({
    db: dependencies.db,
    tasks,
    hosts: tasksAgentHosts,
    now,
  });
  registerTasksAgentRoutes(app, { hosts: tasksAgentHosts, agent: tasksAgent, mutationContext });
  registerWeekPlanRoutes(app, {
    plans: createWeekPlanService({
      db: dependencies.db,
      now,
      weekPicks: tasksAgent.weekPicks,
    }),
    mutationContext,
  });
  registerCalendarAgentRoutes(app, {
    hosts: calendarAgentHosts,
    agent: createCalendarAgentService({
      db: dependencies.db,
      calendar,
      hosts: calendarAgentHosts,
      prepareProposal: scheduleProposalPreparer({ db: dependencies.db, calendar, tasks }),
    }),
    mutationContext,
  });
  registerCoordinatorHostRoutes(app, coordinatorHosts);
  registerMailStewardshipRoutes({
    app,
    db: dependencies.db,
    maintenance: mailMaintenance,
    mutationContext,
    stewardship: mailStewardship,
    workflowMemory,
  });

  registerAssistantRoutes({
    workItems: agentAccessWorkItems,
    app,
    assistant,
    connectionGuide: agentConnectionGuide,
    executionPolicy,
    mutationContext,
  });

  registerKnowledgeRoutes({
    app,
    knowledge: createKnowledgeRecordService(knowledgePersistence),
    lifecycle: createKnowledgeLifecycleService(knowledgePersistence),
    search: createKnowledgeSearchService(knowledgeRetrieval),
    context: knowledgeContext,
    export: createKnowledgeExportService(knowledgeRetrieval),
    tags: knowledgeTags,
  });
  registerGoalsRoutes({ app, goals: goalService, mutationContext });
  const notes = createNotesService({ db: dependencies.db, now });
  const noteUpkeep = createNoteUpkeep({ db: dependencies.db, now });
  registerNotesRoutes({
    app,
    notes,
    upkeep: noteUpkeep,
    files: createNoteFiles({ db: dependencies.db, now }),
    records: createNoteRecords(dependencies.db),
    mutationContext,
  });
  registerObservationRoutes(app, dependencies.db);
  const habits = createHabitService({ db: dependencies.db, now, tasks });
  registerHabitRoutes({
    app,
    habits,
    mutationContext,
  });
  const openDecisions = createOpenDecisionsService({
    db: dependencies.db,
    financeActions,
    finances,
    habits,
    log: dependencies.log,
    mail,
    mailHosts: managedMailHosts,
    mailQuestions: mailStewardship,
    now,
    payday: financePayday,
    sharing,
    tasksAgent,
  });
  registerOpenDecisions(app, openDecisions);
  registerCloudStorageRoutes({
    app,
    changesWaiting: () => kickCloudStorage(cloudFiles.runChanges),
    files: cloudFiles,
    mutationContext,
    readingWaiting: () => kickCloudStorage(cloudStorage.readDue),
    storage: cloudStorage,
  });
  registerComputerRoutes({ app, computers, mutationContext });
  registerAppearanceRoutes({
    app,
    appearances: createAppearanceService({ db: dependencies.db, now }),
    mutationContext,
  });
  registerRitualRoutes({
    app,
    rituals: createRitualService({ db: dependencies.db, now }),
    mutationContext,
  });

  registerFinanceAttentionRoutes({
    app,
    attention: createFinanceAttentionService({ db: dependencies.db, now }),
    opening: createFinanceOpeningPositionService({ db: dependencies.db, now }),
    refresh: financeEvidenceRefresh,
  });
  const financeDiagnostics = createFinanceDiagnosticsService({
    db: dependencies.db,
    now,
    getFinanceStatus: (userId, scope) => financeStatus.getFinanceStatus(userId, scope),
  });
  registerFinanceMonthCloseRoutes({ app, db: dependencies.db, service: financeCloses });
  registerFinancePersonFactRoutes({ app, service: financePersonFacts });
  registerFinanceStatedDecisionRoutes({
    app,
    service: createFinanceStatedDecisionService({ db: dependencies.db, now }),
  });
  registerFinanceRoutes({
    reviewBacklog: createFinanceReviewBacklogService(dependencies.db, { now }),
    reviewBatches: financeReviewBatches,
    actions: financeActions,
    app,
    db: dependencies.db,
    financeChallenges,
    financeBudgetPolicies,
    baselineQualification,
    contextualQuestions: financeContextualQuestions,
    canonicalFinanceMaintenance,
    financeMaintenance,
    financePeriodReviews,
    financePlaybook,
    financePosition,
    financeSpending,
    financeStatus,
    finances,
    mutationContext,
    workflowMemory,
    diagnostics: financeDiagnostics,
  });

  registerFinanceConversationRoutes({ app, conversation: financeConversation });
  registerFinanceMaintenanceExecutionRoutes({ app, execution: financeMaintenanceExecution });
  registerFinanceConversationUnreadRoutes({ app, unread: financeConversationUnread });
  registerFinanceConversationEvidenceRoutes({ app, evidence: financeConversationEvidence });
  registerFinanceOnboardingRoutes({
    app,
    onboarding: financeOnboarding,
    authorize: (context) =>
      loadFinanceAuthorization({
        db: dependencies.db,
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
  });
  registerFinanceSetupDraftRoutes({
    app,
    setup: createFinanceSetupDraftService({ db: dependencies.db, now }),
    authorize: (context) =>
      loadFinanceAuthorization({
        db: dependencies.db,
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
  });
  registerFinanceGlanceRoutes({
    app,
    glance: financeGlance,
  });
  registerFinanceBalanceHistoryRoutes({
    app,
    balanceHistory: createFinanceBalanceHistoryService({ db: dependencies.db, now }),
  });
  registerFinanceMonthsRoutes({
    app,
    months: createFinanceMonthsService({ db: dependencies.db, now }),
  });
  registerFinancePaydayRoutes({
    app,
    payday: financePayday,
  });
  registerFinanceSetupMailAccountRoutes({
    app,
    mailAccounts: financeMailAccounts,
    authorize: (context) =>
      loadFinanceAuthorization({
        db: dependencies.db,
        principal: context.get("principal"),
        requestId: context.get("requestId"),
      }),
  });
  registerFinanceActivityRoutes({ app, activity: financeActivity });
  registerFinanceAgentStepsRoutes({
    app,
    steps: createFinanceAgentStepsService({ db: dependencies.db, now }),
  });

  registerActiveReminderRoutes({ app, activeReminders });
  registerReminderRoutes({ app, mutationContext, reminders });

  registerTaskListRoutes({ app, mutationContext, taskLists });

  registerTaskProjectRoutes({ app, mutationContext, taskProjects });
  registerTaskTemplateRoutes({
    app,
    mutationContext,
    templates: createTaskTemplateService({ db: dependencies.db, now }),
  });

  registerTaskRoutes({ app, mutationContext, tasks });
  registerSharingRoutes({ app, mutationContext, sharing });
  registerTaskWorkspaceRoutes({ app, taskWorkspace });

  registerCalendarRoutes({
    app,
    calendar,
    mutationContext,
    stewardship: calendarStewardship,
    today: calendarToday,
  });

  // Public: Plaid signs each delivery. Absent unless a webhook URL is configured.
  const plaidWebhookKey = plaid?.getWebhookVerificationKey?.bind(plaid);
  registerPlaidWebhookRoutes({
    app,
    environment: dependencies.config.plaidEnvironment,
    ...(dependencies.log ? { log: dependencies.log } : {}),
    requestSync: (providerItemId) => finances.requestPlaidWebhookSync(providerItemId),
    ...(dependencies.config.plaidWebhookUrl && plaidWebhookKey
      ? { verifier: createPlaidWebhookVerifier({ fetchKey: plaidWebhookKey, now }) }
      : {}),
  });
  registerTextingRoutes({
    app,
    // Twilio signs the exact address it was given, which may predate a domain move.
    webhookOrigins: [dependencies.config.apiBaseUrl, dependencies.config.legacyApiBaseUrl].flatMap(
      (url) => (url ? [new URL(url).origin] : []),
    ),
    texting,
    ...(twilio ? { validateWebhook: twilio.validateWebhook } : {}),
  });
  registerTextingRecoveryRoutes({ app, recovery: textingRecovery });
  registerTextingAgentRoutes(app, textingAgent);
  registerManagerConversationRoutes(app, {
    mail: managedMailHosts,
    texting,
    agent: textingAgent,
    ...(localManagerDemo ? { local: localManagerDemo } : {}),
  });
  registerAgentAccountRoutes({
    app,
    accounts: agentAccounts,
    access: createConnectionAccessService({ db: dependencies.db, now }),
  });
  registerAgentSetupRoutes(
    app,
    createAgentSetupService({
      db: dependencies.db,
      now,
      hosts: {
        coordinator: workspaceAgentHost(coordinatorHosts, coordinatorHostScopes, now),
        mail: workspaceAgentHost(managedMailHosts, managedMailHostScopes, now),
        tasks: workspaceAgentHost(tasksAgentHosts, tasksHostScopes, now),
        calendar: workspaceAgentHost(calendarAgentHosts, calendarHostScopes, now),
        notes: workspaceAgentHost(notesAgentHosts, notesHostScopes, now),
      },
    }),
  );
  registerCustomAutomationRoutes(app, createCustomAutomationService({ db: dependencies.db, now }));
  registerAgentOverviewRoutes(app, createAgentOverviewService(dependencies.db, now));
  registerAutomationHostRoutes({
    app,
    hosts: createAutomationHostService({
      db: dependencies.db,
      now,
      encryptionKey: dependencies.config.encryptionKey,
    }),
  });
  registerNotificationRoutes({ app, notifications });
  const { legacyApiBaseUrl, legacyAppBaseUrl } = dependencies.config;
  registerNativePushRoutes(
    app,
    nativePush,
    workspaceAlerts,
    legacyApiBaseUrl && legacyAppBaseUrl
      ? { apiBaseUrl: legacyApiBaseUrl, appBaseUrl: legacyAppBaseUrl }
      : undefined,
  );

  registerAuditRoutes({ app, audit, financeDiagnostics });

  return Object.assign(
    app,
    createBackgroundJobs({
      dependencies,
      now,
      runCloudStorage,
      accountDeletion,
      accountEmails,
      canonicalFinanceMaintenance,
      connectors,
      expireUnreviewedChallenges,
      financeCloses,
      financeEvidenceRefresh,
      financeMailScanRuntime,
      financeMaintenance,
      financeNotificationRuntime,
      financeProviderItems,
      financeReviewBatches,
      finances,
      knowledgePurge,
      mailMaintenance,
      nativePushRuntime,
      textingRecoveryRuntime,
    }),
  );
}

function mutationContext(context: Context<AppEnv>) {
  return { principal: context.get("principal"), requestId: context.get("requestId") };
}
