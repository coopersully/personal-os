import type { Hono } from "hono";
import { z } from "zod";
import type { createFinanceMonthsService } from "../finance/months-service.js";
import type { AppEnv } from "../types.js";
import { requireScope } from "./support.js";

/** Read only: what came in, went out and was kept in each month, and a usual month. */
export function registerFinanceMonthsRoutes({
  app,
  months,
}: {
  app: Hono<AppEnv>;
  months: ReturnType<typeof createFinanceMonthsService>;
}) {
  app.get("/v1/finances/months", requireScope("finances:read"), async (c) => {
    z.strictObject({}).parse(c.req.query());
    c.header("Cache-Control", "no-store");
    return c.json({ months: await months.read(c.get("principal").userId) });
  });
}
