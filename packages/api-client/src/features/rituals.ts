import type {
  RitualActionInput,
  RitualActionResult,
  RitualDefinition,
  RitualDefinitionInput,
  RitualOccurrence,
  RitualResponseInput,
  RitualState,
} from "@personal-os/domain";
export function createRitualsApiClient(
  request: <T>(path: string, init?: RequestInit) => Promise<T>,
) {
  return {
    listRituals: () => request<{ rituals: RitualDefinition[] }>("/v1/rituals"),
    getCurrentRitual: () => request<RitualState>("/v1/rituals/current"),
    /** Creates or updates the ritual with this ID; a new ritual uses a fresh UUID. */
    saveRitual: (id: string, input: RitualDefinitionInput) =>
      request<RitualDefinition>(`/v1/rituals/${encodeURIComponent(id)}`, {
        method: "PUT",
        body: JSON.stringify(input),
      }),
    saveRitualResponse: (id: string, stepId: string, input: RitualResponseInput) =>
      request<RitualState>(
        `/v1/rituals/occurrences/${encodeURIComponent(id)}/responses/${encodeURIComponent(stepId)}`,
        { method: "PUT", body: JSON.stringify(input) },
      ),
    recordRitualAction: (id: string, input: RitualActionInput) =>
      request<RitualActionResult>(`/v1/rituals/occurrences/${encodeURIComponent(id)}/actions`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    listRitualHistory: (
      cursor?: string,
      filters: {
        ritualId?: string | undefined;
        dateFrom?: string | undefined;
        dateTo?: string | undefined;
        status?: RitualOccurrence["status"] | undefined;
        search?: string | undefined;
        sort?: "newest" | "oldest" | undefined;
        limit?: number | undefined;
      } = {},
    ) => {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries({ ...filters, cursor })) {
        if (value !== undefined && value !== "") query.set(key, String(value));
      }
      return request<{ items: RitualOccurrence[]; nextCursor: string | null; total?: number }>(
        `/v1/rituals/history${query.size ? `?${query}` : ""}`,
      );
    },
    exportRitualData: () =>
      request<{ definitions: RitualDefinition[]; occurrences: RitualOccurrence[] }>(
        "/v1/rituals/export",
      ),
    deleteRitualData: (id: string) =>
      request<void>(`/v1/rituals/${encodeURIComponent(id)}/data`, { method: "DELETE" }),
  };
}
