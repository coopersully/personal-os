import type {
  DropboxConnector,
  GoogleConnector,
  ICloudConnector,
  PlaidConnector,
  TransportDiagnostics,
  TwilioConnector,
  XConnector,
} from "@personal-os/connectors";
import type { Database } from "@personal-os/database";
import type {
  AccessScope,
  ActorType,
  AgentAccessDomain,
  CalendarProvider,
  ConnectorFailureCategory,
  ConnectorSubscriptionKind,
  ConnectorSyncRecovery,
  ConnectorSyncTriggerReason,
  MailMessageIngestedConsumer,
  WithheldWorkspace,
} from "@personal-os/domain";
import type { AppConfig } from "./config.js";
import type { EmailDelivery } from "./email-delivery.js";
import type { RuntimeLifecycle } from "./runtime-lifecycle.js";

export type Principal = {
  sessionId?: string;
  authorizationConnectionId?: string;
  actorId: string;
  actorType: Extract<ActorType, "agent" | "user">;
  scopes: ReadonlySet<AccessScope>;
  userId: string;
  /** Closed to this agent by GOOGLE_AGENT_ACCESS_WITHHELD; `scopes` already leaves them out. */
  withheldWorkspaces?: readonly WithheldWorkspace[];
  /** It holds a scheduled agent's grant that was narrowed, so its scopes no longer show that. */
  scheduled?: true;
};

export type AppDependencies = {
  config: AppConfig;
  db: Database;
  fetch?: typeof globalThis.fetch;
  email?: EmailDelivery;
  google?: GoogleConnector;
  icloud?: ICloudConnector;
  log?: (entry: RequestLog) => void;
  /** In-process reactions to newly ingested inbound mail, delivered from the durable outbox. */
  mailIngestConsumers?: readonly MailMessageIngestedConsumer[];
  now?: () => Date;
  plaid?: PlaidConnector;
  runtimeLifecycle?: RuntimeLifecycle;
  twilio?: TwilioConnector;
  verifyGooglePubSubToken?: (token: string) => Promise<{ subject: string | null }>;
  dropbox?: DropboxConnector;
  x?: XConnector;
};

export type CalendarProviderReconciliationLog = {
  actorType: Extract<ActorType, "agent" | "user">;
  code: string;
  operation: string;
};

export type RequestLog = TransportDiagnostics & {
  syncSource?: "scheduled" | "triggered" | "manual";
  accountId?: string;
  capability?: "calendar" | "mail";
  ageMs?: number | undefined;
  calendarProviderReconciliation?: CalendarProviderReconciliationLog;
  category?: ConnectorFailureCategory | "timeout" | "overflow" | "unexpected";
  workspace?: AgentAccessDomain;
  source?: string;
  /** A partial read's per-source outcome; the response status stays the request's own. */
  sourceOutcome?: "failed";
  code?: string | undefined;
  disposition?: ConnectorSyncRecovery;
  durationMs: number;
  /** An internal failure's name, AppError code and stack frames; never its message. */
  errorName?: string;
  errorCode?: string;
  errorStack?: string;
  claimCount?: number;
  hostOutcome?: "accepted" | "uncertain" | "unavailable";
  eligibleAccountCount?: number;
  event:
    | "account_email_failed"
    | "calendar_provider_reconciliation"
    | "connector_authorization_callback_failed"
    | "connector_handoff_failed"
    | "connector_notification_received"
    | "connector_subscription_expired"
    | "connector_subscription_failed"
    | "connector_subscription_renewed"
    | "connector_capability_progress"
    | "connector_capability_completed"
    | "connector_capability_failed"
    | "connector_sync_progress"
    | "connector_sync_completed"
    | "connector_sync_failed"
    | "connector_sync_freshness_observed"
    | "connector_sync_recovered"
    | "connector_trigger_dispatched"
    | "connector_recovery_failed"
    | "desktop_release_unavailable"
    | "finance_sync_health_initialized"
    | "finance_host_handoff"
    | "finance_approved_batch_failed"
    | "finance_receipt_mail_search_failed"
    | "finance_sync_requested"
    | "plaid_webhook_received"
    | "plaid_webhook_registration_failed"
    | "plaid_webhook_rejected"
    | "mail_rule_work_dispatch_failed"
    | "mail_ingest_delivery_failed"
    | "mail_ingest_delivery_retry"
    | "finance_configuration_section_failed"
    | "finance_onboarding_chat_unavailable"
    | "workspace_review_search_source_failed"
    | "open_decisions_source_failed"
    | "today_glance_source_failed"
    | "today_briefing_source_failed"
    | "today_briefing_read_timed_out"
    | "today_setup_signal_failed"
    | "native_push_closing_discovery_failed"
    | "native_push_tasks_discovery_failed"
    | "native_push_events_discovery_failed"
    | "native_push_decisions_discovery_failed"
    | "native_push_connection_discovery_failed"
    | "native_push_morning_discovery_failed"
    | "native_push_refused"
    | "mail_attachment_download_failed"
    | "mail_search_failed"
    | "knowledge_workflow_memory_failed"
    | "knowledge_core_failed"
    | "oauth_connection_ended_on_reuse"
    | "request";
  section?: "profile" | "preferences" | "income" | "budget" | "accounts" | "guidance" | "execution";
  failureCount?: number;
  freshnessAgeMs?: number;
  /** Items a webhook or app open made due, or matched, for `finance_sync_requested`. */
  requestedItemCount?: number;
  matchedItemCount?: number;
  initializationComplete?: boolean;
  initializedAccountCount?: number;
  initializedManualAccountCount?: number;
  initializedPlaidCurrentAccountCount?: number;
  initializedPlaidDueAccountCount?: number;
  method: string;
  nextSyncAt?: string | null;
  notificationDisposition?: "accepted" | "duplicate" | "rejected" | undefined;
  path: string;
  provider?: Extract<CalendarProvider, "google" | "icloud"> | "dropbox" | "imap" | "plaid" | "x";
  renewalLagMs?: number | undefined;
  requestId: string;
  status: number;
  subscriptionKind?: ConnectorSubscriptionKind | undefined;
  triggerReason?: ConnectorSyncTriggerReason | undefined;
};

export type AppVariables = {
  principal: Principal;
  requestId: string;
};

export type AppEnv = {
  Variables: AppVariables;
};
