import type { Database } from "@personal-os/database";
import { coordinatorHostScopes, specialistWorkspaceSchema } from "@personal-os/domain";
import {
  COORDINATOR_INSTRUCTION_VERSION,
  coordinatorBootstrap,
  coordinatorInstallInstructions,
  coordinatorWorkflow,
} from "./coordinator-instructions.js";
import {
  createWorkspaceAgentHostService,
  type WorkspaceAgentHostConfig,
} from "./workspace-agent-host-service.js";
import { workspaceChat } from "./workspace-chat.js";

/** The coordinator's entry on the shared agent host. Its chat is the main Agent Chat. */
export const coordinatorHostConfig: WorkspaceAgentHostConfig = {
  key: "coordinator",
  workspace: null,
  scopes: coordinatorHostScopes,
  noun: "nohmi",
  label: "nohmi",
  accessMessage: "Use the original connected agent with the coordinator’s Today and read access.",
  lockPrefix: "coordinator",
  audit: { host: "coordinator_host", run: "coordinator_run", prefix: "coordinator.host" },
  instructionVersion: COORDINATOR_INSTRUCTION_VERSION,
  installInstructions: coordinatorInstallInstructions,
  bootstrap: coordinatorBootstrap,
  instructions: () => coordinatorWorkflow,
  // Read the shared projection without claiming deliveries. Content stays outside the prompt.
  readChannels: async (tx, userId) => {
    const channels = [];
    // The transaction shares a single PostgreSQL client.
    for (const workspace of specialistWorkspaceSchema.options) {
      channels.push({
        workspace,
        messages: (await workspaceChat(tx, userId, workspace).recent()).map(
          ({ id, authorKind, author, answeredBy, text }) => ({
            id,
            authorKind,
            // Keep who answered so the coordinator reads the same attribution the person sees.
            ...(author === undefined ? {} : { author, answeredBy: answeredBy ?? null }),
            text: text.slice(0, 500),
            truncated: text.length > 500,
          }),
        ),
      });
    }
    return channels;
  },
};

export function createCoordinatorHostService(db: Database, now: () => Date) {
  return createWorkspaceAgentHostService(db, now, coordinatorHostConfig);
}
