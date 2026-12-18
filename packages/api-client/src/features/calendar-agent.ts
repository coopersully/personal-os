import type {
  AddCalendarEventFromMailInput,
  AddCalendarEventFromMailResult,
  AutomationHostSchedule,
  CalendarAgentEvent,
  CalendarConflictResult,
  LoadWorkspaceAgentInstructionsInput,
  RegisterWorkspaceAgentHostInput,
  SurfaceCalendarConflictInput,
} from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
const base = "/v1/calendar/agent";
const post = (value: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(value) });

export type CalendarChatPage = {
  upkeepConnected: boolean;
  queued: number;
  before: string | null | undefined;
  messages: {
    id: string;
    text: string;
    direction: "outbound" | "inbound";
    authorKind: "person" | "agent";
    author?: string;
    answeredBy?: string | null;
    recordRefs: { kind: string; id: string }[];
    createdAt: string;
  }[];
};

/** The Calendar agent: registration, its channel, events it added from Mail, and clashes. */
export function createCalendarAgentApiClient(request: Request) {
  return {
    getCalendarAgentSetup() {
      return request<{ bootstrap: string; schedules: AutomationHostSchedule[] }>(`${base}/hosts`);
    },
    registerCalendarAgent(input: RegisterWorkspaceAgentHostInput) {
      return request<{ schedule: AutomationHostSchedule; bootstrap: string }>(
        `${base}/hosts`,
        post(input),
      );
    },
    cancelCalendarAgent(scheduleId: string, expectedVersion: number) {
      return request<{ schedule: AutomationHostSchedule; retiredRunId: string | null }>(
        `${base}/hosts/${encodeURIComponent(scheduleId)}/cancel`,
        post({ expectedVersion }),
      );
    },
    loadCalendarAgentInstructions(input: LoadWorkspaceAgentInstructionsInput) {
      return request<{ schedule: AutomationHostSchedule; version: number; instructions: string }>(
        `${base}/hosts/instructions`,
        post(input),
      );
    },
    getCalendarChat(before?: string) {
      return request<CalendarChatPage>(
        `/v1/calendar/chat${before ? `?before=${encodeURIComponent(before)}` : ""}`,
      );
    },
    sendCalendarChat(id: string, text: string) {
      return request<{ id: string }>("/v1/calendar/chat/messages", post({ id, text }));
    },
    listCalendarAgentEvents() {
      return request<{ events: CalendarAgentEvent[] }>(`${base}/events`);
    },
    addCalendarEventFromMail(input: AddCalendarEventFromMailInput) {
      return request<AddCalendarEventFromMailResult>(`${base}/events`, post(input));
    },
    undoCalendarAgentEvent(id: string) {
      return request<{ event: CalendarAgentEvent }>(
        `${base}/events/${encodeURIComponent(id)}/undo`,
        post({}),
      );
    },
    surfaceCalendarConflict(input: SurfaceCalendarConflictInput) {
      return request<CalendarConflictResult>(`${base}/conflicts`, post(input));
    },
  };
}
