import type {
  AnswerComputerQuestionInput,
  ComputerAction,
  ComputerOverview,
  ComputerPairing,
  RunComputerActionInput,
  SetComputerAccessInput,
  UpdateComputerInput,
} from "@personal-os/domain";

export function createComputersApiClient(
  request: <T>(path: string, init?: RequestInit) => Promise<T>,
) {
  const one = (id: string) => `/v1/computers/${encodeURIComponent(id)}`;
  const send = <T>(path: string, method: string, body?: unknown) =>
    request<T>(path, { method, ...(body !== undefined && { body: JSON.stringify(body) }) });
  return {
    listComputers: () => request<ComputerOverview>("/v1/computers"),
    startComputerPairing: () => send<ComputerPairing>("/v1/computers/pairings", "POST"),
    updateComputer: (id: string, input: UpdateComputerInput) =>
      send<ComputerOverview>(one(id), "PATCH", input),
    removeComputer: (id: string) => send<ComputerOverview>(one(id), "DELETE"),
    setComputerAccess: (id: string, input: SetComputerAccessInput) =>
      send<ComputerOverview>(`${one(id)}/access`, "PUT", input),
    runComputerAction: async (id: string, input: RunComputerActionInput) =>
      (await send<{ action: ComputerAction }>(`${one(id)}/actions`, "POST", input)).action,
    answerComputerQuestion: (input: AnswerComputerQuestionInput) =>
      send<ComputerOverview>("/v1/computers/answers", "POST", input),
  };
}
