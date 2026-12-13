import { idSchema, registerTasksHostSchema, reportTasksCheckSchema } from "@personal-os/domain";
import type { Hono } from "hono";
import { z } from "zod";
import type { createTasksHostService } from "../tasks-host-service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

/** Tasks upkeep hosts: the agent registers itself; only the owner disconnects it. */
export function registerTasksHostRoutes(
  app: Hono<AppEnv>,
  hosts: ReturnType<typeof createTasksHostService>,
) {
  app.post(
    "/v1/task-upkeep/hosts/check",
    requireScope("tasks:read"),
    requireScope("today:publish"),
    async (c) =>
      c.json(
        await hosts.report(
          c.get("principal"),
          await parseBody(c, reportTasksCheckSchema),
          c.get("requestId"),
        ),
      ),
  );
  app.get("/v1/task-upkeep/hosts", requireScope("tasks:read"), async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await hosts.setup(c.get("principal")));
  });
  app.post(
    "/v1/task-upkeep/hosts",
    requireScope("tasks:read"),
    requireScope("today:publish"),
    async (c) =>
      c.json(
        await hosts.register(
          c.get("principal"),
          await parseBody(c, registerTasksHostSchema),
          c.get("requestId"),
        ),
      ),
  );
  app.post(
    "/v1/task-upkeep/hosts/:id/cancel",
    requireScope("tasks:write"),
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
}
