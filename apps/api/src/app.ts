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
  activityVolumeQuerySchema,
  agentAccessLevels,
  agentAccessOptions,
  assistantDomains,
  calendarHostScopes,
  chosenAccessScopes,
  cloudStoragePath,
  confirmEmailVerificationInputSchema,
  connectICloudInputSchema,
  connectImapInputSchema,
  coordinatorHostScopes,
  createAccessTokenInputSchema,
  createInvitationInputSchema,
  deleteAccountInputSchema,
  desktopActivityQuerySchema,
  featureAccessPolicies,
  loginInputSchema,
  managedMailHostScopes,
  type OAuthApproval,
  type OAuthAuthorizeRequest,
  oauthApprovalInputSchema,
  oauthAuthorizeRequestSchema,
  packAuthorizeRequest,
  pinterestPinsQuerySchema,
  registerInputSchema,
  requestPasswordResetInputSchema,
  resetPasswordInputSchema,
  startGoogleAuthorizationInputSchema,
  tasksHostScopes,
  textingAgentScopes,
  updateAccountSetupInputSchema,
  updatePinterestWallpaperSettingsInputSchema,
  updateUserInputSchema,
  validateInvitationInputSchema,
  weatherLocationSearchQuerySchema,
  weatherQuerySchema,
  workspaceScopes,
} from "@personal-os/domain";
import { and, eq, isNull, sql } from "drizzle-orm";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { z } from "zod";
import { createAccountDeletionService } from "./account-deletion-service.js";
import { createAccountEmailService } from "./account-email-service.js";
import {
  type AuthenticatedPrincipal,
  getAccountEntitlements,
  requireEntitledRoute,
} from "./account-entitlements.js";
import { createActiveReminderService } from "./active-reminder-service.js";
import { createAgentAccessWorkItemService } from "./agent-access-work-items.js";
import { createAgentAccountService } from "./agent-account-service.js";
import { createAgentOverviewService } from "./agent-overview-service.js";
import { createAgentSetupService, workspaceAgentHost } from "./agent-setup-service.js";
import { createAppearanceService } from "./appearance-service.js";
import { createAssistantService } from "./assistant-service.js";
import { createAuditService } from "./audit.js";
import { createAuthService } from "./auth-service.js";
import { createAutomationHostService } from "./automation-host-service.js";
import {
  createCalendarAgentHostService,
  createCalendarAgentService,
} from "./calendar-agent-service.js";
import { calendarProviderReconciliationLog } from "./calendar-provider-log.js";
import { createCalendarService } from "./calendar-service.js";
import { createCalendarStewardshipService } from "./calendar-stewardship-service.js";
import { createCalendarTodayService } from "./calendar-today-service.js";
import { createICloudService } from "./cloud-icloud-service.js";
import { createCloudStorageFilesService } from "./cloud-storage-files-service.js";
import { createCloudStorageService } from "./cloud-storage-service.js";
import { createComputerService } from "./computer-service.js";
import { officialAgentSkill } from "./config.js";
import {
  createConnectionAccessService,
  findReturningConnection,
} from "./connection-access-service.js";
import { createConnectorService } from "./connector-service.js";
import { createCoordinatorHostService } from "./coordinator-host-service.js";
import { createCustomAutomationService } from "./custom-automation-service.js";
import { createDailyBriefService, listAllIncompleteReminders } from "./daily-brief-service.js";
import { createDesktopActivityService } from "./desktop-activity-service.js";
import { createDesktopReleaseService } from "./desktop-release-service.js";
import { createEmailDelivery } from "./email-delivery.js";
import { AppError, errorResponse } from "./errors.js";
import { createExecutionPolicyService } from "./execution-policy-service.js";
import { createFinanceActivityService } from "./finance/activity-service.js";
import { createFinanceAgentStepsService } from "./finance/agent-steps-service.js";
import { createFinanceAttentionService } from "./finance/attention-service.js";
import { createFinanceBalanceHistoryService } from "./finance/balance-history-service.js";
import { createFinanceBudgetBaselineQualificationService } from "./finance/baseline-qualification-service.js";
import { createFinanceBudgetCloseService } from "./finance/budget-close-service.js";
import { createFinanceBudgetPolicyService } from "./finance/budget-policy-service.js";
import { createFinanceChallengeExpiry } from "./finance/challenge-expiry.js";
import {
  drainFinanceChannelOutbox,
  type FinanceChannelOutboxDrainResult,
} from "./finance/channel-outbox.js";
import {
  type FinanceChatDeferredPostResult,
  postDeferredFinanceChatMessages,
} from "./finance/chat-messages.js";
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
import { createFinanceMailAccountsService } from "./finance/mail-accounts-service.js";
import { createFinanceMaintenanceExecutionService } from "./finance/maintenance-execution-service.js";
import { createFinanceMaintenanceIntentService } from "./finance/maintenance-intent-service.js";
import { runFinanceMaintenanceTick } from "./finance/maintenance-tick.js";
import { createFinanceOnboardingEvidenceLoader } from "./finance/onboarding-evidence.js";
import { createFinanceOnboardingRepository } from "./finance/onboarding-repository.js";
import { createFinanceOpeningPositionService } from "./finance/opening-position-service.js";
import { createFinancePaydayService } from "./finance/payday-service.js";
import { createFinancePersonFactQuestions } from "./finance/person-fact-questions.js";
import { createFinancePersonFactsService } from "./finance/person-facts-service.js";
import { createFinancePositionService } from "./finance/position-service.js";
import { createFinanceReviewBacklogService } from "./finance/review-backlog-service.js";
import { createFinanceReviewBatchService } from "./finance/review-batch-service.js";
import { createFinanceSetupDraftService } from "./finance/setup-draft-service.js";
import { createFinanceSmsPort } from "./finance/sms-answer-port.js";
import { createFinanceSmsApprovalService } from "./finance/sms-approval-service.js";
import { createFinanceSmsContextDispatcher } from "./finance/sms-context-dispatcher.js";
import { createFinanceSpendingService } from "./finance/spending-service.js";
import { createFinanceStatedDecisionService } from "./finance/stated-decision-service.js";
import { resolveFinanceWorks } from "./finance/work-resolver.js";
import { createFinanceActionService } from "./finance-action-service.js";
import { createFinanceChallengeService } from "./finance-challenge-service.js";
import { createFinanceHostDispatcher } from "./finance-host-dispatcher.js";
import { createFinanceMaintenanceService } from "./finance-maintenance-service.js";
import {
  createFinanceNotificationDispatcher,
  runFinanceReconciliationStages,
} from "./finance-notification-runtime.js";
import { createFinanceOnboardingService } from "./finance-onboarding-service.js";
import { createFinancePeriodReviewService } from "./finance-period-review-service.js";
import { createFinancePlaybookService } from "./finance-playbook-service.js";
import { createFinanceProviderItemService } from "./finance-provider-item-service.js";
import { createFinanceService } from "./finance-service.js";
import { createFinanceSmsAcknowledgementDispatcher } from "./finance-sms-acknowledgement.js";
import { createFinanceStatusService } from "./finance-status-service.js";
import { createGoalsService } from "./goals-service.js";
import { createGooglePubSubAuth, GooglePubSubAuthError } from "./google-pubsub-auth.js";
import { createHabitService } from "./habit-service.js";
import { invitationPhoneInput, invitationPhoneVerification } from "./invitation-phone.js";
import { createKnowledgeContextService } from "./knowledge/context-service.js";
import { createKnowledgeCoreService } from "./knowledge/core-service.js";
import { createKnowledgeExportService } from "./knowledge/export-service.js";
import { createKnowledgeLifecycleService } from "./knowledge/lifecycle-service.js";
import { createKnowledgePurgeService } from "./knowledge/purge-service.js";
import { createKnowledgeRecordService } from "./knowledge/record-service.js";
import { createKnowledgeSearchService } from "./knowledge/search-service.js";
import { createKnowledgeTagService } from "./knowledge/tag-service.js";
import { createKnowledgeWorkflowMemory } from "./knowledge/workflow-memory.js";
import { createLocalManagerDemo } from "./local-manager-demo.js";
import { createManagedMailHostService } from "./mail-host-service.js";
import { drainMailIngestOutbox, type MailIngestDrainResult } from "./mail-ingest-outbox.js";
import { createMailMaintenanceService } from "./mail-maintenance-service.js";
import { createManagedMailNoticeDispatcher } from "./mail-managed-notices.js";
import { createMailService } from "./mail-service.js";
import { createMailStewardshipService } from "./mail-stewardship-service.js";
import { createNativePushRuntime } from "./native-push-runtime.js";
import { createNativePushService } from "./native-push-service.js";
import { createApnsTransport } from "./native-push-transport.js";
import { createNoteRecords } from "./notes/records.js";
import { createNotesService } from "./notes/service.js";
import { createNotificationService } from "./notification-service.js";
import { createOAuthService } from "./oauth-service.js";
import { type OAuthTokenError, oauthTokenError, readOAuthTokenForm } from "./oauth-token-error.js";
import { createOpenApiDocument } from "./openapi.js";
import { createPinterestService } from "./pinterest-service.js";
import { qaFixtureClockEnabled } from "./qa-fixture-clock.js";
import { createFixedWindowRateLimiter } from "./rate-limit.js";
import { readinessPayload } from "./release-revision.js";
import { createReminderService } from "./reminder-service.js";
import { readBoundedRequestBody } from "./request-body.js";
import { createRitualService } from "./ritual-service.js";
import { registerActiveReminderRoutes } from "./routes/active-reminders.js";

import { registerAgentAccountRoutes } from "./routes/agent-accounts.js";
import { registerAgentOverviewRoutes } from "./routes/agent-overview.js";
import { registerAgentSetupRoutes } from "./routes/agent-setup.js";
import { registerAppearanceRoutes } from "./routes/appearances.js";
import { registerAssistantRoutes } from "./routes/assistant.js";
import { registerAutomationHostRoutes } from "./routes/automation-hosts.js";
import { registerCalendarRoutes } from "./routes/calendar.js";
import { registerCalendarAgentRoutes } from "./routes/calendar-agent.js";
import { registerCloudStorageRoutes } from "./routes/cloud-storage.js";
import { registerComputerReportRoutes, registerComputerRoutes } from "./routes/computers.js";
import { registerCoordinatorHostRoutes } from "./routes/coordinator-hosts.js";
import { registerCustomAutomationRoutes } from "./routes/custom-automations.js";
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
import { registerObservationRoutes } from "./routes/observations.js";
import { registerPlaidWebhookRoutes } from "./routes/plaid-webhooks.js";
import { registerReminderRoutes } from "./routes/reminders.js";
import { registerRitualRoutes } from "./routes/rituals.js";
import {
  registerScheduleProposals,
  scheduleProposalPreparer,
} from "./routes/schedule-proposals.js";
import { registerSharingRoutes } from "./routes/sharing.js";
import { registerSpecialistRequests } from "./routes/specialist-requests.js";
import {
  requestMetadata as metadata,
  parseBody,
  requestSource,
  requireHuman,
  requireScope,
} from "./routes/support.js";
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
import { registerWeekPlanRoutes } from "./routes/week-plan.js";
import { registerWeeklyReview } from "./routes/weekly-review.js";
import { registerWorkspaceAgentChatRoutes } from "./routes/workspace-agent-chat.js";
import { registerWorkspaceSearchRoutes } from "./routes/workspace-search.js";
import { hashToken, secretMatches } from "./security.js";
import { createSharingService } from "./sharing-service.js";
import { createTaskListService } from "./task-list-service.js";
import { createTaskProjectService } from "./task-project-service.js";
import { createTaskService } from "./task-service.js";
import { createTaskTemplateService } from "./task-template-service.js";
import { createTaskWorkspaceService } from "./task-workspace-service.js";
import { createTasksAgentHostService, createTasksAgentService } from "./tasks-agent-service.js";
import { createTextingAgentDispatcher } from "./texting-agent-dispatcher.js";
import { createTextingAgentNotices } from "./texting-agent-notices.js";
import { createTextingAgentService } from "./texting-agent-service.js";
import { createTextingRecoveryDispatcher } from "./texting-recovery-dispatcher.js";
import { createTextingRecoveryRuntime } from "./texting-recovery-runtime.js";
import { createTextingRecoveryService } from "./texting-recovery-service.js";
import { createTextingService } from "./texting-service.js";
import { createSmsAdmission, createSmsApprovalAdmission } from "./texting-sms-admission.js";
import { listClosingChoices } from "./today-choices.js";
import { createDashboardNotices } from "./today-dashboard-notices.js";
import { createTodayGlanceWiring } from "./today-glance-wiring.js";
import { createTodayBriefingBody } from "./today-morning-briefing.js";
import type { AppDependencies, AppEnv, Principal } from "./types.js";
import { createWaitlist, waitlistConfirmInput, waitlistInput } from "./waitlist.js";
import { createWeatherService } from "./weather-service.js";
import { createWeekPlanService } from "./week-plan-service.js";
import { requireWorkspaceSourceExecution } from "./workspace-execution.js";
import { createWorkspaceMaintenanceService } from "./workspace-maintenance-service.js";
import { createXBookmarksService } from "./x-bookmarks-service.js";

export type PersonalOsApp = Hono<AppEnv> & {
  backfillFinanceProviderItems: () => Promise<{
    blocked: number;
    complete: boolean;
    created: number;
    linked: number;
    replayDue: number;
  }>;
  backfillFinanceCashflowInsights: () => Promise<{ processed: number }>;
  runFinanceAccountRepairs: () => Promise<{ processed: number }>;
  closeDueFinanceMonths: () => Promise<{ closed: number; failed: number }>;
  backfillFinanceLedgerIntegrity: () => Promise<{
    confirmedMovements: number;
    paired: number;
    processed: number;
  }>;
  backfillFinanceLearning: () => Promise<{ processed: number }>;
  backfillFinanceSetupIntegrity: () => Promise<{
    categoriesComplete: boolean;
    categoriesInserted: number;
    claimed: boolean;
    processed: number;
    profileRowsScanned: number;
    profilesComplete: boolean;
    profilesDemoted: number;
    userRowsScanned: number;
  }>;
  dispatchDueMailRuleWork: () => Promise<void>;
  dispatchMailIngestOutbox: () => Promise<MailIngestDrainResult>;
  dispatchFinanceChannelOutbox: () => Promise<
    FinanceChannelOutboxDrainResult & FinanceChatDeferredPostResult
  >;
  dispatchDueMailMaintenance: () => Promise<void>;
  dispatchDueFinanceMaintenance: () => Promise<void>;
  runTextingRecovery: () => Promise<void> | null;
  runFinanceNotifications: () => Promise<void> | null;
  runKnowledgePurge: () => Promise<void>;
  /** Withdraws bank, Google and X access left behind by deleted accounts. */
  sendAccountEmails: () => Promise<{ failed: number; expired: number }>;
  revokeDeletedCredentials: () => Promise<{ failed: number; expired: number }>;
  dispatchNativePush: () => Promise<void> | null;
  /** One pass over due looks through Mail for missed accounts; `null` while quiescing. */
  runFinanceMailScans: () => Promise<{ claimed: number }> | null;
  quiesceTextingRecovery: () => void;
  superviseICloudMail: () => Promise<void>;
  /** Reads storage accounts that are due and sends waiting file changes. */
  runCloudStorage: () => Promise<void>;
  syncDueConnectors: () => Promise<{
    attempted: number;
    failed: number;
    recovered: number;
    skipped: number;
    succeeded: number;
  }>;
  syncDueFinances: () => Promise<{
    attempted: number;
    failed: number;
    recovered: number;
    skipped: number;
    succeeded: number;
  }>;
};

// The purge runs well inside the daily guarantee for Trash retention.
const knowledgePurgeIntervalMs = 6 * 60 * 60 * 1000;
const knowledgePurgeBatchSize = 100;
/** A caller's own request id is kept in logs and Activity, so it stays short and plain. */
const requestIdPattern = /^[\w.:-]{1,128}$/;
const auditQuerySchema = z.object({
  /** What the person did themselves, or everything done for them. */
  actor: z.enum(["agent", "user"]).optional(),
  /** Leaves out routine syncs and check-ins, so a page holds only what changed. */
  changes: z.literal("true").optional(),
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const googleCallbackSchema = z.object({
  code: z.string().min(1).optional(),
  error: z.string().min(1).optional(),
  iss: z.string().min(1).optional(),
  state: z.string().min(1),
});
const gmailPushEnvelopeSchema = z.object({
  message: z.object({
    data: z.string().min(1).max(16_384),
    messageId: z.string().min(1).max(256),
  }),
  subscription: z.string().min(1).max(512),
});
const gmailPushDataSchema = z.object({
  emailAddress: z.email().max(320),
  historyId: z.string().regex(/^\d+$/u).max(64),
});
const calendarNotificationHeadersSchema = z.object({
  channelId: z.string().uuid(),
  messageNumber: z.string().regex(/^\d+$/u).max(64),
  resourceId: z.string().min(1).max(512),
  resourceState: z.enum(["exists", "not_exists", "sync"]),
  token: z.string().min(32).max(512),
});
const GMAIL_PUSH_BODY_LIMIT_BYTES = 32_768;

const oauthRegisterSchema = z.object({
  client_name: z.string().trim().min(1).max(120),
  redirect_uris: z.array(z.url().max(2_048)).min(1).max(20),
});
const xCallbackSchema = googleCallbackSchema;
const xBookmarkListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const xFolderInputSchema = z.object({ folderId: z.string().min(1).max(100) });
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
  const observeRejectedNotification = (
    requestId: string,
    status: number,
    subscriptionKind?: "gmail_mailbox",
  ) =>
    dependencies.log?.({
      durationMs: 0,
      event: "connector_notification_received",
      method: "POST",
      notificationDisposition: "rejected",
      path: "/v1/connectors/google/notifications",
      provider: "google",
      requestId,
      status,
      subscriptionKind,
    });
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
  // A signed-in person types the address these go to; bound how many one account can send.
  const confirmationEmailRateLimiter = createFixedWindowRateLimiter({
    maxRequests: 5,
    now: () => now().getTime(),
    windowMs: 15 * 60_000,
  });
  // Anyone can type an address here. Each network gets a few reset emails for it, so nobody else
  // can use up the owner's, and the wider limit bounds what one inbox can be sent in all.
  const recoveryNetworkRateLimiter = createFixedWindowRateLimiter({
    maxRequests: 5,
    now: () => now().getTime(),
    windowMs: 15 * 60_000,
  });
  const recoveryEmailRateLimiter = createFixedWindowRateLimiter({
    maxRequests: 15,
    now: () => now().getTime(),
    windowMs: 15 * 60_000,
  });
  // Wrong passwords for one address, however many networks they come from.
  const wrongPasswordRateLimiter = createFixedWindowRateLimiter({
    maxRequests: 30,
    now: () => now().getTime(),
    windowMs: 60 * 60_000,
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
  const resource = dependencies.config.mcpResourceUrl ?? `${dependencies.config.apiBaseUrl}/mcp`;
  const oauthConnectionEnded = () =>
    dependencies.log?.({
      durationMs: 0,
      event: "oauth_connection_ended_on_reuse",
      method: "POST",
      path: "/oauth/token",
      requestId: randomUUID(),
      status: 400,
    });
  // Preserve the exact stored audience of existing grants. Canonicalize the texting URL for discovery.
  const createResourceGrants = (general: string) => {
    const texting = new URL(`${general.replace(/\/$/, "")}/texting`).href;
    return {
      general: createOAuthService({
        db: dependencies.db,
        now,
        onConnectionEnded: oauthConnectionEnded,
        resource: general,
      }),
      generalResource: general,
      texting: createOAuthService({
        db: dependencies.db,
        now,
        onConnectionEnded: oauthConnectionEnded,
        resource: texting,
        supportedScopes: textingAgentScopes,
        tokenName: "nohmi Texting",
      }),
      textingResource: texting,
    };
  };
  const currentGrants = createResourceGrants(resource);
  const { general: oauth, texting: textingOAuth, textingResource } = currentGrants;
  // A grant belongs to the exact resource it was issued for, so clients connected before a domain
  // move keep working against their own resource until they reconnect at the current one.
  const { legacyMcpResourceUrl } = dependencies.config;
  const resourceGrants =
    legacyMcpResourceUrl && legacyMcpResourceUrl !== resource
      ? [currentGrants, createResourceGrants(legacyMcpResourceUrl)]
      : [currentGrants];
  const isTextingResource = (value: string | undefined) =>
    resourceGrants.some((grants) => grants.textingResource === value);
  function oauthForResource(requested: unknown) {
    for (const grants of resourceGrants) {
      if (requested === grants.generalResource) return grants.general;
      if (requested === grants.textingResource) return grants.texting;
    }
    throw new AppError(
      "invalid_request",
      "This authorization server only issues tokens for the nohmi MCP resource.",
    );
  }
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
  async function completeCloudCallback(
    context: Context<AppEnv>,
    provider: "dropbox" | "google",
    query: z.infer<typeof googleCallbackSchema>,
  ): Promise<Response> {
    const location = new URL(cloudStoragePath, dependencies.config.appBaseUrl);
    try {
      const result = await cloudStorage.finishConnecting(provider, {
        ...(query.code ? { code: query.code } : {}),
        ...(query.error ? { error: query.error } : {}),
        ...(query.iss ? { issuer: query.iss } : {}),
        requestId: context.get("requestId"),
        state: query.state,
      });
      if ("accountId" in result) {
        location.searchParams.set("connected", result.accountId);
        kickCloudStorage(cloudStorage.readDue);
      } else location.searchParams.set("problem", result.problem);
    } catch {
      dependencies.log?.({
        durationMs: 0,
        event: "connector_authorization_callback_failed",
        method: "GET",
        path: context.req.path,
        provider,
        requestId: context.get("requestId"),
        status: 503,
      });
      location.searchParams.set("problem", "failed");
    }
    return callbackRedirect(context, location);
  }
  const xBookmarks = createXBookmarksService({
    db: dependencies.db,
    encryptionKey: dependencies.config.encryptionKey,
    now,
    xRedirectUri: dependencies.config.xRedirectUri,
    x,
  });
  function connectorCallbackRedirect(
    context: Context<AppEnv>,
    returnPath: "/setup" | "/settings?section=connections",
    attemptId: string | null,
  ): Response {
    const location = new URL(returnPath, dependencies.config.appBaseUrl);
    if (attemptId) location.searchParams.set("connection_attempt", attemptId);
    else location.searchParams.set("connection_result", "restart_required");
    return callbackRedirect(context, location);
  }
  function callbackRedirect(context: Context<AppEnv>, location: URL): Response {
    context.header("Cache-Control", "no-store");
    context.header("Pragma", "no-cache");
    context.header("Referrer-Policy", "no-referrer");
    context.header("X-Content-Type-Options", "nosniff");
    return context.redirect(location.toString(), 303);
  }
  async function completeConnectorCallback(
    context: Context<AppEnv>,
    provider: "google" | "x",
    operation: () => Promise<{
      attemptId: string | null;
      returnPath: "/setup" | "/settings?section=connections";
    }>,
  ): Promise<Response> {
    try {
      const result = await operation();
      return connectorCallbackRedirect(context, result.returnPath, result.attemptId);
    } catch {
      dependencies.log?.({
        durationMs: 0,
        event: "connector_authorization_callback_failed",
        method: "GET",
        path: context.req.path,
        provider,
        requestId: context.get("requestId"),
        status: 503,
      });
      return connectorCallbackRedirect(context, "/settings?section=connections", null);
    }
  }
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
  const accountEmails = createAccountEmailService({
    db: dependencies.db,
    now,
    send: {
      email_changed: (address) => sendEmailChangedNotice(address),
      password_reset: (address) => sendPasswordReset(address),
    },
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
    mcpUrl: resource,
    textingMcpUrl: textingResource,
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
  let knowledgePurgedAt = Number.NEGATIVE_INFINITY;
  let knowledgePurgeRunning = false;
  const goalService = createGoalsService({ db: dependencies.db, now });
  const maintenance = createWorkspaceMaintenanceService({ db: dependencies.db, now });
  const managedMailHosts = createManagedMailHostService(dependencies.db, now);
  const coordinatorHosts = createCoordinatorHostService(dependencies.db, now);
  const calendarAgentHosts = createCalendarAgentHostService(dependencies.db, now);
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
  const nativePush = createNativePushService({
    appBaseUrl: dependencies.config.appBaseUrl,
    db: dependencies.db,
    encryptionKey: dependencies.config.encryptionKey,
    config: pushConfig,
    transport: createApnsTransport(pushConfig),
    ...(dependencies.now ? { now: dependencies.now } : {}),
    log: dependencies.log,
    // The briefing reads the glance as the account owner would see it on Today.
    todayBriefingBody: createTodayBriefingBody(todayGlance),
    closingChoices,
  });
  const nativePushRuntime = createNativePushRuntime({
    db: dependencies.db,
    enabled: () => pushConfig.enabled,
    dispatch: nativePush.dispatch,
    closingChoices,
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

  const waitlist = createWaitlist(dependencies, email, now);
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

  app.post("/v1/waitlist", bodyLimit({ maxSize: 32 * 1024 }), async (context) => {
    const formPost = context.req
      .header("content-type")
      ?.startsWith("application/x-www-form-urlencoded");
    const entry = formPost
      ? waitlistInput.parse(await context.req.parseBody())
      : await parseBody(context, waitlistInput);
    await waitlist.request(entry);
    return formPost
      ? context.text("Check your email to confirm your waitlist request.")
      : context.body(null, 204);
  });
  app.post("/v1/waitlist/confirm", bodyLimit({ maxSize: 1024 }), async (context) => {
    const { token } = await parseBody(context, waitlistConfirmInput);
    await waitlist.confirm(token);
    return context.body(null, 204);
  });
  app.post("/v1/auth/register", async (context) => {
    const input = await parseBody(context, registerInputSchema);
    const details = input.inviteCode ? await auth.invitationDetails(input.inviteCode) : undefined;
    let verified: { phone: string; key: string } | undefined;
    if (details?.waitlist && input.inviteCode) {
      if (details.waitlist.email !== input.email || !input.phoneCode || !input.phoneChallenge)
        throw new AppError("forbidden", "Verify your phone to redeem this invitation.");
      verified = {
        phone: await invitePhone.confirm(input.inviteCode, input.phoneChallenge, input.phoneCode),
        key: dependencies.config.encryptionKey,
      };
    }
    const result = await auth.register(
      input,
      metadata(context, dependencies.config.trustProxy),
      verified,
    );
    if (!result.user.emailVerified) await sendVerificationAfterSave(context, result.user);
    setSessionCookie(context, dependencies, result.token, result.expiresAt);
    return context.json({ sessionToken: result.token, user: result.user }, 201);
  });
  app.post("/v1/auth/invitations/validate", async (context) => {
    const { inviteCode } = await parseBody(context, validateInvitationInputSchema);
    context.header("Cache-Control", "no-store");
    return context.json(await auth.invitationDetails(inviteCode));
  });
  app.post("/v1/auth/invitations/phone", async (context) => {
    const { inviteCode, phone } = await parseBody(context, invitationPhoneInput);
    const invite = await auth.invitationDetails(inviteCode);
    if (!invite.waitlist)
      throw new AppError("forbidden", "A current waitlist invitation is required.");
    context.header("Cache-Control", "no-store");
    return context.json({ challenge: await invitePhone.start(inviteCode, phone) });
  });
  app.post("/v1/auth/login", async (context) => {
    const input = await parseBody(context, loginInputSchema);
    // Counted for any address typed, so a refusal doesn't say whether it has an account.
    const account = hashToken(input.email);
    const limit = wrongPasswordRateLimiter.check(account);
    // Guessing on purpose must not lock the owner out where they already use nohmi. Elsewhere,
    // resetting the password opens it again.
    if (
      !limit.allowed &&
      !(await auth.signedInFrom(
        input.email,
        requestSource(context, dependencies.config.trustProxy),
      ))
    ) {
      context.header("retry-after", String(limit.retryAfterSeconds));
      throw new AppError(
        "rate_limited",
        "Too many wrong passwords. Reset your password, or try again in an hour.",
      );
    }
    const result = await auth.login(input, metadata(context, dependencies.config.trustProxy));
    if (limit.allowed) wrongPasswordRateLimiter.refund(account);
    setSessionCookie(context, dependencies, result.token, result.expiresAt);
    return context.json({ sessionToken: result.token, user: result.user });
  });
  app.post("/v1/auth/recovery", async (context) => {
    const input = await parseBody(context, requestPasswordResetInputSchema);
    // Counted before looking for an account, so a refusal doesn't say whether there is one.
    const address = hashToken(input.email);
    const network = recoveryNetworkRateLimiter.check(
      `${address}:${requestSource(context, dependencies.config.trustProxy)}`,
    );
    const limit = network.allowed ? recoveryEmailRateLimiter.check(address) : network;
    if (!limit.allowed) {
      context.header("retry-after", String(limit.retryAfterSeconds));
      throw new AppError("rate_limited", "Too many reset emails. Try again in a few minutes.");
    }
    await accountEmails.requestPasswordReset(input.email);
    // Not awaited: waiting only when there is an account would show that there is one.
    void sendAccountEmails();
    return context.body(null, 204);
  });
  app.post("/v1/auth/password-reset", async (context) => {
    const input = await parseBody(context, resetPasswordInputSchema);
    const address = await auth.resetPassword(input.token, input.password, input.disconnectAgents);
    wrongPasswordRateLimiter.clear(hashToken(address));
    return context.body(null, 204);
  });
  app.post("/v1/auth/email-verification/confirm", async (context) => {
    const input = await parseBody(context, confirmEmailVerificationInputSchema);
    return context.json({ user: await auth.verifyEmail(input.token) });
  });
  app.get("/v1/connectors/google/callback", async (context) => {
    const parsed = googleCallbackSchema.safeParse(context.req.query());
    if (!parsed.success) {
      return connectorCallbackRedirect(context, "/settings?section=connections", null);
    }
    const query = parsed.data;
    // Google sends every sign-in to this one address, and the state says what it was for.
    if (await cloudStorage.startedGoogle(query.state).catch(() => false))
      return completeCloudCallback(context, "google", query);
    return completeConnectorCallback(context, "google", () =>
      connectors.handleGoogleAuthorizationCallback({
        ...(query.code ? { code: query.code } : {}),
        ...(query.error ? { error: query.error } : {}),
        ...(query.iss ? { issuer: query.iss } : {}),
        requestId: context.get("requestId"),
        state: query.state,
      }),
    );
  });
  app.post("/v1/connectors/google/gmail/notifications", async (context) => {
    if (
      !dependencies.config.googleGmailPushEnabled ||
      !verifyGooglePubSubToken ||
      !dependencies.config.googleGmailPubsubSubscription
    ) {
      return context.body(null, 404);
    }
    const authorizationHeader = context.req.header("authorization") ?? "";
    const match = /^Bearer ([A-Za-z0-9._~-]+)$/u.exec(authorizationHeader);
    if (!match?.[1]) {
      observeRejectedNotification(context.get("requestId"), 401, "gmail_mailbox");
      return context.body(null, 401);
    }
    try {
      await verifyGooglePubSubToken(match[1]);
    } catch (error) {
      const status = error instanceof GooglePubSubAuthError && error.retryable ? 503 : 401;
      observeRejectedNotification(context.get("requestId"), status, "gmail_mailbox");
      return context.body(null, status);
    }
    const contentLength = Number(context.req.header("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > GMAIL_PUSH_BODY_LIMIT_BYTES) {
      observeRejectedNotification(context.get("requestId"), 413, "gmail_mailbox");
      return context.body(null, 413);
    }
    const raw = await readBoundedRequestBody(context.req.raw, GMAIL_PUSH_BODY_LIMIT_BYTES);
    if (raw === null) {
      observeRejectedNotification(context.get("requestId"), 413, "gmail_mailbox");
      return context.body(null, 413);
    }
    let envelope: z.infer<typeof gmailPushEnvelopeSchema>;
    let data: z.infer<typeof gmailPushDataSchema>;
    try {
      envelope = gmailPushEnvelopeSchema.parse(JSON.parse(raw));
      if (envelope.subscription !== dependencies.config.googleGmailPubsubSubscription) {
        observeRejectedNotification(context.get("requestId"), 404, "gmail_mailbox");
        return context.body(null, 404);
      }
      const decoded = Buffer.from(envelope.message.data, "base64");
      if (decoded.length > 8_192) {
        observeRejectedNotification(context.get("requestId"), 413, "gmail_mailbox");
        return context.body(null, 413);
      }
      data = gmailPushDataSchema.parse(JSON.parse(decoded.toString("utf8")));
    } catch {
      observeRejectedNotification(context.get("requestId"), 400, "gmail_mailbox");
      return context.body(null, 400);
    }
    try {
      const result = await connectors.receiveGmailNotification(data.emailAddress, data.historyId);
      return context.body(null, result === "unknown" ? 404 : 204);
    } catch {
      observeRejectedNotification(context.get("requestId"), 503, "gmail_mailbox");
      return context.body(null, 503);
    }
  });
  app.post("/v1/connectors/google/calendar/notifications", async (context) => {
    if (!dependencies.config.googleCalendarPushEnabled) return context.body(null, 404);
    const contentLength = Number(context.req.header("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > 0) {
      observeRejectedNotification(context.get("requestId"), 413);
      return context.body(null, 413);
    }
    const parsed = calendarNotificationHeadersSchema.safeParse({
      channelId: context.req.header("x-goog-channel-id"),
      messageNumber: context.req.header("x-goog-message-number"),
      resourceId: context.req.header("x-goog-resource-id"),
      resourceState: context.req.header("x-goog-resource-state"),
      token: context.req.header("x-goog-channel-token"),
    });
    if (!parsed.success) {
      observeRejectedNotification(context.get("requestId"), 400);
      return context.body(null, 400);
    }
    try {
      const result = await connectors.receiveCalendarNotification(parsed.data);
      return context.body(null, result === "unknown" ? 404 : 204);
    } catch {
      observeRejectedNotification(context.get("requestId"), 503);
      return context.body(null, 503);
    }
  });
  app.get("/v1/cloud-storage/callback/dropbox", async (context) => {
    const parsed = googleCallbackSchema.safeParse(context.req.query());
    if (parsed.success) return completeCloudCallback(context, "dropbox", parsed.data);
    const location = new URL(cloudStoragePath, dependencies.config.appBaseUrl);
    location.searchParams.set("problem", "failed");
    return callbackRedirect(context, location);
  });
  app.get("/v1/x-bookmarks/callback", async (context) => {
    const parsed = xCallbackSchema.safeParse(context.req.query());
    if (!parsed.success) {
      return connectorCallbackRedirect(context, "/settings?section=connections", null);
    }
    const query = parsed.data;
    return completeConnectorCallback(context, "x", () =>
      xBookmarks.handleAuthorizationCallback({
        ...(query.code ? { code: query.code } : {}),
        ...(query.error ? { error: query.error } : {}),
        requestId: context.get("requestId"),
        state: query.state,
      }),
    );
  });

  const isTextingGrant = (grant: ReturnType<typeof oauthForResource>) =>
    resourceGrants.some((grants) => grants.texting === grant);
  /** What this account can grant of what the client asked for; the approval page shows the same. */
  const grantableScopes = async (
    grant: ReturnType<typeof oauthForResource>,
    userId: string,
    requested: string | undefined,
  ) => {
    const scopes = grant.parseScopes(requested);
    const granted = workspaceScopes(
      scopes,
      (await getAccountEntitlements(dependencies.db, userId))?.workspaces ?? [],
    );
    // The texting connector works only with its exact scope set.
    return isTextingGrant(grant) && granted.length !== scopes.length ? [] : granted;
  };
  /** Either address of the same connector counts, so a move to a new domain keeps the agent. */
  const earlierConnection = (
    grant: ReturnType<typeof oauthForResource>,
    userId: string,
    request: OAuthAuthorizeRequest,
  ) =>
    findReturningConnection(dependencies.db, {
      userId,
      clientId: request.client_id,
      redirectUri: request.redirect_uri,
      resources: resourceGrants.map((grants) =>
        isTextingGrant(grant) ? grants.textingResource : grants.generalResource,
      ),
    });
  app.get("/.well-known/oauth-authorization-server", (context) => {
    // Discovery requires the issuer to match the origin it was read from. The endpoints are the
    // current ones, where the person's browser session lives.
    const { apiBaseUrl, legacyApiBaseUrl } = dependencies.config;
    const legacy =
      legacyApiBaseUrl !== undefined &&
      new URL(context.req.url).host === new URL(legacyApiBaseUrl).host;
    return context.json({
      authorization_endpoint: `${apiBaseUrl}/oauth/authorize`,
      code_challenge_methods_supported: ["S256"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      issuer: legacy ? legacyApiBaseUrl : apiBaseUrl,
      registration_endpoint: `${apiBaseUrl}/oauth/register`,
      response_types_supported: ["code"],
      token_endpoint: `${apiBaseUrl}/oauth/token`,
    });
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
  app.post("/oauth/register", async (context) => {
    const input = await parseBody(context, oauthRegisterSchema);
    return context.json(await oauth.registerClient(input.client_name, input.redirect_uris), 201);
  });
  // The app's own page asks for approval, so its sign-in works for a person who is signed out.
  app.get("/oauth/authorize", async (context) => {
    const query = oauthAuthorizeRequestSchema.parse(context.req.query());
    const grant = oauthForResource(query.resource);
    await grant.getAuthorizationClient(query.client_id, query.redirect_uri);
    try {
      grant.parseScopes(query.scope);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return context.redirect(oauthReturnUrl(query, "error", "invalid_scope"));
    }
    const approval = new URL("/connect", dependencies.config.appBaseUrl);
    approval.searchParams.set("request", packAuthorizeRequest(query));
    return context.redirect(approval.href);
  });
  app.post("/oauth/token", async (context) => {
    context.header("Cache-Control", "no-store");
    try {
      const field = await readOAuthTokenForm(context.req);
      const grantType = field("grant_type");
      if (grantType !== "authorization_code" && grantType !== "refresh_token")
        return context.json(
          {
            error: "unsupported_grant_type",
            error_description: "Unsupported OAuth grant type.",
          } satisfies OAuthTokenError,
          400,
        );
      const target = field("resource");
      const grant = oauthForResource(target);
      return context.json(
        grantType === "authorization_code"
          ? await grant.exchangeCode({
              clientId: field("client_id"),
              code: field("code"),
              codeVerifier: field("code_verifier"),
              redirectUri: field("redirect_uri"),
              resource: target,
            })
          : await grant.refresh({
              clientId: field("client_id"),
              refreshToken: field("refresh_token"),
              resource: target,
            }),
      );
    } catch (error) {
      const refusal = oauthTokenError(error);
      if (!refusal) throw error;
      return context.json(refusal, 400);
    }
  });

  const authenticate: MiddlewareHandler<AppEnv> = async (context, next) => {
    const authorization = context.req.header("authorization");
    let principal: AuthenticatedPrincipal;
    if (authorization?.startsWith("Bearer ")) {
      const audience = context.req.header("x-personal-os-mcp-resource");
      const internal = secretMatches(
        context.req.header("x-personal-os-mcp-key"),
        dependencies.config.mcpInternalSecret,
      );
      if (isTextingResource(audience) && !internal) {
        throw new AppError("unauthorized", "The texting connector could not be authenticated.");
      }
      principal = await auth.authenticateAccessToken(
        authorization.slice(7),
        audience && internal ? audience : undefined,
        context.get("requestId"),
        isTextingResource(audience),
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

  function clearSessionCookie(context: Context<AppEnv>) {
    setCookie(context, dependencies.config.sessionCookieName, "", {
      httpOnly: true,
      maxAge: 0,
      path: "/",
      sameSite: "Lax",
      secure: dependencies.config.production,
    });
  }
  app.post("/v1/auth/logout", async (context) => {
    const authorization = context.req.header("authorization");
    const token = authorization?.startsWith("Session ")
      ? authorization.slice(8)
      : getCookie(context, dependencies.config.sessionCookieName);
    if (token) {
      await auth.revokeSessionToken(token);
    }
    clearSessionCookie(context);
    return context.body(null, 204);
  });
  app.get("/v1/me", async (context) =>
    context.json({ user: await auth.getUser(context.get("principal").userId) }),
  );
  function limitConfirmationEmail(context: Context<AppEnv>) {
    const result = confirmationEmailRateLimiter.check(context.get("principal").userId);
    if (result.allowed) return;
    context.header("retry-after", String(result.retryAfterSeconds));
    throw new AppError("rate_limited", "Too many confirmation emails. Try again in a few minutes.");
  }
  app.patch("/v1/me", requireHuman, async (context) => {
    const input = await parseBody(context, updateUserInputSchema);
    if (input.email !== undefined) limitConfirmationEmail(context);
    const user = await auth.updateUser(context.get("principal").userId, input);
    if (input.email !== undefined) {
      void sendAccountEmails();
      await sendVerificationAfterSave(context, user);
    }
    return context.json({ user });
  });
  app.post("/v1/me/delete", async (context) => {
    await accountDeletion.deleteAccount(
      context.get("principal").userId,
      await parseBody(context, deleteAccountInputSchema),
    );
    clearSessionCookie(context);
    return context.body(null, 204);
  });
  app.patch("/v1/setup", async (context) =>
    context.json({
      user: await auth.updateAccountSetup(
        context.get("principal").userId,
        await parseBody(context, updateAccountSetupInputSchema),
      ),
    }),
  );
  app.post("/v1/auth/email-verification", async (context) => {
    limitConfirmationEmail(context);
    const user = await auth.getUser(context.get("principal").userId);
    await sendEmailVerification(user.email, user.id);
    return context.body(null, 204);
  });

  const requireOwner: MiddlewareHandler<AppEnv> = async (context, next) => {
    if (!(await auth.isOwner(context.get("principal").userId))) {
      throw new AppError("forbidden", "Only workspace owners can manage invitations.");
    }
    await next();
  };
  app.get("/v1/invitations", requireOwner, async (context) =>
    context.json({ invitations: await auth.listInvitations() }),
  );
  app.post("/v1/invitations", requireOwner, async (context) => {
    const invitation = await auth.createInvitation(
      context.get("principal").userId,
      await parseBody(context, createInvitationInputSchema),
    );
    try {
      if (invitation.email && (await auth.invitationDetails(invitation.code)).waitlist) {
        if (
          !dependencies.email &&
          !(dependencies.config.emailFrom && dependencies.config.resendApiKey)
        )
          throw new AppError("service_unavailable", "Invitation email is unavailable.");
        const url = new URL("/signup", dependencies.config.appBaseUrl);
        url.hash = new URLSearchParams({ inviteCode: invitation.code }).toString();
        await email.send({
          to: invitation.email,
          subject: "Your nohmi invitation",
          text: `Create your nohmi account: ${url.href}`,
          html: `<p><a href="${url.href}">Create your nohmi account</a></p>`,
        });
      }
    } catch (error) {
      await auth.revokeUndeliveredInvitation(invitation.id);
      throw error;
    }
    return context.json({ invitation }, 201);
  });

  app.get("/v1/sessions", async (context) => {
    const authorization = context.req.header("authorization");
    const token = authorization?.startsWith("Session ")
      ? authorization.slice(8)
      : getCookie(context, dependencies.config.sessionCookieName);
    return context.json({
      sessions: await auth.listSessions(context.get("principal").userId, token),
    });
  });
  app.delete("/v1/sessions/:id", async (context) => {
    await auth.revokeSession(context.get("principal").userId, context.req.param("id"));
    return context.body(null, 204);
  });
  app.get("/v1/access-tokens", async (context) =>
    context.json({ tokens: await auth.listAccessTokens(context.get("principal").userId) }),
  );
  app.post("/v1/access-tokens", async (context) => {
    const token = await auth.createAccessToken(
      context.get("principal").userId,
      await parseBody(context, createAccessTokenInputSchema),
      context.get("principal").sessionId,
    );
    return context.json({ token }, 201);
  });
  app.delete("/v1/access-tokens/:id", async (context) => {
    await auth.revokeAccessToken(context.get("principal").userId, context.req.param("id"));
    return context.body(null, 204);
  });
  app.get("/v1/oauth/approval", async (context) => {
    const request = oauthAuthorizeRequestSchema.parse(context.req.query());
    const { userId } = context.get("principal");
    const grant = oauthForResource(request.resource);
    const client = await grant.getAuthorizationClient(request.client_id, request.redirect_uri);
    const [scopes, earlier] = await Promise.all([
      grantableScopes(grant, userId, request.scope),
      earlierConnection(grant, userId, request),
    ]);
    return context.json({
      approval: {
        clientName: client.name,
        returnsTo: new URL(request.redirect_uri).host,
        cancelUrl: oauthReturnUrl(request, "error", "access_denied"),
        options: agentAccessOptions(scopes),
        allOrNothing: isTextingGrant(grant),
        earlier: earlier && {
          connectionId: earlier.connectionId,
          lastUsedAt: earlier.lastUsedAt,
          access: agentAccessLevels(earlier.scopes),
        },
      } satisfies OAuthApproval,
    });
  });
  app.post("/v1/oauth/approval", async (context) => {
    const { request, access, account, sameAs } = await parseBody(context, oauthApprovalInputSchema);
    const { userId } = context.get("principal");
    // Another tab can sign in as someone else while this page still shows the first account.
    if (account !== userId)
      throw new AppError("forbidden", "Your account changed. Reload this page and try again.");
    const grant = oauthForResource(request.resource);
    const requested = await grantableScopes(grant, userId, request.scope);
    if (!requested.length)
      throw new AppError("forbidden", "This account cannot grant the requested access.");
    const scopes = chosenAccessScopes(requested, access);
    if (!scopes.length)
      throw new AppError("invalid_request", "Choose at least one thing this app can read.");
    if (isTextingGrant(grant) && scopes.length !== requested.length)
      throw new AppError("invalid_request", "Texting needs all of its access to work.");
    if (
      sameAs !== undefined &&
      (await earlierConnection(grant, userId, request))?.connectionId !== sameAs
    )
      throw new AppError("invalid_request", "That earlier connection changed. Reload this page.");
    const code = await grant.authorize({
      clientId: request.client_id,
      codeChallenge: request.code_challenge,
      redirectUri: request.redirect_uri,
      sameAs,
      scopes,
      sessionId: context.get("principal").sessionId,
      userId,
    });
    return context.json({ redirectTo: oauthReturnUrl(request, "code", code) });
  });
  app.get("/v1/oauth/clients", async (context) => {
    const owner = context.get("principal").userId;
    const [general, texting] = await Promise.all([
      oauth.listAuthorizedClients(
        owner,
        resourceGrants.map((grants) => grants.generalResource),
      ),
      textingOAuth.listAuthorizedClients(
        owner,
        resourceGrants.map((grants) => grants.textingResource),
      ),
    ]);
    return context.json({
      clients: [
        ...general,
        ...texting.map((client) => ({
          ...client,
          id: `texting:${client.id}`,
          name: `${client.name} · nohmi Texting`,
        })),
      ],
    });
  });
  app.delete("/v1/oauth/clients/:id", async (context) => {
    const id = context.req.param("id");
    const dedicated = id.startsWith("texting:");
    for (const grants of resourceGrants) {
      await (dedicated ? grants.texting : grants.general).revokeAuthorizedClient(
        context.get("principal").userId,
        dedicated ? id.slice("texting:".length) : id,
      );
    }
    return context.body(null, 204);
  });

  app.get("/v1/connectors", async (context) =>
    context.json({ accounts: await connectors.listAccounts(context.get("principal").userId) }),
  );
  app.get("/v1/connectors/authorization-attempts/:id", async (context) =>
    context.json({
      attempt: await connectors.authorizationOutcome(
        context.get("principal").userId,
        context.req.param("id"),
      ),
    }),
  );
  app.post("/v1/connectors/google/start", async (context) => {
    const input = startGoogleAuthorizationInputSchema.parse({
      ...(context.req.query("accountId") ? { accountId: context.req.query("accountId") } : {}),
      ...(context.req.query("returnTo") ? { returnTo: context.req.query("returnTo") } : {}),
      ...(context.req.query("services")
        ? { services: context.req.query("services")?.split(",") }
        : {}),
    });
    return context.json({
      url: await connectors.startGoogleAuthorization(context.get("principal").userId, input),
    });
  });
  app.post("/v1/connectors/icloud", async (context) => {
    const result = await connectors.connectICloud(
      context.get("principal").userId,
      await parseBody(context, connectICloudInputSchema),
      context.get("requestId"),
    );
    return context.json({ account: { accountId: result.accountId, email: result.email } }, 201);
  });
  app.post("/v1/connectors/imap/test", async (context) => {
    await connectors.testImap(await parseBody(context, connectImapInputSchema));
    return context.json({ ok: true });
  });
  app.post("/v1/connectors/imap", async (context) => {
    const result = await connectors.connectImap(
      context.get("principal").userId,
      await parseBody(context, connectImapInputSchema),
    );
    return context.json({ account: { accountId: result.accountId, email: result.email } }, 201);
  });
  app.post("/v1/connectors/:id/sync", async (context) =>
    context.json({
      result: await connectors.syncAccount(
        context.get("principal").userId,
        context.req.param("id"),
        { context: mutationContext(context) },
      ),
    }),
  );
  app.delete("/v1/connectors/:id", async (context) => {
    await connectors.disconnect(
      context.get("principal").userId,
      context.req.param("id"),
      context.get("requestId"),
      context.get("principal"),
    );
    return context.body(null, 204);
  });

  app.post("/v1/x-bookmarks/connect/start", requireHuman, async (context) =>
    context.json({ url: await xBookmarks.startAuthorization(context.get("principal").userId) }),
  );
  app.get("/v1/x-bookmarks/account", requireHuman, async (context) =>
    context.json({ account: await xBookmarks.getAccount(context.get("principal").userId) }),
  );
  app.get("/v1/x-bookmarks/folders", requireHuman, async (context) =>
    context.json({ folders: await xBookmarks.folders(context.get("principal").userId) }),
  );
  app.put("/v1/x-bookmarks/folder", requireHuman, async (context) =>
    context.json({
      result: await xBookmarks.selectFolder(
        context.get("principal").userId,
        (await parseBody(context, xFolderInputSchema)).folderId,
      ),
    }),
  );
  app.post("/v1/x-bookmarks/sync", requireScope("bookmarks:read"), async (context) =>
    context.json({ result: await xBookmarks.sync(context.get("principal").userId) }),
  );
  app.get("/v1/x-bookmarks", requireScope("bookmarks:read"), async (context) =>
    context.json({
      bookmarks: await xBookmarks.list(
        context.get("principal").userId,
        xBookmarkListQuerySchema.parse(context.req.query()).limit,
      ),
    }),
  );
  app.delete("/v1/x-bookmarks/account", requireHuman, async (context) => {
    await xBookmarks.disconnect(context.get("principal").userId);
    return context.body(null, 204);
  });

  app.get("/v1/pinterest", async (context) =>
    context.json({ settings: await pinterest.settings(context.get("principal").userId) }),
  );
  app.get("/v1/pinterest/pins", async (context) => {
    const query = pinterestPinsQuerySchema.parse(context.req.query());
    return context.json({
      pins: await pinterest.pins(context.get("principal").userId, query.limit, query.planningDate),
    });
  });
  app.patch("/v1/pinterest", async (context) =>
    context.json({
      settings: await pinterest.updateSettings(
        context.get("principal").userId,
        await parseBody(context, updatePinterestWallpaperSettingsInputSchema),
      ),
    }),
  );
  app.post("/v1/pinterest/applied", async (context) => {
    await pinterest.recordApplied(context.get("principal").userId);
    return context.body(null, 204);
  });

  app.get("/v1/daily-brief", async (context) => {
    const user = await auth.getUser(context.get("principal").userId);
    return context.json({
      brief: await dailyBrief.dailyBrief(
        user.id,
        user.planningTimezone,
        context.get("principal").scopes,
      ),
    });
  });
  app.get("/v1/weather/locations", async (context) => {
    const { query } = weatherLocationSearchQuerySchema.parse({
      query: context.req.query("query"),
    });
    return context.json({ locations: await weather.searchLocations(query) });
  });
  app.get("/v1/weather", async (context) => {
    const query = weatherQuerySchema.parse({
      latitude: context.req.query("latitude"),
      longitude: context.req.query("longitude"),
    });
    const user = await auth.getUser(context.get("principal").userId);
    return context.json({
      weather: await weather.current({
        ...(query.latitude === undefined || query.longitude === undefined
          ? {}
          : { coordinates: { latitude: query.latitude, longitude: query.longitude } }),
        savedLocation: user.homeLocation,
      }),
    });
  });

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
  registerNotesRoutes({
    app,
    notes: createNotesService({ db: dependencies.db, now }),
    records: createNoteRecords(dependencies.db),
    mutationContext,
  });
  registerObservationRoutes(app, dependencies.db);
  registerHabitRoutes({
    app,
    habits: createHabitService({ db: dependencies.db, now, tasks }),
    mutationContext,
  });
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
    legacyApiBaseUrl && legacyAppBaseUrl
      ? { apiBaseUrl: legacyApiBaseUrl, appBaseUrl: legacyAppBaseUrl }
      : undefined,
  );

  app.get("/v1/audit/volume", async (context) => {
    const query = activityVolumeQuerySchema.parse(context.req.query());
    return context.json({
      volume: await financeDiagnostics.activityVolume(context.get("principal"), query.days),
    });
  });
  app.get("/v1/audit", async (context) => {
    const query = auditQuerySchema.parse(context.req.query());
    // Older pages follow nextCursor; existing clients keep reading events.
    return context.json(await audit.listPage(context.get("principal"), query));
  });

  async function sendEmailVerification(emailAddress: string, userId: string): Promise<void> {
    const token = await auth.createEmailVerificationToken(userId, emailAddress);
    const url = `${dependencies.config.appBaseUrl}/?verifyEmail=${encodeURIComponent(token)}`;
    await email.send({
      html: `<p>Confirm your email address for nohmi:</p><p><a href="${url}">Confirm email</a></p>`,
      subject: "Confirm your nohmi email",
      text: `Confirm your nohmi email: ${url}`,
      to: emailAddress,
    });
  }

  /**
   * For a change that is already committed: a new account has used up its invitation, and a new
   * address is the one that signs in. Reporting a failed delivery as a failed change would strand
   * the person, and setup and Profile can both send another email.
   */
  async function sendVerificationAfterSave(
    context: Context<AppEnv>,
    user: { email: string; id: string },
  ): Promise<void> {
    const startedAt = performance.now();
    try {
      await sendEmailVerification(user.email, user.id);
    } catch {
      dependencies.log?.({
        durationMs: Math.round(performance.now() - startedAt),
        event: "account_email_failed",
        method: context.req.method,
        path: context.req.path,
        requestId: context.get("requestId"),
        status: 503,
      });
    }
  }

  /** The per-minute job sends whatever this misses. */
  async function sendAccountEmails(): Promise<void> {
    await accountEmails.deliver().catch(() => {
      dependencies.log?.({
        durationMs: 0,
        event: "account_email_failed",
        method: "SCHEDULER",
        path: "/internal/account-emails",
        requestId: randomUUID(),
        status: 503,
      });
    });
  }

  async function sendEmailChangedNotice(emailAddress: string): Promise<void> {
    const url = `${dependencies.config.appBaseUrl}/support`;
    await email.send({
      html: `<p>The email for your nohmi account was changed, so this address no longer signs in.</p><p>If you didn’t do this, <a href="${url}">contact support</a> right away.</p>`,
      subject: "Your nohmi email was changed",
      text: `The email for your nohmi account was changed, so this address no longer signs in. If you didn’t do this, contact support right away: ${url}`,
      to: emailAddress,
    });
  }

  async function sendPasswordReset(emailAddress: string): Promise<void> {
    const reset = await auth.createPasswordResetToken(emailAddress);
    // The account moved to another address since the link was asked for.
    if (!reset) return;
    const { token } = reset;
    const url = `${dependencies.config.appBaseUrl}/?resetPassword=${encodeURIComponent(token)}`;
    await email.send({
      html: `<p>Reset your nohmi password:</p><p><a href="${url}">Reset password</a></p>`,
      subject: "Reset your nohmi password",
      text: `Reset your nohmi password: ${url}`,
      to: emailAddress,
    });
  }

  return Object.assign(app, {
    runTextingRecovery() {
      return textingRecoveryRuntime.run();
    },
    runFinanceNotifications() {
      return financeNotificationRuntime.run();
    },
    sendAccountEmails: accountEmails.deliver,
    revokeDeletedCredentials: accountDeletion.revokeCredentials,
    /** Purges memory past its Trash retention at most every six hours. A failed pass retries
     * on the next scheduler tick. */
    async runKnowledgePurge() {
      const startedAt = now().getTime();
      // One pass at a time: a tick that arrives while the previous pass runs leaves it alone.
      if (knowledgePurgeRunning || startedAt - knowledgePurgedAt < knowledgePurgeIntervalMs) return;
      knowledgePurgeRunning = true;
      try {
        const signal = dependencies.runtimeLifecycle?.signal;
        for (let batch = 0; batch < 10 && !signal?.aborted; batch++) {
          const { selected } = await knowledgePurge.purgeExpired({
            limit: knowledgePurgeBatchSize,
            ...(signal ? { signal } : {}),
          });
          // A short selection means nothing past retention remained when this batch began.
          if (selected < knowledgePurgeBatchSize && !signal?.aborted) {
            knowledgePurgedAt = startedAt;
            break;
          }
        }
      } finally {
        knowledgePurgeRunning = false;
      }
    },
    dispatchNativePush() {
      return nativePushRuntime.run();
    },
    runFinanceMailScans() {
      return financeMailScanRuntime.run();
    },
    quiesceTextingRecovery() {
      financeMailScanRuntime.quiesce();
      nativePushRuntime.quiesce();
      financeNotificationRuntime.quiesce();
      textingRecoveryRuntime.quiesce();
    },
    async backfillFinanceProviderItems() {
      return financeProviderItems.backfillLegacyItems();
    },
    async backfillFinanceCashflowInsights() {
      return finances.backfillCashflowInsights();
    },
    async backfillFinanceLedgerIntegrity() {
      return finances.backfillLedgerIntegrity();
    },
    async backfillFinanceLearning() {
      return finances.backfillLearning();
    },
    async backfillFinanceSetupIntegrity() {
      return finances.backfillSetupIntegrity();
    },
    async dispatchDueMailRuleWork() {
      const mailDispatchStartedAt = Date.now();
      await connectors.dispatchDueMailRuleWork().catch((error: unknown) => {
        dependencies.log?.({
          durationMs: Date.now() - mailDispatchStartedAt,
          event: "mail_rule_work_dispatch_failed",
          method: "SCHEDULER",
          path: "/internal/mail/rule-work/dispatch",
          requestId: randomUUID(),
          status: 500,
        });
        throw error;
      });
    },
    async dispatchMailIngestOutbox() {
      const signal = dependencies.runtimeLifecycle?.signal;
      return drainMailIngestOutbox({
        consumers: dependencies.mailIngestConsumers ?? [],
        db: dependencies.db,
        log: (entry) =>
          dependencies.log?.({
            code: entry.code,
            durationMs: 0,
            event: entry.code,
            method: "SCHEDULER",
            path: "/internal/mail/ingest-outbox/dispatch",
            requestId: randomUUID(),
            status: 500,
          }),
        now,
        ...(signal ? { signal } : {}),
      });
    },
    async dispatchFinanceChannelOutbox() {
      const signal = dependencies.runtimeLifecycle?.signal;
      // Deferred Finance chat posts (such as approved batch results) first, then any message an
      // API instance from the previous release wrote to the archived Finance table.
      const posts = await postDeferredFinanceChatMessages({
        db: dependencies.db,
        now,
        ...(signal ? { signal } : {}),
      });
      const drained = await drainFinanceChannelOutbox({
        db: dependencies.db,
        now,
        ...(signal ? { signal } : {}),
      });
      return { ...drained, ...posts };
    },
    async dispatchDueMailMaintenance() {
      const blocked = await mailMaintenance.resumeClearedBlocked(5);
      await mailMaintenance.dispatchDue(5);
      if (blocked.failed)
        throw new Error("Some blocked Mail maintenance runs could not be re-checked.");
    },
    runCloudStorage,
    async syncDueConnectors() {
      const observeFreshness = async () => {
        const freshnessStartedAt = Date.now();
        const freshness = await connectors.observeSyncFreshness();
        dependencies.log?.({
          durationMs: Date.now() - freshnessStartedAt,
          eligibleAccountCount: freshness.eligibleAccountCount,
          event: "connector_sync_freshness_observed",
          freshnessAgeMs: freshness.freshnessAgeMs,
          method: "SCHEDULER",
          path: "/internal/connectors/freshness",
          requestId: randomUUID(),
          status: 200,
        });
      };
      let syncResult: Awaited<ReturnType<PersonalOsApp["syncDueConnectors"]>>;
      try {
        await connectors.purgeExpiredAuthorizationAttempts();
        await connectors.renewSubscriptions();
        const triggered = await connectors.dispatchTriggeredSyncs();
        const scheduled = await connectors.syncDueAccounts();
        syncResult = {
          attempted: triggered.attempted + scheduled.attempted,
          failed: triggered.failed + scheduled.failed,
          recovered: scheduled.recovered,
          skipped: scheduled.skipped,
          succeeded: triggered.succeeded + scheduled.succeeded,
        };
      } catch (error: unknown) {
        await observeFreshness().catch(() => undefined);
        throw error;
      }
      await observeFreshness();
      return syncResult;
    },
    async superviseICloudMail() {
      if (!dependencies.config.icloudMailIdleEnabled) return;
      const signal = dependencies.runtimeLifecycle?.signal;
      if (!signal) {
        await connectors.runICloudIdlePass();
        return;
      }
      while (!signal?.aborted) {
        const startedAt = Date.now();
        try {
          await connectors.runICloudIdlePass();
        } catch {
          dependencies.log?.({
            code: "icloud_idle_supervisor_failed",
            durationMs: Date.now() - startedAt,
            event: "connector_subscription_failed",
            method: "SCHEDULER",
            path: "/internal/connectors/icloud/mail-idle",
            provider: "icloud",
            requestId: randomUUID(),
            status: 503,
            subscriptionKind: "icloud_mail_idle",
          });
        }
        await new Promise<void>((resolveDelay) => {
          const timeout = setTimeout(resolveDelay, 5_000);
          signal?.addEventListener(
            "abort",
            () => {
              clearTimeout(timeout);
              resolveDelay();
            },
            { once: true },
          );
        });
      }
    },
    /** Advance queued "Repair account" bank reads; each tick is bounded and resumable. */
    runFinanceAccountRepairs() {
      return finances.accountRepairs.runDue();
    },
    /** Records finished months whose posted records are proven. Never notifies anyone. */
    closeDueFinanceMonths() {
      return financeCloses.closeDue();
    },
    async syncDueFinances() {
      const startedAt = Date.now();
      try {
        try {
          return await finances.syncDuePlaidAccounts();
        } finally {
          await financeEvidenceRefresh.reconcilePending();
        }
      } catch {
        dependencies.log?.({
          code: "finance_sync_scheduler_failed",
          durationMs: Date.now() - startedAt,
          event: "connector_sync_failed",
          method: "SCHEDULER",
          path: "/internal/finances/sync",
          provider: "plaid",
          requestId: randomUUID(),
          status: 500,
        });
        throw new Error("Scheduled Finance synchronization failed.");
      }
    },
    async dispatchDueFinanceMaintenance() {
      await runFinanceMaintenanceTick({
        recoverAcceptedWork: () => canonicalFinanceMaintenance.recoverAcceptedWork(),
        expireUnreviewedChallenges: () => expireUnreviewedChallenges(5),
        resumeClearedBlockedRuns: () => canonicalFinanceMaintenance.resumeClearedBlockedRuns(5),
        dispatchDue: () => financeMaintenance.dispatchDue(5),
        processApprovedBatches: () => financeReviewBatches.processApproved(),
        log: dependencies.log,
      });
    },
  });
}

function mutationContext(context: Context<AppEnv>) {
  return { principal: context.get("principal"), requestId: context.get("requestId") };
}

function setSessionCookie(
  context: Context,
  dependencies: AppDependencies,
  token: string,
  expiresAt: string,
): void {
  setCookie(context, dependencies.config.sessionCookieName, token, {
    expires: new Date(expiresAt),
    httpOnly: true,
    path: "/",
    sameSite: "Lax",
    secure: dependencies.config.production,
  });
}

/** The app's own return address, with the answer to its sign-in request. */
function oauthReturnUrl(request: OAuthAuthorizeRequest, key: "code" | "error", value: string) {
  const url = new URL(request.redirect_uri);
  url.searchParams.set(key, value);
  if (request.state) url.searchParams.set("state", request.state);
  return url.href;
}
