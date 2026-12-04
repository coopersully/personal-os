import {
  idSchema,
  loadManagedMailHostSchema,
  registerManagedMailHostSchema,
} from "@personal-os/domain";
import type { Hono } from "hono";
import { z } from "zod";
import type { createManagedMailHostService } from "../mail-host-service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

export function registerManagedMailHostRoutes(
  app: Hono<AppEnv>,
  hosts: ReturnType<typeof createManagedMailHostService>,
) {
  app.get("/v1/mail/chat", requireHuman, requireScope("mail:read"), async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(
      await hosts.chatHistory(
        c.get("principal").userId,
        idSchema.optional().parse(c.req.query("before")),
      ),
    );
  });
  app.post("/v1/mail/chat/messages", requireHuman, requireScope("mail:read"), async (c) => {
    const input = await parseBody(
      c,
      z.object({ id: idSchema, text: z.string().trim().min(1).max(1600) }).strict(),
    );
    return c.json(await hosts.sendChat(c.get("principal").userId, input.id, input.text), 201);
  });
  app.post("/v1/mail/chat/turn", requireScope("mail:write"), async (c) => {
    const input = await parseBody(
      c,
      z
        .object({
          scheduleId: idSchema,
          expectedVersion: z.int().positive(),
          waitSeconds: z.int().min(0).max(10).optional(),
          reply: z
            .object({
              deliveryId: idSchema,
              messageId: idSchema,
              text: z.string().trim().min(1).max(4000),
            })
            .optional(),
        })
        .strict(),
    );
    c.header("Cache-Control", "no-store");
    return c.json(
      await hosts.hostChat(
        c.get("principal"),
        input,
        input.reply,
        input.waitSeconds,
        c.req.raw.signal,
      ),
    );
  });
  app.get("/v1/mail/managed/hosts", requireScope("mail:read"), async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await hosts.setup(c.get("principal")));
  });
  app.post("/v1/mail/managed/hosts", requireScope("mail:write"), async (c) =>
    c.json(
      await hosts.register(
        c.get("principal"),
        await parseBody(c, registerManagedMailHostSchema),
        c.get("requestId"),
      ),
    ),
  );
  app.post(
    "/v1/mail/managed/hosts/:id/cancel",
    requireScope("mail:write"),
    requireHuman,
    async (c) => {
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
    },
  );
  app.post("/v1/mail/managed/hosts/instructions", requireScope("mail:write"), async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(
      await hosts.load(
        c.get("principal"),
        await parseBody(c, loadManagedMailHostSchema),
        c.get("requestId"),
      ),
    );
  });
}
