import type { Database } from "@personal-os/database";
import { notesHostScopes } from "@personal-os/domain";
import {
  createWorkspaceAgentHostService,
  type WorkspaceAgentHostConfig,
} from "../agents/workspace-agent-host-service.js";
import {
  NOTES_AGENT_INSTRUCTION_VERSION,
  notesAgentInstallInstructions,
  notesAgentWorkflow,
} from "./agent-instructions.js";

/** Notes' entry on the shared agent host. It has no channel: it asks with cards in Notes. */
export const notesAgentHostConfig: WorkspaceAgentHostConfig = {
  key: "notes",
  workspace: null,
  scopes: notesHostScopes,
  noun: "Notes",
  label: "Notes agent",
  accessMessage: "Use the original connected agent with Notes read and write.",
  lockPrefix: "notes-agent",
  audit: { host: "notes_host", run: "notes_run", prefix: "notes.host" },
  instructionVersion: NOTES_AGENT_INSTRUCTION_VERSION,
  installInstructions: notesAgentInstallInstructions,
  bootstrap: () =>
    "At the beginning of each run call start_agent_run with agent notes and follow the instructions it returns. If it fails, stop and say so; never work from memory.",
  instructions: () => notesAgentWorkflow,
};

export const createNotesAgentHostService = (db: Database, now: () => Date) =>
  createWorkspaceAgentHostService(db, now, notesAgentHostConfig);
