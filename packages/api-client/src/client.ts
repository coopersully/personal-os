import type {
  ActivityVolume,
  ConfirmEmailCodeInput,
  ConfirmEmailVerificationInput,
  ConnectICloudInput,
  ConnectImapInput,
  ConnectionProblem,
  ConnectorAuthorizationOutcome,
  CreateAccessTokenInput,
  CreateInvitationInput,
  CredentialPermissions,
  DailyBrief,
  DecisionDeferrals,
  DeleteAccountInput,
  DesktopActivityPage,
  FinishConnectionInput,
  Invitation,
  LoginInput,
  MorningTime,
  OAuthApproval,
  OAuthApprovalInput,
  OAuthAuthorizeRequest,
  PinterestPin,
  PinterestWallpaperSettings,
  ProgressMeasureKey,
  ProgressOverview,
  ProgressRecords,
  ProgressWorkspace,
  RegisterInput,
  RequestPasswordResetInput,
  ResetPasswordInput,
  RestProgressInput,
  ScheduleProposal,
  ScheduleProposalInput,
  SearchableWorkspace,
  SpecialistRequest,
  SpecialistWorkspace,
  StartGoogleAuthorizationInput,
  TodayDashboard,
  TodayPreference,
  TodayPublication,
  UpdateAccountSetupInput,
  UpdatePinterestWallpaperSettingsInput,
  UpdateUserInput,
  UpdateWorkspaceSettings,
  User,
  ValidateInvitationInput,
  WeatherCoordinates,
  WeatherLocationOption,
  WeatherSnapshot,
  WeeklyPreference,
  WeeklyReview,
  Workspace,
  WorkspaceDecisionRef,
  WorkspaceProgress,
  WorkspaceSearchPage,
  WorkspaceSettings,
} from "@personal-os/domain";
import {
  type ConnectedAccountHealth,
  type ConnectorCapabilities,
  type ConnectorSyncResult,
  type ConnectorSyncStatus,
  connectedAccountHealthSchema,
  connectionProblemsSchema,
  connectorAuthorizationOutcomeSchema,
  connectorSyncResultSchema,
  progressOverviewSchema,
  progressRecordsSchema,
  workspaceProgressSchema,
} from "@personal-os/domain";
import { createActiveReminderApiClient } from "./features/active-reminders.js";
import { createAgentAccountApi } from "./features/agent-accounts.js";
import { createAgentSetupApi } from "./features/agent-setup.js";
import { createAppearancesApiClient } from "./features/appearances.js";
import { createAssistantApiClient } from "./features/assistant.js";
import { createAutomationHostApi } from "./features/automation-hosts.js";
import { createCalendarApiClient } from "./features/calendar.js";
import { createCalendarAgentApiClient } from "./features/calendar-agent.js";
import { createCloudStorageApiClient } from "./features/cloud-storage.js";
import { createComputersApiClient } from "./features/computers.js";
import { createCoordinatorApiClient } from "./features/coordinator.js";
import { createCustomAutomationsApi } from "./features/custom-automations.js";
import { createDesktopReleaseApiClient } from "./features/desktop-release.js";
import { createFinanceActivityApi } from "./features/finance-activity.js";
import { createFinanceAttentionApi } from "./features/finance-attention.js";
import { createFinanceBalanceHistoryApi } from "./features/finance-balance-history.js";
import { createFinanceConversationApi } from "./features/finance-conversation.js";
import { createFinanceConversationEvidenceApi } from "./features/finance-conversation-evidence.js";
import { createFinanceConversationUnreadApi } from "./features/finance-conversation-unread.js";
import { createFinanceMaintenanceExecutionApi } from "./features/finance-maintenance-execution.js";
import { createFinanceMonthsApi } from "./features/finance-months.js";
import { createFinancePaydayApi } from "./features/finance-payday.js";
import { createFinanceReviewBacklogApi } from "./features/finance-review-backlog.js";
import { createFinanceApi } from "./features/finances.js";
import { createGoalsApiClient } from "./features/goals.js";
import { createHabitsApiClient } from "./features/habits.js";
import { createKnowledgeApiClient } from "./features/knowledge.js";
import { createMailApiClient } from "./features/mail.js";
import { createManagedMailApiClient } from "./features/mail-managed.js";
import { createMailStewardshipApiClient } from "./features/mail-stewardship.js";
import { createNativePushApi } from "./features/native-push.js";
import { createNotesApiClient } from "./features/notes.js";
import { createObservationsApiClient } from "./features/observations.js";
import { createReminderApiClient } from "./features/reminders.js";
import { createRitualsApiClient } from "./features/rituals.js";
import { createSharingApiClient } from "./features/sharing.js";
import { createTaskTemplatesApiClient } from "./features/task-templates.js";
import { createTaskWorkspaceApiClient } from "./features/task-workspace.js";
import { createTaskApiClient } from "./features/tasks.js";
import { createTasksAgentApiClient } from "./features/tasks-agent.js";
import { createTextingApiClient } from "./features/texting.js";
import { createTodayGlanceApi } from "./features/today-glance.js";
import { createWeekPlanApi } from "./features/week-plan.js";
import { toQuery } from "./request.js";

export class ApiClientError extends Error {
  public readonly code: string;
  public readonly details: unknown;
  public readonly requestId: string | null;
  public readonly status: number;

  public constructor(options: {
    code: string;
    details?: unknown;
    message: string;
    requestId?: string;
    status: number;
  }) {
    super(options.message);
    this.name = "ApiClientError";
    this.code = options.code;
    this.details = options.details;
    this.requestId = options.requestId ?? null;
    this.status = options.status;
  }
}

/** Whether the server refused a change because the record moved on since it was read. */
export const isConflict = (error: unknown): error is ApiClientError =>
  error instanceof ApiClientError && error.status === 409;

type ClientOptions = {
  baseUrl: string;
  fetch?: typeof globalThis.fetch;
  headers?: Record<string, string>;
  onSessionToken?: (token: string | null) => void;
  sessionToken?: string;
  token?: string;
};

export type AuditEvent = {
  action: string;
  actorId: string | null;
  actorType: string;
  after: Record<string, unknown> | null;
  before: Record<string, unknown> | null;
  createdAt: string;
  entityId: string;
  entityType: string;
  id: string;
  requestId: string;
};

export type CalendarAccount = {
  capabilities?: ConnectorCapabilities;
  avatarUrl?: string | null;
  calendarEnabled: boolean;
  email: string | null;
  health: ConnectedAccountHealth;
  id: string;
  label: string;
  lastSyncAttemptAt: string | null;
  lastSyncedAt: string | null;
  mailEnabled: boolean;
  provider: string;
  nextSyncAt: string | null;
  syncError: string | null;
  syncStatus: ConnectorSyncStatus;
};

export type XBookmarkAccount = {
  displayName: string | null;
  id: string;
  lastSyncedAt: string | null;
  selectedFolderId: string | null;
  selectedFolderName: string | null;
  syncError: string | null;
  syncStatus: "idle" | "syncing" | "error";
  username: string;
};

export type XBookmarkFolder = { id: string; name: string; remoteFolderId: string };

export type XBookmark = {
  authorName: string | null;
  authorUsername: string | null;
  id: string;
  postUrl: string;
  postedAt: string | null;
  remotePostId: string;
  source: {
    accountId: string;
    provider: "x";
    remoteId: string;
    revision: null;
    sourceType: "bookmark";
  };
  syncedAt: string;
  text: string;
};

export type AccessToken = CredentialPermissions & {
  createdAt: string;
  expiresAt: string | null;
  id: string;
  lastUsedAt: string | null;
  name: string;
  revokedAt: string | null;
};

export type OAuthClient = CredentialPermissions & {
  id: string;
  lastUsedAt: string | null;
  name: string;
  redirectUris: string[];
};

export type Session = {
  createdAt: string;
  expiresAt: string;
  id: string;
  isCurrent?: boolean;
  ipAddress: string | null;
  lastSeenAt: string;
  userAgent: string | null;
};

export function createApiClient(options: ClientOptions) {
  const requestFetch = options.fetch ?? globalThis.fetch;
  const baseUrl = options.baseUrl.replace(/\/$/, "");
  let sessionToken = options.sessionToken;

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    for (const [name, value] of Object.entries(options.headers ?? {})) headers.set(name, value);
    if (options.token) headers.set("authorization", `Bearer ${options.token}`);
    else if (sessionToken) headers.set("authorization", `Session ${sessionToken}`);
    if (init.body) headers.set("content-type", "application/json");
    const response = await requestFetch(`${baseUrl}${path}`, {
      ...init,
      credentials: "include",
      headers,
    });
    if (!response.ok) {
      const value = (await response.json().catch(() => null)) as {
        error?: { code?: string; details?: unknown; message?: string; requestId?: string };
      } | null;
      throw new ApiClientError({
        code: value?.error?.code ?? "http_error",
        ...(value?.error?.details === undefined ? {} : { details: value.error.details }),
        message: value?.error?.message ?? `Request failed with status ${response.status}.`,
        ...(value?.error?.requestId === undefined ? {} : { requestId: value.error.requestId }),
        status: response.status,
      });
    }
    if (response.status === 204) return undefined as T;
    const body = await response.text();
    return body.length === 0 ? (undefined as T) : (JSON.parse(body) as T);
  }

  function invitationDetails(input: ValidateInvitationInput) {
    return request<{ valid: boolean; waitlist?: { email: string; displayName: string } }>(
      "/v1/auth/invitations/validate",
      { body: JSON.stringify(input), method: "POST" },
    );
  }

  return {
    ...createAssistantApiClient(request, toQuery),
    async getDesktopActivity(cursor?: string): Promise<DesktopActivityPage> {
      return request(
        `/v1/desktop/activity${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
    },
    ...createFinanceApi(request),
    ...createFinanceReviewBacklogApi(request),
    ...createFinanceAttentionApi(request),
    ...createFinancePaydayApi(request),
    ...createFinanceBalanceHistoryApi(request),
    ...createFinanceMonthsApi(request),
    ...createFinanceConversationApi(request),
    ...createFinanceConversationUnreadApi(request),
    ...createNativePushApi(request),
    ...createFinanceMaintenanceExecutionApi(request),
    ...createFinanceConversationEvidenceApi(request),
    ...createFinanceActivityApi(request),
    ...createAutomationHostApi(request),
    ...createAgentAccountApi(request),
    ...createAgentSetupApi(request),
    ...createCustomAutomationsApi(request),
    ...createTodayGlanceApi(request),
    ...createCalendarApiClient(request),
    ...createCalendarAgentApiClient(request),
    ...createTasksAgentApiClient(request),
    ...createWeekPlanApi(request),
    ...createGoalsApiClient(request),
    ...createNotesApiClient(request),
    ...createKnowledgeApiClient(request),
    ...createRitualsApiClient(request),
    ...createAppearancesApiClient(request),
    ...createCloudStorageApiClient(request),
    ...createComputersApiClient(request),
    ...createHabitsApiClient(request),
    ...createTaskTemplatesApiClient(request),
    ...createObservationsApiClient(request),
    ...createDesktopReleaseApiClient(request),
    ...createMailApiClient(request, toQuery),
    ...createMailStewardshipApiClient(request),
    ...createActiveReminderApiClient(request, toQuery),
    ...createManagedMailApiClient(request),
    ...createCoordinatorApiClient(request),
    ...createReminderApiClient(request, toQuery),
    ...createSharingApiClient(request),
    ...createTaskApiClient(request, toQuery),
    ...createTaskWorkspaceApiClient(request, toQuery),
    ...createTextingApiClient(request, toQuery),
    async connectICloud(
      input: ConnectICloudInput,
    ): Promise<{ accountId: string; email: string | null }> {
      const response = await request<{
        account: { accountId: string; email: string | null };
      }>("/v1/connectors/icloud", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.account;
    },

    async connectImap(
      input: ConnectImapInput,
    ): Promise<{ accountId: string; email: string | null }> {
      const response = await request<{
        account: { accountId: string; email: string | null };
      }>("/v1/connectors/imap", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.account;
    },

    async testImapConnection(input: ConnectImapInput): Promise<void> {
      await request<{ ok: true }>("/v1/connectors/imap/test", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },

    async confirmEmailVerification(input: ConfirmEmailVerificationInput): Promise<User> {
      const response = await request<{ user: User }>("/v1/auth/email-verification/confirm", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.user;
    },

    async confirmEmailCode(input: ConfirmEmailCodeInput): Promise<User> {
      const response = await request<{ user: User }>("/v1/auth/email-verification/code", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.user;
    },

    async createAccessToken(
      input: CreateAccessTokenInput,
    ): Promise<AccessToken & { token: string }> {
      const response = await request<{ token: AccessToken & { token: string } }>(
        "/v1/access-tokens",
        {
          body: JSON.stringify(input),
          method: "POST",
        },
      );
      return response.token;
    },

    async createInvitation(input: CreateInvitationInput): Promise<Invitation & { code: string }> {
      const response = await request<{ invitation: Invitation & { code: string } }>(
        "/v1/invitations",
        {
          body: JSON.stringify(input),
          method: "POST",
        },
      );
      return response.invitation;
    },

    async deleteAccessToken(id: string): Promise<void> {
      await request<void>(`/v1/access-tokens/${id}`, { method: "DELETE" });
    },

    /** What an app that opened nohmi to sign in asks for. */
    async getOAuthApproval(input: OAuthAuthorizeRequest): Promise<OAuthApproval> {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(input))
        if (value !== undefined) query.set(key, value);
      const response = await request<{ approval: OAuthApproval }>(`/v1/oauth/approval?${query}`);
      return response.approval;
    },

    /** Approves the app with this access and returns the address that finishes its sign-in. */
    async approveOAuth(input: OAuthApprovalInput): Promise<string> {
      const response = await request<{ redirectTo: string }>("/v1/oauth/approval", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.redirectTo;
    },

    async revokeOAuthClient(id: string): Promise<void> {
      await request<void>(`/v1/oauth/clients/${id}`, { method: "DELETE" });
    },

    async deleteConnector(id: string): Promise<void> {
      await request<void>(`/v1/connectors/${id}`, { method: "DELETE" });
    },

    async deleteXBookmarkAccount(): Promise<void> {
      await request<void>("/v1/x-bookmarks/account", { method: "DELETE" });
    },

    async getGoogleAuthorizationUrl(
      input: Partial<StartGoogleAuthorizationInput> = {},
    ): Promise<string> {
      const query = new URLSearchParams();
      if (input.accountId) query.set("accountId", input.accountId);
      if (input.returnTo) query.set("returnTo", input.returnTo);
      if (input.services) query.set("services", input.services.join(","));
      const response = await request<{ url: string }>(
        `/v1/connectors/google/start${query.size ? `?${query}` : ""}`,
        {
          method: "POST",
        },
      );
      return response.url;
    },

    /** Finishes a sign-in this person started. Returns the address that shows how it went. */
    async finishConnection(input: FinishConnectionInput): Promise<string> {
      const response = await request<{ returnTo: string }>(
        "/v1/connectors/authorization-attempts/finish",
        { body: JSON.stringify(input), method: "POST" },
      );
      return response.returnTo;
    },

    async getConnectorAuthorizationAttempt(id: string): Promise<ConnectorAuthorizationOutcome> {
      const response = await request<{ attempt: unknown }>(
        `/v1/connectors/authorization-attempts/${encodeURIComponent(id)}`,
      );
      return connectorAuthorizationOutcomeSchema.parse(response.attempt);
    },

    async getXBookmarkAuthorizationUrl(): Promise<string> {
      const response = await request<{ url: string }>("/v1/x-bookmarks/connect/start", {
        method: "POST",
      });
      return response.url;
    },

    async getMe(): Promise<User> {
      const response = await request<{ user: User }>("/v1/me");
      return response.user;
    },

    async getDailyBrief(): Promise<DailyBrief> {
      const response = await request<{ brief: DailyBrief }>("/v1/daily-brief");
      return response.brief;
    },

    async getWeather(coordinates?: WeatherCoordinates): Promise<WeatherSnapshot> {
      const query = coordinates ? `?${toQuery(coordinates)}` : "";
      const response = await request<{ weather: WeatherSnapshot }>(`/v1/weather${query}`);
      return response.weather;
    },

    async searchWeatherLocations(query: string): Promise<WeatherLocationOption[]> {
      const response = await request<{ locations: WeatherLocationOption[] }>(
        `/v1/weather/locations?query=${encodeURIComponent(query)}`,
      );
      return response.locations;
    },

    async listAccessTokens(): Promise<AccessToken[]> {
      const response = await request<{ tokens: AccessToken[] }>("/v1/access-tokens");
      return response.tokens;
    },

    async listOAuthClients(): Promise<OAuthClient[]> {
      const response = await request<{ clients: OAuthClient[] }>("/v1/oauth/clients");
      return response.clients;
    },

    /** Activity counts by action over recent days, to catch routine noise early. */
    async getActivityVolume(days = 7): Promise<ActivityVolume> {
      const response = await request<{ volume: ActivityVolume }>(`/v1/audit/volume?days=${days}`);
      return response.volume;
    },

    async listActivity(limit = 50): Promise<AuditEvent[]> {
      const response = await request<{ events: AuditEvent[] }>(`/v1/audit?limit=${limit}`);
      return response.events;
    },

    /** One page of activity, newest first; pass nextCursor back for older events. */
    listActivityPage(
      query: {
        cursor?: string | undefined;
        limit?: number;
        changes?: boolean;
        actor?: "agent" | "user" | undefined;
      } = {},
    ): Promise<{ events: AuditEvent[]; nextCursor: string | null }> {
      const params = new URLSearchParams({ limit: String(query.limit ?? 50) });
      if (query.cursor) params.set("cursor", query.cursor);
      // Only what changed; routine syncs and check-ins stay out.
      if (query.changes) params.set("changes", "true");
      if (query.actor) params.set("actor", query.actor);
      return request(`/v1/audit?${params.toString()}`);
    },

    async listInvitations(): Promise<Invitation[]> {
      const response = await request<{ invitations: Invitation[] }>("/v1/invitations");
      return response.invitations;
    },

    /** Connections that stopped bringing anything in. Each stays here until it works again. */
    async listConnectionProblems(): Promise<ConnectionProblem[]> {
      return connectionProblemsSchema.parse(await request("/v1/connection-problems")).problems;
    },

    async listConnectors(): Promise<CalendarAccount[]> {
      const response = await request<{ accounts: CalendarAccount[] }>("/v1/connectors");
      return response.accounts.map((account) => ({
        ...account,
        health: connectedAccountHealthSchema.parse(account.health),
      }));
    },

    async listXBookmarkFolders(): Promise<XBookmarkFolder[]> {
      const response = await request<{ folders: XBookmarkFolder[] }>("/v1/x-bookmarks/folders");
      return response.folders;
    },

    async listXBookmarks(limit = 50): Promise<XBookmark[]> {
      const response = await request<{ bookmarks: XBookmark[] }>(`/v1/x-bookmarks?limit=${limit}`);
      return response.bookmarks;
    },

    async getXBookmarkAccount(): Promise<XBookmarkAccount | null> {
      const response = await request<{ account: XBookmarkAccount | null }>(
        "/v1/x-bookmarks/account",
      );
      return response.account;
    },

    async getPinterestWallpaperSettings(): Promise<PinterestWallpaperSettings> {
      const response = await request<{ settings: PinterestWallpaperSettings }>("/v1/pinterest");
      return response.settings;
    },

    async listPinterestPins(limit = 12, planningDate?: string): Promise<PinterestPin[]> {
      const dateQuery =
        planningDate === undefined ? "" : `&planningDate=${encodeURIComponent(planningDate)}`;
      const response = await request<{ pins: PinterestPin[] }>(
        `/v1/pinterest/pins?limit=${limit}${dateQuery}`,
      );
      return response.pins;
    },

    async updatePinterestWallpaperSettings(
      input: UpdatePinterestWallpaperSettingsInput,
    ): Promise<PinterestWallpaperSettings> {
      const response = await request<{ settings: PinterestWallpaperSettings }>("/v1/pinterest", {
        body: JSON.stringify(input),
        method: "PATCH",
      });
      return response.settings;
    },

    async recordPinterestWallpaperApplied(): Promise<void> {
      await request<void>("/v1/pinterest/applied", { method: "POST" });
    },

    async searchWorkspace(
      workspace: SearchableWorkspace,
      query: {
        q: string;
        offset?: number | undefined;
        limit?: number | undefined;
        includeArchived?: boolean | undefined;
        kind?: "all" | "content" | "reviews" | undefined;
      },
      signal?: AbortSignal,
    ): Promise<WorkspaceSearchPage> {
      if (workspace === "mail") {
        return request("/v1/workspaces/mail/search", {
          method: "POST",
          body: JSON.stringify({ ...query, includeArchived: query.includeArchived?.toString() }),
          ...(signal ? { signal } : {}),
        });
      }
      return request(`/v1/workspaces/${workspace}/search?${toQuery(query)}`, {
        ...(signal ? { signal } : {}),
      });
    },
    async listSpecialistRequests(
      workspace: SpecialistWorkspace,
    ): Promise<{ requests: SpecialistRequest[] }> {
      return request("/v1/today/specialists/" + workspace + "/requests");
    },
    async askSpecialist(
      workspace: SpecialistWorkspace,
      id: string,
      prompt: string,
    ): Promise<SpecialistRequest> {
      return request("/v1/today/specialists/" + workspace + "/requests", {
        method: "POST",
        body: JSON.stringify({ id, prompt }),
      });
    },
    async claimSpecialistRequest(
      workspace: SpecialistWorkspace,
      id: string,
    ): Promise<{ lease: string }> {
      return request(
        "/v1/today/specialists/" + workspace + "/requests/" + encodeURIComponent(id) + "/claim",
        { method: "POST" },
      );
    },
    async answerSpecialistRequest(
      workspace: SpecialistWorkspace,
      id: string,
      lease: string,
      answer: string,
    ): Promise<SpecialistRequest> {
      return request(
        "/v1/today/specialists/" + workspace + "/requests/" + encodeURIComponent(id) + "/result",
        { method: "PUT", body: JSON.stringify({ lease, answer }) },
      );
    },
    async acceptWeeklyFollowUp(
      periodStart: string,
      kind: "tasks" | "reminders",
    ): Promise<{ task: { id: string; title: string } }> {
      return request("/v1/today/weekly-review/carry-forward", {
        method: "POST",
        body: JSON.stringify({ periodStart, kind }),
      });
    },
    async getProgress(): Promise<ProgressOverview> {
      return progressOverviewSchema.parse(await request("/v1/progress"));
    },
    async getWorkspaceProgress(workspace: ProgressWorkspace): Promise<WorkspaceProgress> {
      return workspaceProgressSchema.parse(await request(`/v1/progress/${workspace}`));
    },
    async listProgressRecords(
      workspace: ProgressWorkspace,
      measure: ProgressMeasureKey,
      period: string,
    ): Promise<ProgressRecords> {
      const query = new URLSearchParams({ measure, period });
      return progressRecordsSchema.parse(
        await request(`/v1/progress/${workspace}/records?${query.toString()}`),
      );
    },
    async restProgress(input: RestProgressInput): Promise<void> {
      await request("/v1/progress/rest", { method: "PUT", body: JSON.stringify(input) });
    },
    async getWeeklyReview(periodStart?: string): Promise<WeeklyReview> {
      return request(
        "/v1/today/weekly-review" +
          (periodStart ? "?periodStart=" + encodeURIComponent(periodStart) : ""),
      );
    },
    async saveWeeklyReview(sources?: "tasks"): Promise<WeeklyReview> {
      return request("/v1/today/weekly-review" + (sources === "tasks" ? "/tasks" : ""), {
        method: "POST",
      });
    },
    listScheduleProposals(workspace: "tasks" | "calendar"): Promise<ScheduleProposal[]> {
      return request(`/v1/decisions/schedule/${workspace}`);
    },
    getScheduleProposal(workspace: "tasks" | "calendar", id: string): Promise<ScheduleProposal> {
      return request(`/v1/decisions/schedule/${workspace}/${encodeURIComponent(id)}`);
    },
    createScheduleProposal(input: ScheduleProposalInput): Promise<ScheduleProposal> {
      return request(`/v1/decisions/schedule/${input.workspace}`, {
        method: "POST",
        body: JSON.stringify(input),
      });
    },
    answerScheduleProposal(
      workspace: "tasks" | "calendar",
      id: string,
      choice: "accept" | "decline",
      expectedRevision?: string,
    ): Promise<ScheduleProposal> {
      return request(`/v1/decisions/schedule/${workspace}/${encodeURIComponent(id)}/answer`, {
        method: "POST",
        body: JSON.stringify({ choice, expectedRevision }),
      });
    },
    undoScheduleProposal(
      workspace: "tasks" | "calendar",
      id: string,
      expectedRevision?: string,
    ): Promise<ScheduleProposal> {
      return request(`/v1/decisions/schedule/${workspace}/${encodeURIComponent(id)}/undo`, {
        method: "POST",
        ...(expectedRevision === undefined ? {} : { body: JSON.stringify({ expectedRevision }) }),
      });
    },
    listDecisionDeferrals(): Promise<DecisionDeferrals> {
      return request("/v1/decisions/deferred");
    },
    deferWorkspaceDecision(
      input: WorkspaceDecisionRef & { date: string },
    ): Promise<{ date: string }> {
      return request("/v1/decisions/deferred", { method: "PUT", body: JSON.stringify(input) });
    },
    async getTodayDashboard(): Promise<TodayDashboard> {
      return request("/v1/today/dashboard");
    },
    async publishTodayDashboard(input: TodayPublication): Promise<TodayDashboard> {
      return request("/v1/today/dashboard", { method: "PUT", body: JSON.stringify(input) });
    },
    async updateMorningTime(input: MorningTime): Promise<TodayDashboard> {
      return request("/v1/today/morning-time", { method: "PATCH", body: JSON.stringify(input) });
    },
    async updateTodayPreference(
      input: TodayPreference | WeeklyPreference,
    ): Promise<TodayDashboard> {
      return request("/v1/today/preferences", { method: "PATCH", body: JSON.stringify(input) });
    },
    async getWorkspaceSettings<W extends Workspace>(workspace: W): Promise<WorkspaceSettings<W>> {
      return request(`/v1/workspaces/${workspace}/settings`);
    },
    async updateWorkspaceSettings<W extends Workspace>(
      workspace: W,
      input: UpdateWorkspaceSettings<NoInfer<W>>,
    ): Promise<WorkspaceSettings<W>> {
      return request(`/v1/workspaces/${workspace}/settings`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },

    async listSessions(): Promise<Session[]> {
      const response = await request<{ sessions: Session[] }>("/v1/sessions");
      return response.sessions;
    },

    async login(input: LoginInput): Promise<User> {
      const response = await request<{ sessionToken: string; user: User }>("/v1/auth/login", {
        body: JSON.stringify(input),
        method: "POST",
      });
      sessionToken = response.sessionToken;
      options.onSessionToken?.(sessionToken);
      return response.user;
    },

    async logout(): Promise<void> {
      await request<void>("/v1/auth/logout", { method: "POST" });
      sessionToken = undefined;
      options.onSessionToken?.(null);
    },

    async register(input: RegisterInput): Promise<User> {
      const response = await request<{ sessionToken: string; user: User }>("/v1/auth/register", {
        body: JSON.stringify(input),
        method: "POST",
      });
      sessionToken = response.sessionToken;
      options.onSessionToken?.(sessionToken);
      return response.user;
    },

    async validateInvitation(input: ValidateInvitationInput): Promise<boolean> {
      return (await invitationDetails(input)).valid;
    },

    invitationDetails,

    startInvitationPhoneVerification(input: { inviteCode: string; phone: string }) {
      return request<{ challenge: string }>("/v1/auth/invitations/phone", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },

    async requestPasswordReset(input: RequestPasswordResetInput): Promise<void> {
      await request<void>("/v1/auth/recovery", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },

    async resetPassword(input: ResetPasswordInput): Promise<void> {
      await request<void>("/v1/auth/password-reset", {
        body: JSON.stringify(input),
        method: "POST",
      });
    },

    async deleteAccount(input: DeleteAccountInput): Promise<void> {
      await request<void>("/v1/me/delete", { body: JSON.stringify(input), method: "POST" });
    },

    async resendEmailVerification(): Promise<void> {
      await request<void>("/v1/auth/email-verification", { method: "POST" });
    },

    async revokeSession(id: string): Promise<void> {
      await request<void>(`/v1/sessions/${id}`, { method: "DELETE" });
    },

    async syncConnector(id: string): Promise<ConnectorSyncResult> {
      const response = await request<{ result: unknown }>(`/v1/connectors/${id}/sync`, {
        method: "POST",
      });
      return connectorSyncResultSchema.parse(response.result);
    },

    async selectXBookmarkFolder(folderId: string): Promise<number> {
      const response = await request<{ result: { changed: number } }>("/v1/x-bookmarks/folder", {
        body: JSON.stringify({ folderId }),
        method: "PUT",
      });
      return response.result.changed;
    },

    async syncXBookmarks(): Promise<number> {
      const response = await request<{ result: { changed: number } }>("/v1/x-bookmarks/sync", {
        method: "POST",
      });
      return response.result.changed;
    },

    async updateUser(input: UpdateUserInput): Promise<User> {
      const response = await request<{ user: User }>("/v1/me", {
        body: JSON.stringify(input),
        method: "PATCH",
      });
      return response.user;
    },

    async updateAccountSetup(input: UpdateAccountSetupInput): Promise<User> {
      const response = await request<{ user: User }>("/v1/setup", {
        body: JSON.stringify(input),
        method: "PATCH",
      });
      return response.user;
    },
  };
}

export type PersonalOsApiClient = ReturnType<typeof createApiClient>;

export {
  financeMonthSpendingBasis,
  financeMonthSpendingQuery,
  financeMonthSpendingRange,
} from "./features/finance-month-spending.js";
export {
  applyReviewedFinanceBatch,
  financeReviewBatchApprovalBlocker,
} from "./features/finance-review-backlog.js";
export type { MailAttachmentContent } from "./features/mail.js";
export type { TrackerSession } from "./features/observations.js";
export * from "./features/question-fields.js";
export * from "./features/review-manifest.js";
export { financeRegistrationIntent } from "./finance-registration-intent.js";
