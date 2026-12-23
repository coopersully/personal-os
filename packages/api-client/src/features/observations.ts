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
  trashed: boolean;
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

export type ObservationRevisionInput = { id: string; requestId: string; expectedRevision: number };

export type ObservationExport = {
  exportedAt: string;
  trackers: Tracker[];
  observations: (ObservationHistory["entries"][number] & {
    trashed: boolean;
    history: {
      revision: number;
      value: ObservationValue;
      observedAt: string;
      recordedAt: string;
      timeZone: string;
      source: "chart" | "direct" | "timer";
      actor: "owner" | "agent";
    }[];
  })[];
};

export type TrackerSession = {
  id: string;
  trackerId: string;
  status: "running" | "paused" | "stopped";
  outcome: "confirmed" | "discarded" | null;
  revision: number;
  startedAt: string;
  pausedAt: string | null;
  stoppedAt: string | null;
  timeZone: string;
  /** Active time excluding pauses, as of the response; fixed once stopped. */
  activeMs: number;
  confirmationRevision: number;
  observationId: string | null;
};

export type ConfirmTrackerSessionInput = {
  /** 1 for the first confirmation; each correction uses the next number. Retries reuse it. */
  confirmationRevision: number;
  correctedMinutes?: number;
  expectedObservationRevision?: number;
  linkedObservationId?: string;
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
    listObservationHistory: (input: {
      trackerIds: readonly string[];
      search?: string;
      view?: "active" | "trash";
    }) => {
      const query = new URLSearchParams();
      for (const id of input.trackerIds) query.append("trackerId", id);
      if (input.search) query.set("search", input.search);
      if (input.view) query.set("view", input.view);
      return request<ObservationHistory>(`/v1/observations?${query}`);
    },
    logObservation: (input: LogObservationInput) =>
      post<{ observation: Observation }>("/v1/observations", input),
    eraseObservation: (input: ObservationRevisionInput) =>
      post<{ observation: Observation }>("/v1/observations/erase", input),
    /** Undo for a new entry: Trash keeps it restorable and out of every total. */
    trashObservation: (input: ObservationRevisionInput) =>
      post<{ observation: Observation }>("/v1/observations/trash", input),
    restoreObservation: (input: ObservationRevisionInput) =>
      post<{ observation: Observation }>("/v1/observations/restore", input),
    exportObservations: () => request<ObservationExport>("/v1/observations/export"),
    listTrackerSessions: () => request<{ sessions: TrackerSession[] }>("/v1/tracker-sessions"),
    /** id is client-chosen so a retried start returns the same session. */
    startTrackerSession: (input: { id: string; trackerId: string; timeZone: string }) =>
      post<{ session: TrackerSession }>("/v1/tracker-sessions", input),
    moveTrackerSession: (
      id: string,
      action: "pause" | "resume" | "stop",
      expectedRevision: number,
    ) =>
      post<{ session: TrackerSession }>(
        `/v1/tracker-sessions/${encodeURIComponent(id)}/${action}`,
        { expectedRevision },
      ),
    discardTrackerSession: (id: string) =>
      post<{ session: TrackerSession }>(`/v1/tracker-sessions/${encodeURIComponent(id)}/discard`),
    confirmTrackerSession: (id: string, input: ConfirmTrackerSessionInput) =>
      post<{ session: TrackerSession; observation: Observation }>(
        `/v1/tracker-sessions/${encodeURIComponent(id)}/confirm`,
        input,
      ),
  };
}
