import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  createManagedMailListSchema,
  idSchema,
  loadManagedMailHostSchema,
  loadWorkspaceAgentInstructionsSchema,
  publishMailStatusSchema,
  registerManagedMailHostSchema,
  registerWorkspaceAgentHostSchema,
  updateManagedMailListSchema,
  upsertManagedMailDecisionSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

export function registerManagedMailTools(server: McpServer, api: PersonalOsApiClient) {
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
        "Read waiting messages (optionally wait up to 10 seconds in an active subscription listener) in this Mail channel using its registered host. To reply, pass the returned deliveryId, exact message ID, and answer before the two-minute delivery expires. Repeating an identical reply is safe.",
      inputSchema: {
        scheduleId: idSchema,
        expectedVersion: z.int().positive(),
        waitSeconds: z.int().min(0).max(10).optional(),
        reply: z
          .object({
            deliveryId: idSchema,
            messageId: idSchema,
            text: z.string().trim().min(1).max(4000),
          })
          .optional(),
      },
    },
    async (input) => apiResult(() => api.mailChatTurn(input)),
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
  const mail = { workspace: z.literal("mail") };
  const [desktop, routine] = registerWorkspaceAgentHostSchema.options;
  server.registerTool(
    "register_workspace_agent",
    {
      title: "Register a workspace agent",
      description:
        "Register an existing Mail automation on the calling connection. Pass workspace mail, the actual external automation ID and its cadence. Returns the bootstrap without granting execution or sending authority.",
      inputSchema: z.discriminatedUnion("hostSurface", [
        desktop.extend(mail),
        routine.extend(mail),
      ]),
    },
    async ({ workspace: _workspace, ...input }) =>
      apiResult(() => api.registerManagedMailHost(input)),
  );
  server.registerTool(
    "load_workspace_instructions",
    {
      title: "Load workspace agent instructions",
      description:
        "Pass workspace mail on the original connection to load the current workflow and record this invocation and its next scheduled time.",
      inputSchema: loadWorkspaceAgentInstructionsSchema.extend(mail),
    },
    async ({ workspace: _workspace, ...input }) =>
      apiResult(() => api.loadManagedMailHostInstructions(input)),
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
        "Prepare or revise one evidence-backed decision from an owned thread and its exact source revision. Use expectedVersion 0 for creation. Ordered reply segments support editable details, dates and times. Does not send mail.",
      inputSchema: upsertManagedMailDecisionSchema.safeExtend({ threadId: idSchema }),
    },
    async ({ threadId, ...input }) => apiResult(() => api.putManagedMailDecision(threadId, input)),
  );
}
