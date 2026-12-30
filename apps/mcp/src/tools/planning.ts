import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  archiveTaskListInputSchema,
  assignTaskInputSchema,
  completeTaskProjectInputSchema,
  copyTaskTemplateInputSchema,
  createGoalInputSchema,
  createTaskInputSchema,
  createTaskListInputSchema,
  createTaskProjectInputSchema,
  goalLinkInputSchema,
  idSchema,
  moveTaskInputSchema,
  moveTaskProjectInputSchema,
  paginationSchema,
  reviewedGoalChangesSchema,
  saveTaskTemplateInputSchema,
  taskListQuerySchema,
  taskMovePreviewInputSchema,
  taskProjectMovePreviewInputSchema,
  updateTaskInputSchema,
  updateTaskListInputSchema,
  updateTaskProjectInputSchema,
  updateTaskTemplateInputSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

const id = idSchema.describe("nohmi object identifier");
const expectedRevision = z
  .number()
  .int()
  .positive()
  .describe("Revision returned by the latest source-by-ID read or move preview");
const idempotencyKey = z
  .uuid()
  .describe("Stable UUID for safely replaying this exact create request");
const containerListInput = z.object(paginationSchema.shape).strict();
const createTaskListInput = createTaskListInputSchema.extend({ idempotencyKey });
const updateTaskListInput = z
  .object({ ...updateTaskListInputSchema.shape, expectedRevision, id })
  .strict()
  .refine(
    (value) => Object.keys(value).some((key) => key !== "expectedRevision" && key !== "id"),
    "At least one task List field is required",
  );
const archiveTaskListInput = z
  .object({ ...archiveTaskListInputSchema.shape, expectedRevision, id })
  .strict()
  .superRefine((value, context) => {
    if (value.resolution === "move_active_contents" && !value.destinationListId) {
      context.addIssue({
        code: "custom",
        message: "Moving active contents requires a destination List.",
        path: ["destinationListId"],
      });
    }
  });
const createTaskProjectInput = createTaskProjectInputSchema.extend({ idempotencyKey });
const updateTaskProjectInput = z
  .object({ ...updateTaskProjectInputSchema.shape, expectedRevision, id })
  .strict()
  .refine(
    (value) => Object.keys(value).some((key) => key !== "expectedRevision" && key !== "id"),
    "At least one task Project field is required",
  );
const completeTaskProjectInput = z
  .object({ ...completeTaskProjectInputSchema.shape, expectedRevision, id })
  .strict()
  .superRefine((value, context) => {
    if (value.resolution === "move_open_tasks" && !value.destinationListId) {
      context.addIssue({
        code: "custom",
        message: "Moving open Tasks requires a destination List.",
        path: ["destinationListId"],
      });
    }
  });
const taskProjectTransitionInput = z.object({ expectedRevision, id }).strict();
const previewTaskProjectMoveInput = z
  .object({ ...taskProjectMovePreviewInputSchema.shape, expectedRevision, id })
  .strict();
const moveTaskProjectInput = z
  .object({ ...moveTaskProjectInputSchema.shape, expectedRevision, id })
  .strict();
const createTaskInput = createTaskInputSchema.extend({ idempotencyKey });
const updateTaskInput = z
  .object({ ...updateTaskInputSchema.shape, expectedRevision, id })
  .strict()
  .refine(
    (value) => Object.keys(value).some((key) => key !== "expectedRevision" && key !== "id"),
    "At least one task field is required",
  );
const taskTransitionInput = z.object({ expectedRevision, id }).strict();
const previewTaskMoveInput = z
  .object({ ...taskMovePreviewInputSchema.shape, expectedRevision, id })
  .strict();
const moveTaskInput = z.object({ ...moveTaskInputSchema.shape, expectedRevision, id }).strict();

/** Planning-owned MCP adapters. Planning behavior and authorization remain in the API. */
export function registerPlanningTools(server: McpServer, api: PersonalOsApiClient): void {
  server.registerTool(
    "list_task_lists",
    {
      description:
        "List a bounded page of organizational Lists. Lists group Projects and executable Tasks; system Views such as Today and Scheduled are not Lists.",
      inputSchema: containerListInput,
      title: "List task Lists",
    },
    async (input) => apiResult(() => api.listTaskLists(input)),
  );

  server.registerTool(
    "get_task_list",
    {
      description:
        "Read one List by ID, including availability and revision. Read the source List before a revision-safe update or archive.",
      inputSchema: z.object({ id }),
      title: "Get task List",
    },
    async (input) => apiResult(() => api.getTaskList(input.id)),
  );

  server.registerTool(
    "create_task_list",
    {
      description:
        "Create one organizational List. Reuse the same idempotencyKey only for an exact replay of this create payload; a mismatched replay remains an API conflict.",
      inputSchema: createTaskListInput,
      title: "Create task List",
    },
    async (input) => apiResult(() => api.createTaskList(input)),
  );

  server.registerTool(
    "update_task_list",
    {
      description:
        "Update one loaded List's organization fields. Pass its current expectedRevision so concurrent organization changes remain visible as API conflicts.",
      inputSchema: updateTaskListInput,
      title: "Update task List",
    },
    async ({ id: listId, ...input }) => apiResult(() => api.updateTaskList(listId, input)),
  );

  server.registerTool(
    "archive_task_list",
    {
      description:
        "Archive one loaded List. This is destructive organization lifecycle behavior; the API reports active-content conflicts and accepted resolutions without MCP performing a cascade.",
      inputSchema: archiveTaskListInput,
      title: "Archive task List",
    },
    async ({ id: listId, ...input }) => apiResult(() => api.archiveTaskList(listId, input)),
  );

  server.registerTool(
    "list_task_projects",
    {
      description:
        "List a bounded page of Projects. A Project is a finite outcome within a List, not an executable action or a system View.",
      inputSchema: containerListInput,
      title: "List task Projects",
    },
    async (input) => apiResult(() => api.listTaskProjects(input)),
  );

  server.registerTool(
    "list_shared_projects",
    {
      description:
        "List the Projects the person shares with friends, both ones they own and ones they joined, with each member's name and role and how many open Tasks are assigned to the person. Inviting, joining, leaving and blocking stay human-only in the app; agents can read sharing and assign Tasks.",
      inputSchema: z.object({}).strict(),
      title: "List shared Projects",
    },
    async () => apiResult(() => api.listSharedProjects()),
  );

  server.registerTool(
    "get_task_project",
    {
      description:
        "Read one Project by ID, including its finite-outcome lifecycle, containing List, timing, and revision. Read it before a guarded mutation.",
      inputSchema: z.object({ id }),
      title: "Get task Project",
    },
    async (input) => apiResult(() => api.getTaskProject(input.id)),
  );

  server.registerTool(
    "create_task_project",
    {
      description:
        "Create one finite-outcome Project inside a List. Reuse its idempotencyKey only for an exact replay of the same create payload.",
      inputSchema: createTaskProjectInput,
      title: "Create task Project",
    },
    async (input) => apiResult(() => api.createTaskProject(input)),
  );

  server.registerTool(
    "update_task_project",
    {
      description:
        "Update one loaded Project's outcome, context, or target timing. Lifecycle transitions use complete_task_project or cancel_task_project.",
      inputSchema: updateTaskProjectInput,
      title: "Update task Project",
    },
    async ({ id: taskProjectId, ...input }) =>
      apiResult(() => api.updateTaskProject(taskProjectId, input)),
  );

  server.registerTool(
    "complete_task_project",
    {
      description:
        "Complete one loaded finite-outcome Project. The API reports open-Task conflicts and accepted resolutions; MCP does not complete, cancel, or move Tasks locally.",
      inputSchema: completeTaskProjectInput,
      title: "Complete task Project",
    },
    async ({ id: taskProjectId, ...input }) =>
      apiResult(() => api.completeTaskProject(taskProjectId, input)),
  );

  server.registerTool(
    "cancel_task_project",
    {
      description:
        "Cancel one loaded Project as an explicit finite-outcome lifecycle decision. Pass the current revision so concurrent changes fail safely.",
      inputSchema: taskProjectTransitionInput,
      title: "Cancel task Project",
    },
    async ({ id: taskProjectId, ...input }) =>
      apiResult(() => api.cancelTaskProject(taskProjectId, input)),
  );

  server.registerTool(
    "archive_task_project",
    {
      description:
        "Archive one loaded Project. Archive is destructive visibility and organization lifecycle behavior, distinct from completing or cancelling its outcome.",
      inputSchema: taskProjectTransitionInput,
      title: "Archive task Project",
    },
    async ({ id: taskProjectId, ...input }) =>
      apiResult(() => api.archiveTaskProject(taskProjectId, input)),
  );

  server.registerTool(
    "preview_task_project_move",
    {
      description:
        "Prepare a read-only preview of moving one loaded Project to another List. The preview returns the exact affected count, revisions, and token required by move_task_project.",
      inputSchema: previewTaskProjectMoveInput,
      title: "Preview task Project move",
    },
    async ({ id: taskProjectId, ...input }) =>
      apiResult(() => api.previewTaskProjectMove(taskProjectId, input)),
  );

  server.registerTool(
    "move_task_project",
    {
      description:
        "Commit a previously previewed Project move using its preview token and current expectedRevision. Re-preview after any structured revision conflict.",
      inputSchema: moveTaskProjectInput,
      title: "Move task Project",
    },
    async ({ id: taskProjectId, ...input }) =>
      apiResult(() => api.moveTaskProject(taskProjectId, input)),
  );

  server.registerTool(
    "list_tasks",
    {
      description:
        "List and search executable Tasks by List, Project, lifecycle, timing, or system View. Views such as Today, Upcoming, Scheduled, Completed, Cancelled, and Trash are derived filters, not stored Lists.",
      inputSchema: taskListQuerySchema,
      title: "List tasks",
    },
    async (input) => apiResult(() => api.listTasks(input)),
  );

  server.registerTool(
    "get_task",
    {
      description:
        "Read one executable Task by ID, including lifecycle, List and Project organization, timing, source, and revision. Read it before a guarded mutation.",
      inputSchema: z.object({ id }),
      title: "Get task",
    },
    async (input) => apiResult(() => api.getTask(input.id)),
  );

  server.registerTool(
    "create_task",
    {
      description:
        "Create one executable Task, optionally organized in a List and Project with due or scheduled timing. workDay (YYYY-MM-DD) is the day the person means to work on it: it shows the Task on Today from that day and is not a deadline. recurrence makes it repeat: basis calendar (every N days, weeks on chosen weekdays, months or years from startsOn) or completion (N after it was done), with timeZone and optional endsOn and skippedDates; completing it adds the next occurrence once. Reuse the idempotencyKey only for an exact replay of this create payload.",
      inputSchema: createTaskInput,
      title: "Create task",
    },
    async (input) => apiResult(() => api.createTask(input)),
  );

  server.registerTool(
    "update_task",
    {
      description:
        "Update one loaded Task's executable content or timing. Set workDay to a YYYY-MM-DD day to work on it, separate from dueAt; null clears it. Set recurrence to make it repeat or null to stop repeating; past and already added occurrences stay. On a repeating Task, applyTo decides what the other edits reach: occurrence (the default) changes just this one, and series also changes later ones; use series only when the person asked for that. Only the planner of a shared Task sets workDay or scheduledAt. Lifecycle changes use complete_task, reopen_task, or cancel_task; organization moves use preview_task_move then move_task.",
      inputSchema: updateTaskInput,
      title: "Update task",
    },
    async ({ id: taskId, ...input }) => apiResult(() => api.updateTask(taskId, input)),
  );

  server.registerTool(
    "complete_task",
    {
      description:
        "Complete one loaded Task as an explicit lifecycle transition. To undo completion, call reopen_task; reopening returns lifecycle to open and does not invent a queue state.",
      inputSchema: taskTransitionInput,
      title: "Complete task",
    },
    async ({ id: taskId, ...input }) => apiResult(() => api.completeTask(taskId, input)),
  );

  server.registerTool(
    "assign_task",
    {
      description:
        "Assign one loaded Task in a shared Project to the owner or an active member, or pass assigneeUserId null to unassign. Assigned Tasks reach only the assignee's Today; assigning clears the old assignee's planned time. Read members with list_shared_projects first.",
      inputSchema: z
        .object({
          assigneeUserId: assignTaskInputSchema.shape.assigneeUserId.describe(
            "User ID of the owner or an active member from list_shared_projects, or null to unassign",
          ),
          expectedRevision,
          id,
        })
        .strict(),
      title: "Assign task",
    },
    async ({ id: taskId, ...input }) => apiResult(() => api.assignTask(taskId, input)),
  );

  server.registerTool(
    "reopen_task",
    {
      description:
        "Reopen one loaded completed or cancelled Task. This canonical transition returns lifecycle to open; it does not assign a legacy queue status.",
      inputSchema: taskTransitionInput,
      title: "Reopen task",
    },
    async ({ id: taskId, ...input }) => apiResult(() => api.reopenTask(taskId, input)),
  );

  server.registerTool(
    "cancel_task",
    {
      description:
        "Cancel one loaded Task as an explicit lifecycle outcome. Use reopen_task if the executable action later becomes open again.",
      inputSchema: taskTransitionInput,
      title: "Cancel task",
    },
    async ({ id: taskId, ...input }) => apiResult(() => api.cancelTask(taskId, input)),
  );

  server.registerTool(
    "skip_task_occurrence",
    {
      description:
        "Skip this one occurrence of a loaded repeating Task and add the next one. Returns the skipped Task and next, which is null when the repeat has ended. reopen_task undoes the skip. Use cancel_task to drop a Task without continuing its repeat.",
      inputSchema: taskTransitionInput,
      title: "Skip one occurrence",
    },
    async ({ id: taskId, ...input }) => apiResult(() => api.skipTask(taskId, input)),
  );

  server.registerTool(
    "trash_task",
    {
      description:
        "Move one loaded Task to recoverable Trash. This is destructive host UX behavior, not permanent deletion; use the returned revision with restore_task.",
      inputSchema: taskTransitionInput,
      title: "Move task to Trash",
    },
    async ({ id: taskId, ...input }) => apiResult(() => api.trashTask(taskId, input)),
  );

  server.registerTool(
    "restore_task",
    {
      description:
        "Restore one Task from recoverable Trash using its current deleted revision. Concurrent changes remain structured API conflicts.",
      inputSchema: taskTransitionInput,
      title: "Restore task",
    },
    async ({ id: taskId, ...input }) => apiResult(() => api.restoreTask(taskId, input)),
  );

  server.registerTool(
    "preview_task_move",
    {
      description:
        "Prepare a read-only preview of moving one loaded executable Task to a List and optional Project. The API validates organization and returns exact revisions plus a preview token.",
      inputSchema: previewTaskMoveInput,
      title: "Preview task move",
    },
    async ({ id: taskId, ...input }) => apiResult(() => api.previewTaskMove(taskId, input)),
  );

  server.registerTool(
    "move_task",
    {
      description:
        "Commit a previously previewed Task move using the preview token and current expectedRevision. Re-preview after any structured organization conflict.",
      inputSchema: moveTaskInput,
      title: "Move task",
    },
    async ({ id: taskId, ...input }) => apiResult(() => api.moveTask(taskId, input)),
  );

  server.registerTool(
    "list_task_templates",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "List reusable Projects with their tasks in order. dueInDays counts from the date chosen when the template is used: the day it starts or finishes, by its anchor.",
      inputSchema: z.object({}),
      title: "List Project templates",
    },
    async () => apiResult(async () => ({ templates: await api.listTaskTemplates() })),
  );

  server.registerTool(
    "save_task_template",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Save one of the person's own Projects as a template. It keeps titles, notes, order, estimates and relative due dates. It leaves out completions, assignees, reserved time, repeats, alerts and links. Reuse id only to retry the same save.",
      inputSchema: saveTaskTemplateInputSchema,
      title: "Save Project template",
    },
    async (input) => apiResult(() => api.saveTaskTemplate(input)),
  );

  server.registerTool(
    "update_task_template",
    {
      annotations: { openWorldHint: false },
      description:
        "Change a template's name, notes or whole task list, or delete it with deleted: true and bring it back with deleted: false. Only later copies change.",
      inputSchema: updateTaskTemplateInputSchema.extend({ id }),
      title: "Update Project template",
    },
    async ({ id: templateId, ...input }) =>
      apiResult(() => api.updateTaskTemplate(templateId, input)),
  );

  server.registerTool(
    "use_task_template",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Create one new Project with its own tasks from a template. First tell the person the List and the dates, worked out from date and each dueInDays. Reuse id only to retry the same copy; keep it for undo_task_template_copy.",
      inputSchema: copyTaskTemplateInputSchema.extend({ templateId: id }),
      title: "Use Project template",
    },
    async ({ templateId, ...input }) => apiResult(() => api.copyTaskTemplate(templateId, input)),
  );

  server.registerTool(
    "undo_task_template_copy",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Undo one use of a template by its copy id. Untouched tasks go to Trash. Tasks the person changed or added stay, with their Project, and keptTasks says how many.",
      inputSchema: z.object({ id }),
      title: "Undo Project template copy",
    },
    async ({ id: copyId }) => apiResult(() => api.undoTaskTemplateCopy(copyId)),
  );

  server.registerTool(
    "list_goals",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "List the user's goals with their measure, progress, dates, priority and links to parent goals, projects, tasks, habits, motives and Finance goals. linksComplete is false when this token cannot read every kind of link. Habit progress comes from list_habits and money from list_finance_goals.",
      inputSchema: z.object({}),
      title: "List goals",
    },
    async () => apiResult(() => api.listGoals()),
  );

  server.registerTool(
    "create_goal",
    {
      annotations: { openWorldHint: false },
      description:
        "Create a goal from what the person wants to change, not a task list. Add a measure only when they gave a target; a goal without one is fine. Choose an id and send the same one on a retry, so the goal is never created twice.",
      inputSchema: createGoalInputSchema,
      title: "Create goal",
    },
    async (input) => apiResult(() => api.createGoal(input)),
  );

  server.registerTool(
    "update_goal",
    {
      annotations: { openWorldHint: false },
      description:
        "Update a goal using expectedUpdatedAt from the reviewed list_goals result. A measured goal's progress follows its measure, so send the whole measure with a new current amount instead of progress. Never change a target the person did not ask to change.",
      inputSchema: reviewedGoalChangesSchema.extend({ id }),
      title: "Update goal",
    },
    async ({ id: goalId, ...input }) => apiResult(() => api.updateGoal(goalId, input)),
  );

  server.registerTool(
    "link_goal",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description:
        "Connect a goal to a parent goal, project, task, habit, motive or Finance goal. A new parent replaces the old one. Needs read access to the linked record; linking never changes it.",
      inputSchema: goalLinkInputSchema.extend({ id }),
      title: "Link goal",
    },
    async ({ id: goalId, ...link }) => apiResult(() => api.linkGoal(goalId, link)),
  );

  server.registerTool(
    "unlink_goal",
    {
      annotations: { idempotentHint: true, openWorldHint: false },
      description: "Disconnect one record from a goal. The record itself does not change.",
      inputSchema: goalLinkInputSchema.extend({ id }),
      title: "Unlink goal",
    },
    async ({ id: goalId, ...link }) => apiResult(() => api.unlinkGoal(goalId, link)),
  );

  server.registerTool(
    "list_motives",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description: "List active and paused motives that may guide planning recommendations.",
      inputSchema: z.object({}),
      title: "List motives",
    },
    async () => apiResult(() => api.listMotives()),
  );

  server.registerTool(
    "create_motive",
    {
      annotations: { openWorldHint: false },
      description: "Store a value, reason, or identity statement as durable decision context.",
      inputSchema: z.object({
        detail: z.string().max(10_000).nullable().default(null),
        title: z.string().min(1).max(240),
      }),
      title: "Create motive",
    },
    async (input) => apiResult(() => api.createMotive(input)),
  );
}
