import type {
  AgentSetupPlans,
  AgentSetupRequest,
  FinishAgentRunInput,
  FinishAgentRunResult,
  FinishAgentSetupInput,
  FinishAgentSetupResult,
  HostedAgentKey,
  PostAgentMessageInput,
  PostAgentMessageResult,
  ReadAgentSetupInput,
  RequestAgentSetupInput,
  StartAgentRunInput,
  StartAgentRunResult,
} from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
const base = "/v1/agents";
const post = (value?: unknown): RequestInit => ({
  method: "POST",
  ...(value === undefined ? {} : { body: JSON.stringify(value) }),
});

/** Turning nohmi's agents on and off, and each of their runs. */
export function createAgentSetupApi(request: Request) {
  return {
    /** Save what the person asked for and return the message they send to their agent. */
    requestAgentSetup: (input: RequestAgentSetupInput) =>
      request<AgentSetupRequest>(`${base}/setups`, post(input)),
    cancelAgentSetup: (agent: HostedAgentKey) =>
      request<void>(`${base}/setups/${agent}`, { method: "DELETE" }),
    turnOffAgent: (agent: HostedAgentKey) => request<void>(`${base}/${agent}/off`, post()),
    getAgentSetupPlans: ({ agent }: ReadAgentSetupInput = {}) =>
      request<AgentSetupPlans>(`${base}/setups/plans${agent ? `?agent=${agent}` : ""}`),
    finishAgentSetup: (input: FinishAgentSetupInput) =>
      request<FinishAgentSetupResult>(`${base}/setups/finish`, post(input)),
    startAgentRun: (input: StartAgentRunInput) =>
      request<StartAgentRunResult>(`${base}/runs`, post(input)),
    finishAgentRun: (input: FinishAgentRunInput) =>
      request<FinishAgentRunResult>(`${base}/runs/finish`, post(input)),
    postAgentMessage: (input: PostAgentMessageInput) =>
      request<PostAgentMessageResult>(`${base}/messages`, post(input)),
  };
}
