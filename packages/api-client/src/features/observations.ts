export type TrackerKind = "yes_no" | "count" | "duration" | "rating" | "quantity" | "text";

export type Tracker = {
  id: string;
  name: string;
  kind: TrackerKind;
  unit: string | null;
  sensitive: boolean;
  historicalSensitive: boolean;
  revision: number;
  archived: boolean;
};

export type ObservationValue = boolean | number | string;

export type Observation = {
  id: string;
  trackerId: string;
  revision: number;
  erased: boolean;
  value: ObservationValue | null;
  unit: string | null;
  observedAt: string | null;
  recordedAt: string | null;
  timeZone: string | null;
};

export type ObservationHistory = {
  /** "restricted" means at least one requested tracker was withheld; total is then null. */
  coverage: "complete" | "restricted";
  total: number | null;
  entries: {
    id: string;
    trackerId: string;
    revision: number;
    value: ObservationValue;
    unit: string | null;
    observedAt: string;
    recordedAt: string;
    timeZone: string;
    source: "chart" | "direct" | "timer";
  }[];
};

export type LogObservationInput = {
  trackerId: string;
  entryId: string;
  entryRevision: number;
  requestId: string;
  value: ObservationValue;
  observedAt: string;
  timeZone: string;
  expectedRevision?: number;
};

export function createObservationsApiClient(
  request: <T>(path: string, init?: RequestInit) => Promise<T>,
) {
  const post = <T>(path: string, body?: unknown) =>
    request<T>(path, {
      method: "POST",
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return {
    listTrackers: () => request<{ trackers: Tracker[] }>("/v1/trackers"),
    createTracker: (input: {
      name: string;
      kind: TrackerKind;
      unit?: string | null;
      sensitive?: boolean;
    }) => post<{ tracker: Tracker }>("/v1/trackers", input),
    archiveTracker: (id: string) =>
      post<{ archived: true }>(`/v1/trackers/${encodeURIComponent(id)}/archive`),
    listObservationHistory: (input: { trackerIds: readonly string[]; search?: string }) => {
      const query = new URLSearchParams();
      for (const id of input.trackerIds) query.append("trackerId", id);
      if (input.search) query.set("search", input.search);
      return request<ObservationHistory>(`/v1/observations?${query}`);
    },
    logObservation: (input: LogObservationInput) =>
      post<{ observation: Observation }>("/v1/observations", input),
    eraseObservation: (input: { id: string; requestId: string; expectedRevision: number }) =>
      post<{ observation: Observation }>("/v1/observations/erase", input),
  };
}
