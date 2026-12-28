import type { Hono } from "hono";
import { z } from "zod";
import type { createFinanceBalanceHistoryService } from "../finance/balance-history-service.js";
import type { AppEnv } from "../types.js";
import { requireScope } from "./support.js";

/** Read only: the balances banks reported, day by day. */
export function registerFinanceBalanceHistoryRoutes({
  app,
  balanceHistory,
}: {
  app: Hono<AppEnv>;
  balanceHistory: ReturnType<typeof createFinanceBalanceHistoryService>;
}) {
  app.get("/v1/finances/balance-history", requireScope("finances:read"), async (c) => {
    z.strictObject({}).parse(c.req.query());
    c.header("Cache-Control", "no-store");
    return c.json({ balanceHistory: await balanceHistory.read(c.get("principal").userId) });
  });
}
