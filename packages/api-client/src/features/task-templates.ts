import type {
  CopyTaskTemplateInput,
  SaveTaskTemplateInput,
  TaskTemplate,
  TaskTemplateCopy,
  TaskTemplateUndo,
  UpdateTaskTemplateInput,
} from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

/** Reusable Projects. */
export function createTaskTemplatesApiClient(request: Request) {
  const send = <T>(method: string, path: string, body?: unknown) =>
    request<T>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return {
    async listTaskTemplates(): Promise<TaskTemplate[]> {
      return (await request<{ templates: TaskTemplate[] }>("/v1/task-templates")).templates;
    },
    async saveTaskTemplate(input: SaveTaskTemplateInput): Promise<TaskTemplate> {
      return (await send<{ template: TaskTemplate }>("POST", "/v1/task-templates", input)).template;
    },
    async updateTaskTemplate(id: string, input: UpdateTaskTemplateInput): Promise<TaskTemplate> {
      return (await send<{ template: TaskTemplate }>("PATCH", `/v1/task-templates/${id}`, input))
        .template;
    },
    async copyTaskTemplate(id: string, input: CopyTaskTemplateInput): Promise<TaskTemplateCopy> {
      return (
        await send<{ copy: TaskTemplateCopy }>("POST", `/v1/task-templates/${id}/copies`, input)
      ).copy;
    },
    async undoTaskTemplateCopy(copyId: string): Promise<TaskTemplateUndo> {
      return (
        await send<{ undo: TaskTemplateUndo }>("POST", `/v1/task-template-copies/${copyId}/undo`)
      ).undo;
    },
  };
}
