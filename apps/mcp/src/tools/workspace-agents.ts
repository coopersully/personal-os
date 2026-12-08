import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  loadWorkspaceAgentInstructionsSchema,
  registerWorkspaceAgentHostSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

/**
 * Generic registration and instruction loading for nohmi's agents. The coordinator is the first
 * agent served here; workspace agents join as their slices land (docs/specs/workspace-agents.md).
 */
const workspace = z.literal("coordinator");
const [codex, claude] = registerWorkspaceAgentHostSchema.options;
const registerSchema = z.discriminatedUnion("hostSurface", [
  codex.extend({ workspace }),
  claude.extend({ workspace }),
]);

export function registerWorkspaceAgentTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "register_workspace_agent",
    {
      title: "Register a nohmi agent",
      description:
        "Register the calling connection's actual external automation ID and cadence as a nohmi agent. Workspace coordinator is nohmi itself: it ranks Today and passes requests to workspace agents. Returns the server-issued bootstrap to save as the automation's prompt. Registration grants no new authority.",
      inputSchema: registerSchema,
    },
    async ({ workspace: _workspace, ...input }) =>
      apiResult(() => api.registerCoordinatorHost(input)),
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
      apiResult(() => api.loadCoordinatorInstructions(input)),
  );
}
