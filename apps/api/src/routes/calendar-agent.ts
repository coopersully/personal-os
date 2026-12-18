import {
  addCalendarEventFromMailSchema,
  idSchema,
  loadWorkspaceAgentInstructionsSchema,
  registerWorkspaceAgentHostSchema,
  surfaceCalendarConflictSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type {
  createCalendarAgentHostService,
  createCalendarAgentService,
} from "../calendar-agent-service.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

/**
 * The Calendar agent: registration on the shared host, its channel for the person, the events it
 * added from Mail with Undo, and the clashes it raises.
 */
export function registerCalendarAgentRoutes(
  app: Hono<AppEnv>,
  {
    hosts,
    agent,
    mutationContext,
  }: {
    hosts: ReturnType<typeof createCalendarAgentHostService>;
    agent: ReturnType<typeof createCalendarAgentService>;
    mutationContext: (context: Context<AppEnv>) => { principal: Principal; requestId: string };
  },
) {
  const root = "/v1/calendar/agent";
  app.get(`${root}/hosts`, requireScope("calendar:read"), async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await hosts.setup(c.get("principal")));
  });
  app.post(`${root}/hosts`, requireScope("calendar:write"), async (c) =>
    c.json(
      await hosts.register(
        c.get("principal"),
        await parseBody(c, registerWorkspaceAgentHostSchema),
        c.get("requestId"),
      ),
    ),
  );
  app.post(`${root}/hosts/:id/cancel`, requireScope("calendar:write"), requireHuman, async (c) => {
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
  app.post(`${root}/hosts/instructions`, requireScope("calendar:write"), async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(
      await hosts.load(
        c.get("principal"),
        await parseBody(c, loadWorkspaceAgentInstructionsSchema),
        c.get("requestId"),
      ),
    );
  });

  // The person's side of the Calendar channel.
  app.get("/v1/calendar/chat", requireHuman, requireScope("calendar:read"), async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(
      await hosts.chatHistory(
        c.get("principal").userId,
        idSchema.optional().parse(c.req.query("before")),
      ),
    );
  });
  app.post("/v1/calendar/chat/messages", requireHuman, requireScope("calendar:read"), async (c) => {
    const input = await parseBody(
      c,
      z.object({ id: idSchema, text: z.string().trim().min(1).max(1600) }).strict(),
    );
    return c.json(await hosts.sendChat(c.get("principal").userId, input.id, input.text), 201);
  });

  app.get(`${root}/events`, requireScope("calendar:read"), async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json({ events: await agent.list(c.get("principal").userId) });
  });
  app.post(`${root}/events`, requireScope("calendar:write"), async (c) =>
    c.json(
      await agent.addFromMail(
        mutationContext(c),
        await parseBody(c, addCalendarEventFromMailSchema),
      ),
    ),
  );
  app.post(`${root}/events/:id/undo`, requireScope("calendar:write"), async (c) =>
    c.json({
      event: await agent.undo(mutationContext(c), idSchema.parse(c.req.param("id"))),
    }),
  );
  app.post(`${root}/conflicts`, requireScope("calendar:write"), async (c) =>
    c.json(
      await agent.surfaceConflict(
        c.get("principal"),
        await parseBody(c, surfaceCalendarConflictSchema),
      ),
    ),
  );
}
