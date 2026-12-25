import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  changeMailViewSchema,
  createManagedMailListSchema,
  idSchema,
  loadManagedMailHostSchema,
  publishMailStatusSchema,
  registerManagedMailHostSchema,
  updateManagedMailListSchema,
  upsertManagedMailDecisionSchema,
  workspaceChatTurnSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

const decisionFields = upsertManagedMailDecisionSchema.shape;
/** The decision input without defaults, so a revision can tell a value left out from a reset one. */
const managedMailDecisionInput = upsertManagedMailDecisionSchema.extend({
  consequential: decisionFields.consequential.unwrap().optional(),
  deadlineAt: decisionFields.deadlineAt.unwrap().optional(),
  expectedReplyAt: decisionFields.expectedReplyAt.unwrap().optional(),
  threadId: idSchema,
  urgency: decisionFields.urgency.unwrap().optional(),
});

export function registerManagedMailTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "get_saved_mail_views",
    {
      title: "Get saved Mail views",
      description:
        "Read every saved search whose inboxes are all available, with the shared revision for edits. Requires mail:read.",
      inputSchema: z.strictObject({}),
    },
    async () => apiResult(() => api.getSavedMailViews()),
  );
  server.registerTool(
    "change_mail_view",
    {
      title: "Change a saved Mail view",
      description:
        "Use the latest revision from get_saved_mail_views. Supply exactly one of view (new UUID to create or existing ID to replace) or removeId. Use connected inbox IDs from get_mail_setup_context. Changes a local search only. Reload after a conflict. Requires mail:read and mail:write.",
      inputSchema: z
        .strictObject({
          expectedRevision: changeMailViewSchema.options[0].shape.expectedRevision,
          view: changeMailViewSchema.options[0].shape.view.optional(),
          removeId: changeMailViewSchema.options[1].shape.removeId.optional(),
        })
        .refine((input) => !!input.view !== !!input.removeId, "Supply either view or removeId."),
    },
    async (input) => apiResult(() => api.changeMailView(changeMailViewSchema.parse(input))),
  );
  server.registerTool(
    "list_mail_inbox_statuses",
    {
      title: "List inbox summaries",
      description:
        "Read the owner's previous inbox summaries. Pass nextBefore to read earlier summaries.",
      inputSchema: { before: z.iso.datetime().optional() },
    },
    async ({ before }) => apiResult(() => api.listMailInboxStatuses(before)),
  );
  server.registerTool(
    "process_mail_chat",
    {
      title: "Read or answer Mail chat",
      description:
        "Alias of process_workspace_chat with workspace mail, kept for existing Mail hosts. Read waiting messages (optionally wait up to 10 seconds in an active subscription listener) in this Mail channel using its registered host. To reply, pass the returned deliveryId, exact message ID, and answer before the two-minute delivery expires. Repeating an identical reply is safe.",
      inputSchema: workspaceChatTurnSchema,
    },
    async (input) => apiResult(() => api.workspaceChatTurn({ workspace: "mail", ...input })),
  );
  server.registerTool(
    "publish_mail_inbox_status",
    {
      title: "Publish inbox status",
      description:
        "Write the owner a short inbox-wide update from the current review. At most once per hour. Pass latestStatus.writtenAt from get_managed_mail_state, or null for the first update.",
      inputSchema: publishMailStatusSchema,
    },
    async (input) => apiResult(() => api.publishMailInboxStatus(input)),
  );
  server.registerTool(
    "get_managed_mail_state",
    {
      title: "Get managed Mail state",
      description:
        "Read Mail goals, preset, custom instructions, lists and their exact message memberships, decisions, reply choices and suggested preference changes.",
      inputSchema: {},
    },
    async () => apiResult(() => api.getManagedMailState()),
  );
  server.registerTool(
    "get_managed_mail_host_setup",
    {
      title: "Get Manage Mail host setup",
      description:
        "Read host installation instructions, registered external schedules and last observed invocations.",
      inputSchema: {},
    },
    async () => apiResult(() => api.getManagedMailHostSetup()),
  );
  server.registerTool(
    "register_managed_mail_host",
    {
      title: "Register Manage Mail host",
      description:
        "Register the calling Mail connection's actual external automation ID and existing cadence. Returns the server-issued bootstrap. Registration grants no Mail execution or sending authority.",
      inputSchema: registerManagedMailHostSchema,
    },
    async (input) => apiResult(() => api.registerManagedMailHost(input)),
  );
  server.registerTool(
    "load_mail_host_instructions",
    {
      title: "Load current Manage Mail instructions",
      description:
        "At each actual invocation load the current workflow on the original connection. Records the invocation and observed or projected next scheduled time.",
      inputSchema: loadManagedMailHostSchema,
    },
    async (input) => apiResult(() => api.loadManagedMailHostInstructions(input)),
  );
  server.registerTool(
    "create_managed_mail_list",
    {
      title: "Create a managed Mail list",
      description:
        "Create an owner-scoped list with a purpose, retention and enabled state. List membership is independent of provider mailboxes.",
      inputSchema: createManagedMailListSchema.omit({ agentManaged: true }),
    },
    async (input) => apiResult(() => api.createManagedMailList(input)),
  );
  server.registerTool(
    "update_managed_mail_list",
    {
      title: "Update a managed Mail list",
      description:
        "Update the title and filing instructions of an agent-managed custom list. Only its owner can change management, retention or enablement.",
      inputSchema: updateManagedMailListSchema
        .pick({ title: true, description: true })
        .extend({ listId: idSchema }),
    },
    async ({ listId, ...input }) => apiResult(() => api.updateManagedMailList(listId, input)),
  );
  server.registerTool(
    "add_managed_mail_list_message",
    {
      title: "File a message in a managed Mail list",
      description:
        "Add one exact source message to a list that allows agent management. Matching membership is safe to retry.",
      inputSchema: { listId: idSchema, messageId: idSchema },
    },
    async ({ listId, messageId }) =>
      apiResult(() => api.addManagedMailListMessage(listId, messageId)),
  );
  server.registerTool(
    "get_managed_mail_decision",
    {
      title: "Get managed Mail decision",
      description:
        "Read the exact saved decision for one owned thread, including hidden items, state and current version.",
      inputSchema: { threadId: idSchema },
    },
    async ({ threadId }) => apiResult(() => api.getManagedMailDecision(threadId)),
  );
  server.registerTool(
    "remove_managed_mail_list_message",
    {
      title: "Remove managed Mail list membership",
      description:
        "Remove one exact message from an agent-managed list after its classification changes. Provider mail is unaffected.",
      inputSchema: { listId: idSchema, messageId: idSchema },
    },
    async ({ listId, messageId }) =>
      apiResult(() => api.removeManagedMailListMessage(listId, messageId)),
  );
  server.registerTool(
    "put_managed_mail_decision",
    {
      title: "Prepare a managed Mail decision",
      description:
        "Prepare or revise one evidence-backed decision from an owned thread and its exact source revision. Use expectedVersion 0 for creation. A revision of an open or snoozed decision keeps the saved urgency, deadlineAt, consequential and expectedReplyAt you leave out; send null to clear a date. A new decision, or one that follows a resolved or dismissed one, starts as digest, not consequential and without dates. Ordered reply segments support editable details, dates and times. Does not send mail.",
      inputSchema: managedMailDecisionInput,
    },
    async ({ threadId, ...input }) =>
      apiResult(async () => {
        // The API replaces the whole decision, so a revision carries over what it leaves out. One
        // that was answered or dismissed is over: a new message there starts without its dates.
        const saved = input.expectedVersion > 0 ? await api.getManagedMailDecision(threadId) : null;
        const kept =
          (saved?.state === "open" || saved?.state === "snoozed") &&
          saved.obligationKey === (input.obligationKey ?? input.category)
            ? saved
            : null;
        return api.putManagedMailDecision(threadId, {
          ...input,
          consequential: input.consequential ?? kept?.consequential ?? false,
          deadlineAt:
            input.deadlineAt === undefined ? (kept?.deadlineAt ?? null) : input.deadlineAt,
          expectedReplyAt:
            input.expectedReplyAt === undefined
              ? (kept?.expectedReplyAt ?? null)
              : input.expectedReplyAt,
          urgency: input.urgency ?? kept?.urgency ?? "digest",
        });
      }),
  );
}
