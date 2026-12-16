import {
  idSchema,
  recordFinanceStatedDecisionsInputSchema,
  undoFinanceStatedDecisionInputSchema,
} from "@personal-os/domain";
import type { Hono } from "hono";
import type { createFinanceStatedDecisionService } from "../finance/stated-decision-service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireScope } from "./support.js";

export function registerFinanceStatedDecisionRoutes({
  app,
  service,
}: {
  app: Hono<AppEnv>;
  service: ReturnType<typeof createFinanceStatedDecisionService>;
}) {
  app.use("/v1/finances/stated-decisions*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    await next();
  });
  app.post(
    "/v1/finances/stated-decisions",
    requireScope("finances:read"),
    requireScope("finances:write"),
    requireScope("finances:execute"),
    async (c) =>
      c.json(
        await service.recordStatedDecisions(
          { principal: c.get("principal"), requestId: c.get("requestId") },
          await parseBody(c, recordFinanceStatedDecisionsInputSchema),
        ),
        201,
      ),
  );
  app.post(
    "/v1/finances/stated-decisions/:id/undo",
    requireScope("finances:read"),
    requireScope("finances:write"),
    requireScope("finances:execute"),
    async (c) =>
      c.json(
        await service.undoStatedDecision(
          { principal: c.get("principal"), requestId: c.get("requestId") },
          idSchema.parse(c.req.param("id")),
          await parseBody(c, undoFinanceStatedDecisionInputSchema),
        ),
      ),
  );
}
