import type {
  AgentAccessChoice,
  AgentAccount,
  AgentAccountDirectory,
  AgentOverview,
  AgentPlatform,
  ConnectedApp,
} from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
export function createAgentAccountApi(request: Request) {
  return {
    listAgentAccounts: () => request<AgentAccountDirectory>("/v1/agent-accounts"),
    /** Every app and key that can reach nohmi, the most recently used first. */
    listConnectedApps: () =>
      request<{ apps: ConnectedApp[] }>("/v1/agent-accounts/connections").then(({ apps }) => apps),
    /** What each of nohmi's agents did since a moment, at most two days ago. */
    getAgentOverview: (since: string) =>
      request<AgentOverview>(`/v1/agents/overview?since=${encodeURIComponent(since)}`),
    getCurrentAgentAccount: () => request<AgentAccount | null>("/v1/agent-accounts/current"),
    registerCurrentAgentAccount: (input: { platform?: AgentPlatform } = {}) =>
      request<AgentAccount>("/v1/agent-accounts/current", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    updateAgentAccount: (
      id: string,
      input: { displayName?: string; accountLabel?: string | null; platform?: AgentPlatform },
    ) =>
      request<AgentAccount>(`/v1/agent-accounts/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      }),
    /** Raises or lowers what a connected app may do. Areas left out stay as they are. */
    changeAgentAccess: (id: string, access: AgentAccessChoice) =>
      request<{ access: AgentAccessChoice }>(
        `/v1/agent-accounts/connections/${encodeURIComponent(id)}/access`,
        { method: "PATCH", body: JSON.stringify(access) },
      ),
    /** Signs one app out, or ends one key. Its other connections stay. */
    disconnectAgent: (id: string) =>
      request<void>(`/v1/agent-accounts/connections/${encodeURIComponent(id)}`, {
        method: "DELETE",
      }),
    linkAgentAccountConnection: (
      id: string,
      input: { agentAccountId: string | null; platform?: AgentPlatform },
    ) =>
      request<AgentAccount>(`/v1/agent-accounts/connections/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(input),
      }),
  };
}
