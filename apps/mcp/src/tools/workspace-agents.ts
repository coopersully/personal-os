import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  type AccessScope,
  isCoordinatorHostScopeSet,
  loadWorkspaceAgentInstructionsSchema,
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
  const workspace = z.literal(coordinator ? "coordinator" : "mail");
  const [codex, claude] = (
    coordinator ? registerWorkspaceAgentHostSchema : registerManagedMailHostSchema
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
        : "Register an existing Mail automation on the calling connection. Pass workspace mail, the actual external automation ID and its cadence. Returns the bootstrap without granting execution or sending authority.",
      inputSchema: registerSchema,
    },
    async ({ workspace: _workspace, ...input }) =>
      coordinator
        ? apiResult(() => api.registerCoordinatorHost(input))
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
        : apiResult(() => api.loadManagedMailHostInstructions(input)),
  );
}
