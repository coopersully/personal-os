import {
  finishAgentRunSchema,
  finishAgentSetupSchema,
  hostedAgentKeySchema,
  postAgentMessageSchema,
  readAgentSetupSchema,
  requestAgentSetupSchema,
  startAgentRunSchema,
} from "@personal-os/domain";
import type { Hono } from "hono";
import type { createAgentSetupService } from "../agents/setup-service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireHuman } from "./support.js";

/**
 * Turning an agent on, and each of its runs, by the agent's name. The person asks and turns off;
 * the agent's app finishes the setup and reports its runs. The service checks each agent's own
 * permissions, because one connection can host several.
 */
export function registerAgentSetupRoutes(
  app: Hono<AppEnv>,
  setups: ReturnType<typeof createAgentSetupService>,
) {
  app.use("/v1/agents/setups/*", async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    await next();
  });
  app.post("/v1/agents/setups", requireHuman, async (c) =>
    c.json(
      await setups.request(
        c.get("principal"),
        await parseBody(c, requestAgentSetupSchema),
        c.get("requestId"),
      ),
    ),
  );
  app.delete("/v1/agents/setups/:agent", requireHuman, async (c) => {
    await setups.cancelRequest(
      c.get("principal"),
      hostedAgentKeySchema.parse(c.req.param("agent")),
    );
    return c.body(null, 204);
  });
  app.get("/v1/agents/setups/plans", async (c) => {
    const { agent } = readAgentSetupSchema.parse(c.req.query());
    return c.json(await setups.plans(c.get("principal"), agent));
  });
  app.post("/v1/agents/setups/finish", async (c) =>
    c.json(
      await setups.finishSetup(
        c.get("principal"),
        await parseBody(c, finishAgentSetupSchema),
        c.get("requestId"),
      ),
    ),
  );
  app.post("/v1/agents/runs", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const { agent } = await parseBody(c, startAgentRunSchema);
    return c.json(await setups.startRun(c.get("principal"), agent, c.get("requestId")));
  });
  app.post("/v1/agents/runs/finish", async (c) =>
    c.json(await setups.finishRun(c.get("principal"), await parseBody(c, finishAgentRunSchema))),
  );
  app.post("/v1/agents/messages", async (c) =>
    c.json(
      await setups.postMessage(c.get("principal"), await parseBody(c, postAgentMessageSchema)),
    ),
  );
  app.post("/v1/agents/:agent/off", requireHuman, async (c) => {
    await setups.turnOff(
      c.get("principal"),
      hostedAgentKeySchema.parse(c.req.param("agent")),
      c.get("requestId"),
    );
    return c.body(null, 204);
  });
}
