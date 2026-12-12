import type {
  AutomationHostSchedule,
  CoordinatorChannels,
  LoadWorkspaceAgentInstructionsInput,
  RegisterWorkspaceAgentHostInput,
} from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
const base = "/v1/today/coordinator/hosts";
const post = (value: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(value) });

/** The coordinator ("nohmi") registers and loads its hourly instructions like a workspace agent. */
export function createCoordinatorApiClient(request: Request) {
  return {
    getCoordinatorHostSetup() {
      return request<{ bootstrap: string; schedules: AutomationHostSchedule[] }>(base);
    },
    registerCoordinatorHost(input: RegisterWorkspaceAgentHostInput) {
      return request<{ schedule: AutomationHostSchedule; bootstrap: string }>(base, post(input));
    },
    cancelCoordinatorHost(scheduleId: string, expectedVersion: number) {
      return request<{ schedule: AutomationHostSchedule; retiredRunId: string | null }>(
        `${base}/${encodeURIComponent(scheduleId)}/cancel`,
        post({ expectedVersion }),
      );
    },
    loadCoordinatorInstructions(input: LoadWorkspaceAgentInstructionsInput) {
      return request<{
        schedule: AutomationHostSchedule;
        version: number;
        instructions: string;
        channels: CoordinatorChannels;
      }>(`${base}/instructions`, post(input));
    },
  };
}
