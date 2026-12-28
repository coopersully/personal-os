import type {
  CreateCustomAutomationInput,
  CustomAutomationList,
  FinishAgentRunResult,
  FinishCustomAutomationRunInput,
  FinishCustomAutomationSetupInput,
  SavedCustomAutomation,
  StartCustomAutomationRunInput,
  StartCustomAutomationRunResult,
  UpdateCustomAutomationInput,
} from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
const base = "/v1/agents/automations";
const send = (method: string, value?: unknown): RequestInit => ({
  method,
  ...(value === undefined ? {} : { body: JSON.stringify(value) }),
});

/** The person's own automations, and each of their runs. */
export function createCustomAutomationsApi(request: Request) {
  return {
    listCustomAutomations: () => request<CustomAutomationList>(base),
    createCustomAutomation: (input: CreateCustomAutomationInput) =>
      request<SavedCustomAutomation>(base, send("POST", input)),
    updateCustomAutomation: (id: string, input: UpdateCustomAutomationInput) =>
      request<SavedCustomAutomation>(`${base}/${id}`, send("PATCH", input)),
    removeCustomAutomation: (id: string) => request<void>(`${base}/${id}`, send("DELETE")),
    finishCustomAutomationSetup: (id: string, input: FinishCustomAutomationSetupInput) =>
      request<SavedCustomAutomation>(`${base}/${id}/setup`, send("POST", input)),
    startCustomAutomationRun: (id: string, input: StartCustomAutomationRunInput) =>
      request<StartCustomAutomationRunResult>(`${base}/${id}/runs`, send("POST", input)),
    finishCustomAutomationRun: (input: FinishCustomAutomationRunInput) =>
      request<FinishAgentRunResult>(`${base}/runs/finish`, send("POST", input)),
  };
}
