import type { Hono } from "hono";
import { z } from "zod";
import type { createFinanceAgentStepsService } from "../finance/agent-steps-service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

/** The Finance agent's steps: anyone with read access sees them; only the person changes them. */
export function registerFinanceAgentStepsRoutes({
  app,
  steps,
}: {
  app: Hono<AppEnv>;
  steps: ReturnType<typeof createFinanceAgentStepsService>;
}) {
  app.get("/v1/finances/agent-steps", requireScope("finances:read"), async (context) => {
    context.header("cache-control", "no-store");
    return context.json(await steps.get(context.get("principal").userId));
  });
  app.put(
    "/v1/finances/agent-steps",
    requireScope("finances:write"),
    requireHuman,
    async (context) => {
      context.header("cache-control", "no-store");
      return context.json(
        await steps.update(
          context.get("principal"),
          await parseBody(context, z.unknown()),
          context.get("requestId"),
        ),
      );
    },
  );
}
