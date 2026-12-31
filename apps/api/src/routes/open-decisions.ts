import type { Hono } from "hono";
import type { createOpenDecisionsService } from "../today/open-decisions-service.js";
import type { AppEnv } from "../types.js";
import { requireHuman } from "./support.js";

/** What waits for the person's yes or no, for the Decisions widget. It changes nothing. */
export function registerOpenDecisions(
  app: Hono<AppEnv>,
  decisions: ReturnType<typeof createOpenDecisionsService>,
) {
  app.get("/v1/decisions/open", requireHuman, async (c) =>
    c.json({ decisions: await decisions.read(c.get("principal"), c.get("requestId")) }),
  );
}
