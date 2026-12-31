import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  type AccessScope,
  calendarHostScopes,
  coordinatorHostScopes,
  finishAgentRunSchema,
  finishAgentSetupSchema,
  type HostedAgentKey,
  hostedAgentKeys,
  isCalendarHostScopeSet,
  isCoordinatorHostScopeSet,
  isTasksHostScopeSet,
  loadWorkspaceAgentInstructionsSchema,
  managedMailHostScopes,
  notesHostScopes,
  postAgentMessageSchema,
  processWorkspaceChatSchema,
  readAgentSetupSchema,
  registerWorkspaceAgentHostSchema,
  startAgentRunSchema,
  tasksHostScopes,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

const hostScopes: Record<HostedAgentKey, readonly AccessScope[]> = {
  mail: managedMailHostScopes,
  tasks: tasksHostScopes,
  calendar: calendarHostScopes,
  notes: notesHostScopes,
  coordinator: coordinatorHostScopes,
};

/**
 * One connection can host every agent its permissions cover. A connection made for a single agent
 * still names only that one, so a payload cannot switch hosts.
 */
export function hostableAgents(scopes: ReadonlySet<AccessScope>): HostedAgentKey[] {
  const held = [...scopes];
  if (isCoordinatorHostScopeSet(held)) return ["coordinator"];
  if (isCalendarHostScopeSet(held)) return ["calendar"];
  if (isTasksHostScopeSet(held)) return ["tasks"];
  return hostedAgentKeys.filter((agent) => hostScopes[agent].every((scope) => scopes.has(scope)));
}

export function registerWorkspaceAgentTools(
  server: McpServer,
  api: PersonalOsApiClient,
  scopes: ReadonlySet<AccessScope>,
) {
  server.registerTool(
    "get_agent_setup",
    {
      title: "Get what it takes to turn on a nohmi agent",
      description:
        "Start here when the person asks to turn on, move or reschedule nohmi's Mail, Tasks, Calendar, Notes or Coordinator agent. Returns a plan for each agent they turned on in nohmi (or the one you name): the scheduled task's name, times, time zone and entire prompt, any scheduled task to update instead of adding another, and the steps to follow. Reading it changes nothing.",
      inputSchema: readAgentSetupSchema,
    },
    async (input) => apiResult(() => api.getAgentSetupPlans(input)),
  );
  server.registerTool(
    "finish_agent_setup",
    {
      title: "Say an agent's scheduled task exists",
      description:
        "Turns the agent on in nohmi. Call it only after this app has really created or updated the scheduled task from get_agent_setup. Pass the task's own ID if this app shows one. Repeating it is safe. It adds no permission.",
      inputSchema: finishAgentSetupSchema,
    },
    async (input) => apiResult(() => api.finishAgentSetup(input)),
  );
  server.registerTool(
    "start_agent_run",
    {
      title: "Start a run of a nohmi agent",
      description:
        "Call first in every run of nohmi's Mail, Tasks, Calendar, Notes or Coordinator agent. Returns the current instructions to follow, the runId, the host values its tools ask for, and since: the moment to read from so nothing is missed. If state is off, follow the instructions and stop.",
      inputSchema: startAgentRunSchema,
    },
    async (input) => apiResult(() => api.startAgentRun(input)),
  );
  server.registerTool(
    "finish_agent_run",
    {
      title: "Finish a run of a nohmi agent",
      description:
        "Call last in every run with the runId, its outcome (changed, nothing or failed) and one plain sentence for the person. Only a finished run moves the next one's since forward, so report failed when something couldn't be read or completed. The person sees the sentence on the agent's page; it sends no notification.",
      inputSchema: finishAgentRunSchema,
    },
    async (input) => apiResult(() => api.finishAgentRun(input)),
  );
  server.registerTool(
    "post_agent_message",
    {
      title: "Ask or tell the person something in an agent's channel",
      description:
        "Post as the Mail, Tasks or Calendar agent in its own channel, such as a yes/no question its instructions tell it to ask. Use a stable key for what it is about; the same key never posts twice. Quiet: it sends no notification. The person's answer arrives through process_workspace_chat. At most ten a day.",
      inputSchema: postAgentMessageSchema,
    },
    async (input) => apiResult(() => api.postAgentMessage(input)),
  );

  // Notes is only turned on by name, so the older tools that need IDs leave it out.
  const [first, ...rest] = hostableAgents(scopes).filter((agent) => agent !== "notes");
  if (!first) return;
  const workspace = z.enum([first, ...rest]);
  const own = [first, ...rest].filter((agent) => agent !== "coordinator");
  const [codex, claude] = registerWorkspaceAgentHostSchema.options;
  server.registerTool(
    "register_workspace_agent",
    {
      title: "Register a nohmi agent by its schedule",
      description:
        "Prefer get_agent_setup, which needs no IDs. This registers an external automation you already created, with its actual ID and cadence (Codex: an interval; Claude: its local times and time zone), and returns the bootstrap to save as its prompt. Registration grants no new authority.",
      inputSchema: z.discriminatedUnion("hostSurface", [
        codex.extend({ workspace }),
        claude.extend({ workspace }),
      ]),
    },
    async ({ workspace: agent, ...input }) =>
      apiResult(() => {
        if (agent === "coordinator") return api.registerCoordinatorHost(input);
        if (agent === "calendar") return api.registerCalendarAgent(input);
        if (agent === "tasks") return api.registerTasksAgent(input);
        return api.registerManagedMailHost(input);
      }),
  );
  server.registerTool(
    "load_workspace_instructions",
    {
      title: "Load a nohmi agent's current instructions",
      description:
        "For an agent registered with register_workspace_agent: at each actual invocation load its current instructions on the original connection. Records the invocation and the observed or projected next scheduled time. Agents set up with get_agent_setup use start_agent_run instead.",
      inputSchema: loadWorkspaceAgentInstructionsSchema.extend({ workspace }),
    },
    async ({ workspace: agent, ...input }) =>
      apiResult((): Promise<unknown> => {
        if (agent === "coordinator") return api.loadCoordinatorInstructions(input);
        if (agent === "calendar") return api.loadCalendarAgentInstructions(input);
        if (agent === "tasks") return api.loadTasksAgentInstructions(input);
        return api.loadManagedMailHostInstructions(input);
      }),
  );
  server.registerTool(
    "process_workspace_chat",
    {
      title: "Read or answer a workspace channel",
      description: `Read waiting messages in your workspace's channel using its registered host, optionally waiting up to 10 seconds in an active subscription listener. Pass the workspace whose agent you are running (${own.join(", ")}); a host answers only its own channel. To reply, pass the returned deliveryId, exact message ID and answer before the two-minute delivery expires. The reply speaks as the workspace's agent and is labelled with the run that answered. Repeating an identical reply is safe.`,
      inputSchema: processWorkspaceChatSchema,
    },
    async (input) => apiResult(() => api.workspaceChatTurn(input)),
  );
}
