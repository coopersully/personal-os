import { agentOverviewQuerySchema } from "@personal-os/domain";
import type { Hono } from "hono";
import type { createAgentOverviewService } from "../agents/overview-service.js";
import type { AppEnv } from "../types.js";
import { requireHuman } from "./support.js";

export function registerAgentOverviewRoutes(
  app: Hono<AppEnv>,
  overview: Pick<ReturnType<typeof createAgentOverviewService>, "read">,
) {
  // Only the person sees every agent at once; an agent connection reads its own workspace.
  app.get("/v1/agents/overview", requireHuman, async (context) => {
    const { since } = agentOverviewQuerySchema.parse(context.req.query());
    context.header("Cache-Control", "private, no-store");
    return context.json(await overview.read(context.get("principal").userId, since));
  });
}
