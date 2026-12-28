import { idSchema } from "@personal-os/domain";
import type { Hono } from "hono";
import { z } from "zod";
import { AppError } from "../errors.js";
import type { createLocalManagerDemo } from "../qa/local-manager-demo.js";
import type { createTextingAgentService } from "../texting/agent-service.js";
import type { createTextingService } from "../texting/service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireFeatureAccess, requireHuman } from "./support.js";

const conversationQuery = z
  .object({
    before: idSchema.optional(),
    workspace: z.literal("mail").optional(),
    timeZone: z
      .string()
      .max(100)
      .default("UTC")
      .refine((zone) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: zone });
          return true;
        } catch {
          return false;
        }
      }, "Choose a valid timezone."),
  })
  .strict();

export function registerManagerConversationRoutes(
  app: Hono<AppEnv>,
  services: {
    texting: Pick<ReturnType<typeof createTextingService>, "conversation">;
    agent: Pick<ReturnType<typeof createTextingAgentService>, "status" | "postMessage">;
    mail: Pick<
      ReturnType<typeof import("../mail/host-service.js").createManagedMailHostService>,
      "chatHistory" | "sendChat"
    >;
    local?: ReturnType<typeof createLocalManagerDemo>;
  },
) {
  const { texting, agent, local } = services;
  app.use("/v1/manager/*", requireHuman, requireFeatureAccess("texting"), async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.get("/v1/manager/conversation", async (c) => {
    const principal = c.get("principal");
    const query = conversationQuery.parse(c.req.query());
    if (query.workspace) {
      if (!principal.scopes.has("mail:read"))
        throw new AppError("forbidden", "Mail access is required.");
      return c.json(await services.mail.chatHistory(principal.userId, query.before));
    }
    const demo = local ? await local.available(principal.userId) : false;
    const status = demo ? null : await agent.status(principal);
    const ready = demo || status?.chatReady === true;
    const beforeCursor = query.before;
    const page = ready
      ? await texting.conversation(principal, query.timeZone, {
          limit: 60,
          ...(beforeCursor ? { beforeCursor } : {}),
        })
      : null;
    const messages = page?.messages ?? [];
    return c.json({
      ...(ready && status?.nextCheckAt ? { nextCheckAt: status.nextCheckAt } : {}),
      ready,
      local: demo,
      thinking: demo
        ? messages.some((m) => m.direction === "outbound" && m.status === "sending")
        : (status?.runs.some((run) => run.state === "running") ?? false),
      queued: demo
        ? messages.filter((m) => m.direction === "outbound" && m.status === "queued").length
        : (status?.pendingCount ?? 0),
      messages: demo ? messages.filter((m) => m.text.length > 0) : messages,
      before: page?.hasEarlierMessages ? page.earlierCursor : null,
    });
  });
  app.post("/v1/manager/conversation/messages", async (c) => {
    const principal = c.get("principal");
    const input = await parseBody(
      c,
      z.object({
        id: idSchema,
        text: z.string().trim().min(1).max(1600),
        recordOnly: z.boolean().optional(),
        workspace: z.literal("mail").optional(),
      }),
    );
    if (input.workspace) {
      if (!principal.scopes.has("mail:read"))
        throw new AppError("forbidden", "Mail access is required.");
      return c.json(await services.mail.sendChat(principal.userId, input.id, input.text), 201);
    }
    return c.json(
      local && (await local.available(principal.userId))
        ? await local.post(
            principal.userId,
            input.id,
            input.text,
            input.recordOnly,
            input.workspace,
          )
        : await agent.postMessage(principal, input, input.recordOnly),
      201,
    );
  });
  if (!local) return;
  app.post("/v1/manager/local-host/claim", async (c) => {
    local.authorizeHost(c.req.header("x-nohmi-local-host"));
    return c.json({ claim: await local.claim(c.get("principal").userId) });
  });
  app.post("/v1/manager/local-host/finish", async (c) => {
    local.authorizeHost(c.req.header("x-nohmi-local-host"));
    const result = await parseBody(
      c,
      z.object({
        id: idSchema,
        lease: z.iso.datetime(),
        answer: z.string().trim().min(1).max(12000).nullable(),
      }),
    );
    return c.json(
      await local.finish(c.get("principal").userId, result.id, result.lease, result.answer),
    );
  });
}
