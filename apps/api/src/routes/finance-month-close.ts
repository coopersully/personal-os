import type { Database } from "@personal-os/database";
import {
  financeBudgetRolloverQuerySchema,
  recordFinanceMonthCloseInputSchema,
} from "@personal-os/domain";
import type { Hono } from "hono";
import type { createFinanceBudgetCloseService } from "../finance/budget-close-service.js";
import { loadFinanceAuthorization } from "../finance/context.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireScope } from "./support.js";

/** Recorded month closes. Agents need Finance execution and the owner's review bypass to write. */
export function registerFinanceMonthCloseRoutes({
  app,
  db,
  service,
}: {
  app: Hono<AppEnv>;
  db: Database;
  service: Pick<ReturnType<typeof createFinanceBudgetCloseService>, "status" | "record">;
}) {
  const root = "/v1/finances/budget/close";
  app.use(root, async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.get(root, requireScope("finances:read"), async (c) => {
    const { month } = financeBudgetRolloverQuerySchema.strict().parse(c.req.query());
    return c.json(await service.status(c.get("principal").userId, month));
  });
  app.post(root, requireScope("finances:read"), requireScope("finances:write"), async (c) =>
    c.json(
      await service.record(
        await parseBody(c, recordFinanceMonthCloseInputSchema),
        await loadFinanceAuthorization({
          db,
          principal: c.get("principal"),
          requestId: c.get("requestId"),
        }),
      ),
    ),
  );
}
