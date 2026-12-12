import type {
  AccessScope,
  AgentAccount,
  AutomationHostPromptIssue,
  AutomationHostSchedule,
  AutomationHostScheduleBindInput,
  AutomationHostScheduleCancelInput,
  AutomationHostScheduleCreateInput,
  AutomationHostScheduleHealth,
  AutomationHostScheduleObservationInput,
  AutomationHostScheduleRevokeInput,
  AutomationHostScheduleUpdateInput,
  FinanceAnswerBindingInput,
  FinanceConversationReadiness,
  FinanceHostInstructionDelivery,
  FinanceHostInstructionReceipt,
  FinanceHostInstructionSummary,
} from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
export type HostScheduleStatus = {
  agentAccount?: AgentAccount | null;
  schedule: AutomationHostSchedule;
  health: AutomationHostScheduleHealth;
  connectionAvailable?: boolean;
  prompt?: {
    externalAdoption: "unknown";
    latestIssued: AutomationHostPromptIssue | null;
    currentTemplateVersion: number;
    upgradeAvailable: boolean;
  };
  instructions?: FinanceHostInstructionSummary;
  chatCapability?: {
    state: FinanceConversationReadiness["messageCapability"];
    reason: FinanceConversationReadiness["reason"];
    canSend: boolean;
  };
};
export type FinanceContinuation = {
  id: string;
  state: "pending" | "accepted" | "completed" | "unavailable";
  maintenanceRunId: string | null;
  answer?: { text: string; sourceKind: "app" | "agent" | "sms" } | null;
};
export function createAutomationHostApi(request: Request) {
  const path = (id: string) => `/v1/automation-hosts/${encodeURIComponent(id)}`;
  return {
    loadFinanceHostInstructions: (id: string, input: { operationId: string }) =>
      request<FinanceHostInstructionDelivery>(`${path(id)}/instructions`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    acknowledgeFinanceHostInstructions: (
      id: string,
      input: { receiptId: string; instructionVersion: number },
    ) =>
      request<FinanceHostInstructionReceipt>(`${path(id)}/instructions/acknowledgments`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    getFinanceHostInstructionHistory: (
      id: string,
      input: { before?: string; limit?: number } = {},
    ) => {
      const query = new URLSearchParams();
      if (input.before) query.set("before", input.before);
      if (input.limit !== undefined) query.set("limit", String(input.limit));
      return request<{ receipts: FinanceHostInstructionReceipt[]; nextCursor: string | null }>(
        `${path(id)}/instructions/history${query.size ? `?${query}` : ""}`,
      );
    },
    getAutomationHostPromptHistory: (
      id: string,
      input: { beforeVersion?: number; limit?: number } = {},
    ) => {
      const query = new URLSearchParams();
      if (input.beforeVersion !== undefined)
        query.set("beforeVersion", String(input.beforeVersion));
      if (input.limit !== undefined) query.set("limit", String(input.limit));
      return request<{
        issues: AutomationHostPromptIssue[];
        nextCursor: number | null;
        currentTemplateVersion: number;
      }>(`${path(id)}/prompts${query.size ? `?${query}` : ""}`);
    },
    getAutomationHostPrompt: (id: string, templateVersion: number) =>
      request<AutomationHostPromptIssue>(`${path(id)}/prompts/${templateVersion}`),
    issueAutomationHostPrompt: (
      id: string,
      templateVersion: number,
      input: { expectedScheduleVersion: number },
    ) =>
      request<AutomationHostPromptIssue>(`${path(id)}/prompts/${templateVersion}`, {
        method: "PUT",
        body: JSON.stringify(input),
      }),
    listAutomationHostConnections: () =>
      request<
        { id: string; label: string; scopes: AccessScope[]; agentAccount?: AgentAccount | null }[]
      >("/v1/automation-hosts/connections"),
    listAutomationHostSchedules: () => request<HostScheduleStatus[]>("/v1/automation-hosts"),
    createAutomationHostSchedule: (
      input: AutomationHostScheduleCreateInput & { registrationId: string },
    ) =>
      request<HostScheduleStatus>("/v1/automation-hosts", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    bindAutomationHostSchedule: (id: string, input: AutomationHostScheduleBindInput) =>
      request<HostScheduleStatus>(`${path(id)}/bind`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    observeAutomationHostSchedule: (id: string, input: AutomationHostScheduleObservationInput) =>
      request<HostScheduleStatus>(`${path(id)}/observe`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    updateAutomationHostSchedule: (id: string, input: AutomationHostScheduleUpdateInput) =>
      request<HostScheduleStatus>(path(id), { method: "PATCH", body: JSON.stringify(input) }),
    cancelAutomationHostSchedule: (id: string, input: AutomationHostScheduleCancelInput) =>
      request<HostScheduleStatus>(`${path(id)}/cancel`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    revokeAutomationHostSchedule: (id: string, input: AutomationHostScheduleRevokeInput) =>
      request<HostScheduleStatus>(`${path(id)}/revoke`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    saveAutomationHostFireToken: (id: string, input: { token: string; expectedVersion: number }) =>
      request<HostScheduleStatus>(`${path(id)}/fire-token`, {
        method: "PUT",
        body: JSON.stringify(input),
      }),
    getFinanceAnswerContinuationPage: (cursor?: string) =>
      request<{
        continuations: Array<
          FinanceContinuation & {
            reviewCaseId: string;
            updatedAt: string;
            automationScheduleId: string | null;
            fireState: "pending" | "submitting" | "accepted" | "uncertain" | "unavailable";
          }
        >;
        nextCursor: string | null;
      }>(`/v1/automation-hosts/answers${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`),
    listFinanceAnswerContinuations: async () => {
      type Answer = FinanceContinuation & {
        reviewCaseId: string;
        updatedAt: string;
        automationScheduleId: string | null;
        fireState: "pending" | "submitting" | "accepted" | "uncertain" | "unavailable";
      };
      const answers: Answer[] = [];
      const cursors = new Set<string>();
      let cursor: string | null = null;
      do {
        const page: { continuations: Answer[]; nextCursor: string | null } = await request(
          `/v1/automation-hosts/answers${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
        );
        answers.push(...page.continuations);
        cursor = page.nextCursor;
        if (cursor) {
          if (cursors.has(cursor)) throw new Error("The Finance answer cursor did not advance.");
          cursors.add(cursor);
        }
      } while (cursor);
      return answers;
    },
    bindFinanceAnswerContinuation: (id: string, input: FinanceAnswerBindingInput) =>
      request<{ id: string }>(`/v1/automation-hosts/answers/${encodeURIComponent(id)}/bind`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    listFinanceHostRuns: () =>
      request<
        {
          id: string;
          status: string;
          automationScheduleId: string;
          authorizationConnectionId: string;
          updatedAt: string;
        }[]
      >("/v1/automation-hosts/runs"),
    recoverFinanceHostRun: (
      id: string,
      input: {
        scheduleId: string;
        expectedScheduleId: string;
        expectedConnectionId: string;
        expectedUpdatedAt: string;
        hostChecked: true;
      },
    ) =>
      request<{ id: string }>(`/v1/automation-hosts/runs/${encodeURIComponent(id)}/recover`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    reconcileFinanceHostDelivery: (
      id: string,
      input: { expectedUpdatedAt: string; hostChecked: true },
    ) =>
      request<{ id: string }>(`/v1/automation-hosts/answers/${encodeURIComponent(id)}/reconcile`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    getFinanceContinuations: (id: string, cursor?: string) =>
      request<
        HostScheduleStatus & {
          continuations: FinanceContinuation[];
          hasMore: boolean;
          nextCursor: string | null;
        }
      >(`${path(id)}/continuations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`),
  };
}

// Each mounted session retains undecided registrations across failed replies and
// navigation. Two successful, intentionally identical registrations get different IDs.
const registrationAttempts = new WeakMap<object, Map<string, string>>();
export function financeRegistrationIntent(
  client: object,
  session: string,
  input: AutomationHostScheduleCreateInput,
  uuid: () => string,
) {
  const attempts = registrationAttempts.get(client) ?? new Map<string, string>();
  registrationAttempts.set(client, attempts);
  const key = JSON.stringify([session, input]);
  const registrationId = attempts.get(key) ?? uuid();
  attempts.set(key, registrationId);
  return {
    input: { ...input, registrationId },
    settle() {
      if (attempts.get(key) === registrationId) attempts.delete(key);
    },
  };
}
