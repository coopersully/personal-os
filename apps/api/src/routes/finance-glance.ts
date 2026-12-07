import type { Hono } from "hono";
import { z } from "zod";
import type { createFinanceGlanceService } from "../finance/glance-service.js";
import type { AppEnv } from "../types.js";
import { requireScope } from "./support.js";

/**
 * The Finances glance for widgets and Siri; owner identity comes only from authentication.
 * A GET also records the verdict (see `finance_glance_verdicts`); it changes nothing else.
 */
export function registerFinanceGlanceRoutes({
  app,
  glance,
}: {
  app: Hono<AppEnv>;
  glance: Pick<ReturnType<typeof createFinanceGlanceService>, "getFinanceGlance">;
}) {
  const root = "/v1/finances/glance";
  app.use(root, async (context, next) => {
    context.header("Cache-Control", "no-store");
    await next();
  });
  app.get(root, requireScope("finances:read"), async (context) => {
    z.strictObject({}).parse(context.req.query());
    return context.json({
      glance: await glance.getFinanceGlance(context.get("principal").userId),
    });
  });
}
