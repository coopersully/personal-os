import type { Database } from "@personal-os/database";
import { managedMailHostScopes } from "@personal-os/domain";
import { recordMailDiscussion } from "./mail-chat-context.js";
import {
  MAIL_HOST_INSTRUCTION_VERSION,
  managedMailBootstrap,
  managedMailInstallInstructions,
  managedMailWorkflow,
} from "./mail-host-instructions.js";
import {
  createWorkspaceAgentHostService,
  type WorkspaceAgentHostConfig,
} from "./workspace-agent-host-service.js";

/** Mail's entry on the shared workspace agent host. Mail owns only these values. */
export const mailAgentHostConfig: WorkspaceAgentHostConfig = {
  key: "mail",
  workspace: "mail",
  scopes: managedMailHostScopes,
  noun: "Mail",
  label: "Mail agent",
  // Registrations made before the rename carry the retired "Manage Mail" label.
  retiredLabels: ["Manage Mail"],
  accessMessage: "Use the original connected agent with Mail read and write access.",
  lockPrefix: "managed-mail",
  audit: { host: "mail_host", run: "mail_maintenance_run", prefix: "mail.host" },
  instructionVersion: MAIL_HOST_INSTRUCTION_VERSION,
  installInstructions: managedMailInstallInstructions,
  bootstrap: managedMailBootstrap,
  instructions: (host) =>
    `For this invocation pass host ${JSON.stringify(host)} to maintain_mail.\n\n${managedMailWorkflow}`,
  onChatSent: recordMailDiscussion,
};

export function createManagedMailHostService(db: Database, now: () => Date) {
  return createWorkspaceAgentHostService(db, now, mailAgentHostConfig);
}
