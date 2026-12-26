import {
  idSchema,
  loadWorkspaceAgentInstructionsSchema,
  registerWorkspaceAgentHostSchema,
} from "@personal-os/domain";
import type { Hono } from "hono";
import { z } from "zod";
import type { createCoordinatorHostService } from "../agents/coordinator-host-service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

/** The coordinator registers, loads and is cancelled like any workspace agent. */
export function registerCoordinatorHostRoutes(
  app: Hono<AppEnv>,
  hosts: ReturnType<typeof createCoordinatorHostService>,
) {
  const root = "/v1/today/coordinator/hosts";
  app.get(root, requireScope("today:read"), async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await hosts.setup(c.get("principal")));
  });
  app.post(root, requireScope("today:publish"), async (c) =>
    c.json(
      await hosts.register(
        c.get("principal"),
        await parseBody(c, registerWorkspaceAgentHostSchema),
        c.get("requestId"),
      ),
    ),
  );
  app.post(`${root}/:id/cancel`, requireScope("today:publish"), requireHuman, async (c) => {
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
  app.post(`${root}/instructions`, requireScope("today:publish"), async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(
      await hosts.load(
        c.get("principal"),
        await parseBody(c, loadWorkspaceAgentInstructionsSchema),
        c.get("requestId"),
      ),
    );
  });
}
