import type {
  AnswerTasksAgentItemInput,
  AskAboutStaleTaskInput,
  AutomationHostSchedule,
  CloseOutTaskInput,
  LoadWorkspaceAgentInstructionsInput,
  PlanWeekTasksInput,
  RegisterWorkspaceAgentHostInput,
  SuggestTaskFromMailInput,
  TasksAgentAnswerResult,
  TasksAgentItem,
  TasksAgentWriteResult,
  WeekTaskPicks,
} from "@personal-os/domain";
import type { CalendarChatPage } from "./calendar-agent.js";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
const base = "/v1/tasks/agent";
const post = (value: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(value) });
const item = (id: string, action: string) => `${base}/items/${encodeURIComponent(id)}/${action}`;

/** A workspace channel page; the Tasks channel has the same shape as Calendar's. */
export type TasksChatPage = CalendarChatPage;

/** The Tasks agent: registration, its channel, its cards, close-outs with Undo, Sunday picks. */
export function createTasksAgentApiClient(request: Request) {
  return {
    getTasksAgentSetup() {
      return request<{ bootstrap: string; schedules: AutomationHostSchedule[] }>(`${base}/hosts`);
    },
    registerTasksAgent(input: RegisterWorkspaceAgentHostInput) {
      return request<{ schedule: AutomationHostSchedule; bootstrap: string }>(
        `${base}/hosts`,
        post(input),
      );
    },
    cancelTasksAgent(scheduleId: string, expectedVersion: number) {
      return request<{ schedule: AutomationHostSchedule; retiredRunId: string | null }>(
        `${base}/hosts/${encodeURIComponent(scheduleId)}/cancel`,
        post({ expectedVersion }),
      );
    },
    loadTasksAgentInstructions(input: LoadWorkspaceAgentInstructionsInput) {
      return request<{ schedule: AutomationHostSchedule; version: number; instructions: string }>(
        `${base}/hosts/instructions`,
        post(input),
      );
    },
    getTasksChat(before?: string) {
      return request<TasksChatPage>(
        `${base}/chat${before ? `?before=${encodeURIComponent(before)}` : ""}`,
      );
    },
    sendTasksChat(id: string, text: string) {
      return request<{ id: string }>(`${base}/chat/messages`, post({ id, text }));
    },
    listTasksAgentItems() {
      return request<{ items: TasksAgentItem[] }>(`${base}/items`);
    },
    suggestTaskFromMail(input: SuggestTaskFromMailInput) {
      return request<TasksAgentWriteResult>(`${base}/suggestions`, post(input));
    },
    closeOutTask(input: CloseOutTaskInput) {
      return request<TasksAgentWriteResult>(`${base}/close-outs`, post(input));
    },
    askAboutStaleTask(input: AskAboutStaleTaskInput) {
      return request<TasksAgentWriteResult>(`${base}/stale`, post(input));
    },
    answerTasksAgentItem(id: string, input: AnswerTasksAgentItemInput) {
      return request<TasksAgentAnswerResult>(item(id, "answer"), post(input));
    },
    undoTasksAgentItem(id: string) {
      return request<{ item: TasksAgentItem }>(item(id, "undo"), post({}));
    },
    getWeekTaskPicks(weekOf?: string) {
      return request<{ plan: WeekTaskPicks | null }>(
        `${base}/week${weekOf ? `?weekOf=${encodeURIComponent(weekOf)}` : ""}`,
      );
    },
    planWeekTasks(input: PlanWeekTasksInput) {
      return request<WeekTaskPicks>(`${base}/week`, post(input));
    },
  };
}
