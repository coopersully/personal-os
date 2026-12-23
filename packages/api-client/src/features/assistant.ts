import type {
  AgentAccessWorkItemPage,
  AgentAccessWorkItemQuery,
  AgentConnectionGuide,
  AssistantDomain,
  AssistantSetupPlan,
  AssistantSetupPlanQuery,
  AssistantSetupStatus,
  AttentionItem,
  AttentionItemQuery,
  CreateAttentionItemInput,
  DomainProfile,
  ExecutionPolicySettings,
  PersonalOsAgentContext,
  UpdateAttentionItemInput,
  UpdateExecutionPolicySettingsInput,
  UpsertDomainProfileInput,
} from "@personal-os/domain";
import { agentAccessWorkItemPageSchema } from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
type ToQuery = (query: object) => string;

/** Shared agent-setup operations; domain services still own executable behavior. */
export function createAssistantApiClient(request: Request, toQuery: ToQuery) {
  return {
    async getExecutionPolicySettings(): Promise<ExecutionPolicySettings> {
      const response = await request<{ settings: ExecutionPolicySettings }>(
        "/v1/assistant/execution-policy",
      );
      return response.settings;
    },
    async updateExecutionPolicySettings(
      input: UpdateExecutionPolicySettingsInput,
    ): Promise<ExecutionPolicySettings> {
      const response = await request<{ settings: ExecutionPolicySettings }>(
        "/v1/assistant/execution-policy",
        { body: JSON.stringify(input), method: "PATCH" },
      );
      return response.settings;
    },
    async getPersonalOsContext(options?: { omitMemory: boolean }): Promise<PersonalOsAgentContext> {
      const response = await request<{ context: PersonalOsAgentContext }>(
        "/v1/assistant/context",
        options?.omitMemory ? { headers: { "X-Nohmi-Omit-Memory": "1" } } : undefined,
      );
      return response.context;
    },
    async createAttentionItem(input: CreateAttentionItemInput): Promise<AttentionItem> {
      const response = await request<{ item: AttentionItem }>("/v1/assistant/attention", {
        body: JSON.stringify(input),
        method: "POST",
      });
      return response.item;
    },
    async getAssistantSetupStatus(): Promise<AssistantSetupStatus> {
      const response = await request<{ setup: AssistantSetupStatus }>("/v1/assistant/setup-status");
      return response.setup;
    },
    async getPersonalOsSetup(query: AssistantSetupPlanQuery = {}): Promise<AssistantSetupPlan> {
      const suffix = Object.keys(query).length > 0 ? `?${toQuery(query)}` : "";
      const response = await request<{ plan: AssistantSetupPlan }>(
        `/v1/assistant/setup-plan${suffix}`,
      );
      return response.plan;
    },
    async getAgentConnectionGuide(): Promise<AgentConnectionGuide> {
      const response = await request<{ guide: AgentConnectionGuide }>(
        "/v1/assistant/connection-guide",
      );
      return response.guide;
    },
    async listAgentAccessWorkItems(
      query: AgentAccessWorkItemQuery = { limit: 10 },
    ): Promise<AgentAccessWorkItemPage> {
      const response = await request<AgentAccessWorkItemPage>(
        `/v1/assistant/work-items?${toQuery({ ...query, mailQuestions: "stacked" })}`,
      );
      return agentAccessWorkItemPageSchema.parse(response);
    },
    async getDomainProfile(domain: AssistantDomain): Promise<DomainProfile | null> {
      const response = await request<{ profile: DomainProfile | null }>(
        `/v1/assistant/profiles/${domain}`,
      );
      return response.profile;
    },
    async listAttentionItemPage(
      query: AttentionItemQuery,
    ): Promise<{ items: AttentionItem[]; nextOffset: number | null; total: number }> {
      return request(`/v1/assistant/attention?${toQuery(query)}`);
    },
    async listAttentionItems(query: AttentionItemQuery): Promise<AttentionItem[]> {
      const response = await request<{ items: AttentionItem[] }>(
        `/v1/assistant/attention?${toQuery(query)}`,
      );
      return response.items;
    },
    async updateAttentionItem(
      domain: AssistantDomain,
      id: string,
      input: UpdateAttentionItemInput,
    ): Promise<AttentionItem> {
      const response = await request<{ item: AttentionItem }>(
        `/v1/assistant/attention/${domain}/${id}`,
        { body: JSON.stringify(input), method: "PATCH" },
      );
      return response.item;
    },
    async upsertDomainProfile(input: UpsertDomainProfileInput): Promise<DomainProfile> {
      const response = await request<{ profile: DomainProfile }>(
        `/v1/assistant/profiles/${input.domain}`,
        { body: JSON.stringify(input), method: "PUT" },
      );
      return response.profile;
    },
  };
}
