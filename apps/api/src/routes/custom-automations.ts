import {
  createCustomAutomationSchema,
  finishCustomAutomationRunSchema,
  finishCustomAutomationSetupSchema,
  idSchema,
  startCustomAutomationRunSchema,
  updateCustomAutomationSchema,
} from "@personal-os/domain";
import type { Hono } from "hono";
import type { createCustomAutomationService } from "../agents/custom-automation-service.js";
import type { AppEnv } from "../types.js";
import { parseBody } from "./support.js";

/** The person's own automations. They and their agents make and change them; agents run them. */
export function registerCustomAutomationRoutes(
  app: Hono<AppEnv>,
  automations: ReturnType<typeof createCustomAutomationService>,
) {
  const base = "/v1/agents/automations";
  app.use(`${base}/*`, async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    await next();
  });
  app.get(base, async (c) => c.json(await automations.list(c.get("principal"))));
  app.post(base, async (c) =>
    c.json(
      await automations.create(
        c.get("principal"),
        await parseBody(c, createCustomAutomationSchema),
        c.get("requestId"),
      ),
      201,
    ),
  );
  app.post(`${base}/runs/finish`, async (c) =>
    c.json(
      await automations.finishRun(
        c.get("principal"),
        await parseBody(c, finishCustomAutomationRunSchema),
      ),
    ),
  );
  app.patch(`${base}/:id`, async (c) =>
    c.json(
      await automations.update(
        c.get("principal"),
        idSchema.parse(c.req.param("id")),
        await parseBody(c, updateCustomAutomationSchema),
        c.get("requestId"),
      ),
    ),
  );
  app.delete(`${base}/:id`, async (c) => {
    await automations.remove(
      c.get("principal"),
      idSchema.parse(c.req.param("id")),
      c.get("requestId"),
    );
    return c.body(null, 204);
  });
  app.post(`${base}/:id/setup`, async (c) =>
    c.json(
      await automations.finishSetup(
        c.get("principal"),
        idSchema.parse(c.req.param("id")),
        await parseBody(c, finishCustomAutomationSetupSchema),
        c.get("requestId"),
      ),
    ),
  );
  app.post(`${base}/:id/runs`, async (c) =>
    c.json(
      await automations.startRun(
        c.get("principal"),
        idSchema.parse(c.req.param("id")),
        await parseBody(c, startCustomAutomationRunSchema),
      ),
    ),
  );
}
