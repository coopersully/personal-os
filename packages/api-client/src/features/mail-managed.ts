import type {
  AutomationHostSchedule,
  CreateManagedMailListInput,
  LoadManagedMailHostInput,
  MailInboxStatus,
  ManagedMailCalibrationCandidate,
  ManagedMailDecision,
  ManagedMailList,
  ManagedMailProfile,
  ManagedMailState,
  ProcessWorkspaceChatInput,
  PublishMailStatus,
  RegisterManagedMailHostInput,
  SendManagedMailDecisionInput,
  UpdateManagedMailDecisionInput,
  UpdateManagedMailListInput,
  UpdateManagedMailProfileInput,
  UpsertManagedMailDecisionInput,
  WorkspaceChatTurnInput,
} from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
const base = "/v1/mail/managed";
const body = (method: string, value: unknown): RequestInit => ({
  method,
  body: JSON.stringify(value),
});

export type WorkspaceChatTurnResult = {
  recent?: {
    id: string;
    text: string;
    replyTo: string | null;
    authorKind: "person" | "agent";
    author?: string;
    answeredBy?: string | null;
  }[];
  pending: { deliveryId: string; id: string; text: string }[];
  /** Set after an answer: the agent the reply speaks as and the run that answered. */
  reply?: { id: string | null; author: string; answeredBy: string };
};

export function createManagedMailApiClient(request: Request) {
  return {
    /** Mail's alias of {@link workspaceChatTurn}; kept so existing Mail hosts keep working. */
    mailChatTurn(input: WorkspaceChatTurnInput) {
      return request<WorkspaceChatTurnResult>("/v1/mail/chat/turn", body("POST", input));
    },
    /** One turn in a workspace's channel: claim pending messages once, or answer one. */
    workspaceChatTurn({ workspace, ...input }: ProcessWorkspaceChatInput) {
      return request<WorkspaceChatTurnResult>(
        `/v1/workspaces/${encodeURIComponent(workspace)}/chat/turn`,
        body("POST", input),
      );
    },
    listMailInboxStatuses(before?: string) {
      return request<{ statuses: MailInboxStatus[]; nextBefore: string | null }>(
        `${base}/statuses${before ? "?before=" + encodeURIComponent(before) : ""}`,
      );
    },
    publishMailInboxStatus(input: PublishMailStatus) {
      return request<{ status: MailInboxStatus }>(`${base}/statuses`, body("POST", input));
    },
    getManagedMailState() {
      return request<ManagedMailState>(`${base}/state`);
    },
    async getManagedMailCalibration() {
      return (
        await request<{ candidates: ManagedMailCalibrationCandidate[] }>(`${base}/calibration`)
      ).candidates;
    },
    getManagedMailHostSetup() {
      return request<{ bootstrap: string; schedules: AutomationHostSchedule[] }>(`${base}/hosts`);
    },
    cancelManagedMailHost(scheduleId: string, expectedVersion: number) {
      return request<{ schedule: AutomationHostSchedule; retiredRunId: string | null }>(
        `${base}/hosts/${encodeURIComponent(scheduleId)}/cancel`,
        body("POST", { expectedVersion }),
      );
    },
    registerManagedMailHost(input: RegisterManagedMailHostInput) {
      return request<{ schedule: AutomationHostSchedule; bootstrap: string }>(
        `${base}/hosts`,
        body("POST", input),
      );
    },
    loadManagedMailHostInstructions(input: LoadManagedMailHostInput) {
      return request<{ schedule: AutomationHostSchedule; version: number; instructions: string }>(
        `${base}/hosts/instructions`,
        body("POST", input),
      );
    },
    async updateManagedMailProfile(input: UpdateManagedMailProfileInput) {
      return (
        await request<{ profile: ManagedMailProfile }>(`${base}/profile`, body("PATCH", input))
      ).profile;
    },
    async createManagedMailList(input: CreateManagedMailListInput) {
      return (await request<{ list: ManagedMailList }>(`${base}/lists`, body("POST", input))).list;
    },
    async updateManagedMailList(id: string, input: UpdateManagedMailListInput) {
      return (
        await request<{ list: ManagedMailList }>(
          `${base}/lists/${encodeURIComponent(id)}`,
          body("PATCH", input),
        )
      ).list;
    },
    async addManagedMailListMessage(id: string, messageId: string) {
      return (
        await request<{ list: ManagedMailList }>(
          `${base}/lists/${encodeURIComponent(id)}/messages`,
          body("POST", { messageId }),
        )
      ).list;
    },
    async markManagedMailListRead(id: string, read = true, expectedUpdatedAt?: string) {
      return (
        await request<{ list: ManagedMailList }>(
          `${base}/lists/${encodeURIComponent(id)}/read`,
          body("PATCH", {
            read,
            ...(expectedUpdatedAt === undefined ? {} : { expectedUpdatedAt }),
          }),
        )
      ).list;
    },
    async getManagedMailDecision(threadId: string) {
      return (
        await request<{ decision: ManagedMailDecision | null }>(
          `${base}/decisions/${encodeURIComponent(threadId)}`,
        )
      ).decision;
    },
    async deleteManagedMailList(id: string) {
      await request<void>(`${base}/lists/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    async removeManagedMailListMessage(listId: string, messageId: string) {
      return (
        await request<{ list: ManagedMailList }>(
          base +
            "/lists/" +
            encodeURIComponent(listId) +
            "/messages/" +
            encodeURIComponent(messageId),
          { method: "DELETE" },
        )
      ).list;
    },
    async putManagedMailDecision(threadId: string, input: UpsertManagedMailDecisionInput) {
      return (
        await request<{ decision: ManagedMailDecision }>(
          `${base}/decisions/${encodeURIComponent(threadId)}`,
          body("PUT", input),
        )
      ).decision;
    },
    async updateManagedMailDecision(threadId: string, input: UpdateManagedMailDecisionInput) {
      return (
        await request<{ decision: ManagedMailDecision }>(
          `${base}/decisions/${encodeURIComponent(threadId)}`,
          body("PATCH", input),
        )
      ).decision;
    },
    async sendManagedMailDecision(threadId: string, input: SendManagedMailDecisionInput) {
      return (
        await request<{ decision: ManagedMailDecision }>(
          `${base}/decisions/${encodeURIComponent(threadId)}/send`,
          body("POST", input),
        )
      ).decision;
    },
    async removeManagedMailPreference(id: string) {
      return (
        await request<{ profile: ManagedMailProfile }>(
          `${base}/preferences/${encodeURIComponent(id)}`,
          { method: "DELETE" },
        )
      ).profile;
    },
    async adoptManagedMailSuggestion(id: string) {
      return (
        await request<{ profile: ManagedMailProfile }>(
          `${base}/suggestions/${encodeURIComponent(id)}/adopt`,
          body("POST", {}),
        )
      ).profile;
    },
  };
}
