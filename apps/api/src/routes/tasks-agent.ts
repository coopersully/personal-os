import {
  answerTasksAgentItemSchema,
  askAboutStaleTaskSchema,
  closeOutTaskSchema,
  idSchema,
  loadWorkspaceAgentInstructionsSchema,
  planWeekTasksSchema,
  registerWorkspaceAgentHostSchema,
  suggestTaskFromMailSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type {
  createTasksAgentHostService,
  createTasksAgentService,
} from "../tasks-agent-service.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

/**
 * The Tasks agent: registration on the shared host, its channel for the person, the cards it
 * offers, the tasks it closed on evidence with Undo, and the Sunday picks. Everything lives under
 * /v1/tasks/agent so it never meets the /v1/tasks/:id routes.
 */
export function registerTasksAgentRoutes(
  app: Hono<AppEnv>,
  {
    hosts,
    agent,
    mutationContext,
  }: {
    hosts: ReturnType<typeof createTasksAgentHostService>;
    agent: ReturnType<typeof createTasksAgentService>;
    mutationContext: (context: Context<AppEnv>) => { principal: Principal; requestId: string };
  },
) {
  const root = "/v1/tasks/agent";
  app.use(`${root}/*`, async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.get(`${root}/hosts`, requireScope("tasks:read"), async (c) =>
    c.json(await hosts.setup(c.get("principal"))),
  );
  app.post(`${root}/hosts`, requireScope("tasks:write"), async (c) =>
    c.json(
      await hosts.register(
        c.get("principal"),
        await parseBody(c, registerWorkspaceAgentHostSchema),
        c.get("requestId"),
      ),
    ),
  );
  app.post(`${root}/hosts/:id/cancel`, requireScope("tasks:write"), requireHuman, async (c) => {
    const { expectedVersion } = await parseBody(
      c,
      z.object({ expectedVersion: z.int().positive() }).strict(),
    );
    return c.json(
      await hosts.cancel(
        c.get("principal"),
        idSchema.parse(c.req.param("id")),
        expectedVersion,
        c.get("requestId"),
      ),
    );
  });
  app.post(`${root}/hosts/instructions`, requireScope("tasks:write"), async (c) =>
    c.json(
      await hosts.load(
        c.get("principal"),
        await parseBody(c, loadWorkspaceAgentInstructionsSchema),
        c.get("requestId"),
      ),
    ),
  );

  // The person's side of the Tasks channel.
  app.get(`${root}/chat`, requireHuman, requireScope("tasks:read"), async (c) =>
    c.json(
      await hosts.chatHistory(
        c.get("principal").userId,
        idSchema.optional().parse(c.req.query("before")),
      ),
    ),
  );
  app.post(`${root}/chat/messages`, requireHuman, requireScope("tasks:read"), async (c) => {
    const input = await parseBody(
      c,
      z.object({ id: idSchema, text: z.string().trim().min(1).max(1600) }).strict(),
    );
    return c.json(await hosts.sendChat(c.get("principal").userId, input.id, input.text), 201);
  });

  app.get(`${root}/items`, requireScope("tasks:read"), async (c) =>
    c.json({ items: await agent.list(c.get("principal").userId) }),
  );
  app.post(`${root}/suggestions`, requireScope("tasks:write"), async (c) =>
    c.json(
      await agent.suggestFromMail(
        c.get("principal"),
        await parseBody(c, suggestTaskFromMailSchema),
      ),
    ),
  );
  app.post(`${root}/close-outs`, requireScope("tasks:write"), async (c) =>
    c.json(await agent.closeOut(mutationContext(c), await parseBody(c, closeOutTaskSchema))),
  );
  app.post(`${root}/stale`, requireScope("tasks:write"), async (c) =>
    c.json(
      await agent.askAboutStale(c.get("principal"), await parseBody(c, askAboutStaleTaskSchema)),
    ),
  );
  app.post(`${root}/items/:id/answer`, requireScope("tasks:write"), async (c) =>
    c.json(
      await agent.answer(
        mutationContext(c),
        idSchema.parse(c.req.param("id")),
        await parseBody(c, answerTasksAgentItemSchema),
      ),
    ),
  );
  app.post(`${root}/items/:id/undo`, requireScope("tasks:write"), async (c) =>
    c.json({
      item: await agent.undo(mutationContext(c), idSchema.parse(c.req.param("id"))),
    }),
  );
  app.get(`${root}/week`, requireScope("tasks:read"), async (c) =>
    c.json({
      plan: await agent.weekPicks(
        c.get("principal").userId,
        z.iso.date().optional().parse(c.req.query("weekOf")),
      ),
    }),
  );
  app.post(`${root}/week`, requireScope("tasks:write"), async (c) =>
    c.json(await agent.planWeek(c.get("principal"), await parseBody(c, planWeekTasksSchema))),
  );
}
