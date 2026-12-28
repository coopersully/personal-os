import {
  type AccessScope,
  type SpecialistWorkspace,
  specialistWorkspaceSchema,
  type WorkspaceChatTurn,
  workspaceChatTurnSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import type { createWorkspaceAgentHostService } from "../agents/workspace-agent-host-service.js";
import { missingScope } from "../auth/google-agent-access.js";
import { AppError } from "../errors.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireScope } from "./support.js";

type ChannelHost = {
  hosts: Pick<ReturnType<typeof createWorkspaceAgentHostService>, "hostChat">;
  /** Route scope checked before the host's own exact-grant check. */
  scope: AccessScope;
};
/** Workspaces whose agent answers its channel through the shared turn. */
export type WorkspaceChannelHosts = Partial<Record<SpecialistWorkspace, ChannelHost>>;

async function turn(c: Context<AppEnv>, channel: ChannelHost, input: WorkspaceChatTurn) {
  if (!c.get("principal").scopes.has(channel.scope))
    throw missingScope(c.get("principal"), channel.scope);
  c.header("Cache-Control", "no-store");
  return c.json(
    await channel.hosts.hostChat(
      c.get("principal"),
      input,
      input.reply,
      input.waitSeconds,
      c.req.raw.signal,
    ),
  );
}

/**
 * One turn for every workspace channel: claim pending messages once, or answer one as the
 * workspace's agent. A host answers only its own workspace's channel; the host service checks
 * the exact grant and registration, so naming another workspace never reaches that channel.
 */
export function registerWorkspaceAgentChatRoutes(
  app: Hono<AppEnv>,
  channels: WorkspaceChannelHosts,
) {
  app.post("/v1/workspaces/:workspace/chat/turn", async (c) => {
    const workspace = specialistWorkspaceSchema.safeParse(c.req.param("workspace"));
    const channel = workspace.success ? channels[workspace.data] : undefined;
    if (!channel)
      throw new AppError(
        "not_found",
        `The ${workspace.data ?? "requested"} agent doesn’t answer a channel through this turn.`,
      );
    return turn(c, channel, await parseBody(c, workspaceChatTurnSchema));
  });
  // Mail hosts registered before the shared turn keep calling this path.
  const mail = channels.mail;
  if (mail)
    app.post("/v1/mail/chat/turn", requireScope(mail.scope), async (c) =>
      turn(c, mail, await parseBody(c, workspaceChatTurnSchema)),
    );
}
