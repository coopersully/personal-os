import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  type AccessScope,
  isCalendarHostScopeSet,
  isCoordinatorHostScopeSet,
  isTasksHostScopeSet,
  loadWorkspaceAgentInstructionsSchema,
  processWorkspaceChatSchema,
  registerManagedMailHostSchema,
  registerWorkspaceAgentHostSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

/** Select the adapter from the authenticated grant. A payload cannot switch hosts. */
export function registerWorkspaceAgentTools(
  server: McpServer,
  api: PersonalOsApiClient,
  scopes: ReadonlySet<AccessScope>,
) {
  const coordinator = isCoordinatorHostScopeSet([...scopes]);
  const calendar = !coordinator && isCalendarHostScopeSet([...scopes]);
  const tasks = !coordinator && !calendar && isTasksHostScopeSet([...scopes]);
  const hourly = coordinator || calendar || tasks;
  const own = calendar ? "calendar" : tasks ? "tasks" : "mail";
  const workspace = z.literal(coordinator ? "coordinator" : own);
  const [codex, claude] = (
    hourly ? registerWorkspaceAgentHostSchema : registerManagedMailHostSchema
  ).options;
  const registerSchema = z.discriminatedUnion("hostSurface", [
    codex.extend({ workspace }),
    claude.extend({ workspace }),
  ]);
  server.registerTool(
    "register_workspace_agent",
    {
      title: "Register a nohmi agent",
      description: coordinator
        ? "Register the hourly coordinator on this exact connection. Pass workspace coordinator and the actual automation ID and cadence. Save the returned bootstrap as its prompt. Registration grants no new authority."
        : calendar
          ? "Register the hourly Calendar agent on this exact connection. Pass workspace calendar and the actual automation ID and cadence (Codex: 60-minute interval; Claude: 24 local times). Save the returned bootstrap as its prompt. Registration grants no new authority."
          : tasks
            ? "Register the hourly Tasks agent on this exact connection. Pass workspace tasks and the actual automation ID and cadence (Codex: 60-minute interval; Claude: 24 local times). Save the returned bootstrap as its prompt. Registration grants no new authority."
            : "Register an existing Mail automation on the calling connection. Pass workspace mail, the actual external automation ID and its cadence. Returns the bootstrap without granting execution or sending authority.",
      inputSchema: registerSchema,
    },
    async ({ workspace: _workspace, ...input }) =>
      coordinator
        ? apiResult(() => api.registerCoordinatorHost(input))
        : calendar
          ? apiResult(() => api.registerCalendarAgent(input))
          : tasks
            ? apiResult(() => api.registerTasksAgent(input))
            : apiResult(() => api.registerManagedMailHost(input)),
  );
  server.registerTool(
    "load_workspace_instructions",
    {
      title: "Load a nohmi agent's current instructions",
      description:
        "At each actual invocation load the agent's current instructions on the original connection. Records the invocation and the observed or projected next scheduled time.",
      inputSchema: loadWorkspaceAgentInstructionsSchema.extend({ workspace }),
    },
    async ({ workspace: _workspace, ...input }) =>
      coordinator
        ? apiResult(() => api.loadCoordinatorInstructions(input))
        : calendar
          ? apiResult(() => api.loadCalendarAgentInstructions(input))
          : tasks
            ? apiResult(() => api.loadTasksAgentInstructions(input))
            : apiResult(() => api.loadManagedMailHostInstructions(input)),
  );
  server.registerTool(
    "process_workspace_chat",
    {
      title: "Read or answer a workspace channel",
      description: `Read waiting messages in your workspace's channel using its registered host, optionally waiting up to 10 seconds in an active subscription listener. Pass your own workspace (${own}); a host answers only its own channel. To reply, pass the returned deliveryId, exact message ID and answer before the two-minute delivery expires. The reply speaks as the workspace's agent and is labelled with the run that answered. Repeating an identical reply is safe.`,
      inputSchema: processWorkspaceChatSchema,
    },
    async (input) => apiResult(() => api.workspaceChatTurn(input)),
  );
}
