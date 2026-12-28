import type {
  AnswerCloudQuestionInput,
  ChangeCloudFilesInput,
  CloudChange,
  CloudFiles,
  CloudStorage,
  ConnectCloudInput,
  OpenedCloudFile,
  SearchCloudFilesInput,
  UpdateCloudAccountInput,
} from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

export function createCloudStorageApiClient(request: Request) {
  const base = "/v1/cloud-storage";
  const account = (id: string) => `${base}/accounts/${encodeURIComponent(id)}`;
  const change = (id: string) => `${base}/changes/${encodeURIComponent(id)}`;
  const send = <T>(path: string, method: string, body?: unknown) =>
    request<T>(path, { method, ...(body !== undefined && { body: JSON.stringify(body) }) });
  return {
    getCloudStorage: () => request<CloudStorage>(base),
    connectCloud: async (input: ConnectCloudInput) =>
      (await send<{ url: string }>(`${base}/connect`, "POST", input)).url,
    addICloud: () => send<CloudStorage>(`${base}/icloud`, "POST"),
    refreshCloudStorage: () => send<void>(`${base}/refresh`, "POST"),
    updateCloudAccount: (id: string, input: UpdateCloudAccountInput) =>
      send<CloudStorage>(account(id), "PATCH", input),
    disconnectCloud: (id: string) => send<CloudStorage>(account(id), "DELETE"),
    answerCloudQuestion: (id: string, input: AnswerCloudQuestionInput) =>
      send<CloudStorage>(`${account(id)}/answers`, "POST", input),
    takeBackCloudAnswer: (id: string, kind: AnswerCloudQuestionInput["kind"]) =>
      send<CloudStorage>(`${account(id)}/answers/${kind}`, "DELETE"),
    searchCloudFiles: (input: SearchCloudFilesInput) => {
      const query = new URLSearchParams(
        Object.entries(input).flatMap(([key, value]) =>
          value === undefined ? [] : [[key, String(value)]],
        ),
      );
      return request<CloudFiles>(`${base}/files?${query}`);
    },
    openCloudFile: (id: string, file: string) =>
      request<OpenedCloudFile>(`${account(id)}/file?${new URLSearchParams({ file })}`),
    changeCloudFiles: async (input: ChangeCloudFilesInput) =>
      (await send<{ change: CloudChange }>(`${base}/changes`, "POST", input)).change,
    getCloudChange: async (id: string) =>
      (await request<{ change: CloudChange }>(change(id))).change,
    answerCloudChange: (id: string, yes: boolean) =>
      send<CloudStorage>(`${change(id)}/answer`, "POST", { yes }),
    undoCloudChange: async (id: string) =>
      (await send<{ change: CloudChange }>(`${change(id)}/undo`, "POST")).change,
  };
}
