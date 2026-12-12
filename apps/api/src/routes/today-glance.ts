import type { Hono } from "hono";
import type { createTodayGlanceService } from "../today-glance-service.js";
import type { AppEnv } from "../types.js";
import { requireScope } from "./support.js";

type Dependencies = {
  getTimeZone: (userId: string) => Promise<string>;
  glance: ReturnType<typeof createTodayGlanceService>;
};

/**
 * One read-only payload for Today, widgets, the morning notification, the Mac menu bar and Siri.
 * Workspace grants still apply inside it: a source the caller cannot read reports `no_access`.
 */
export function registerTodayGlance(app: Hono<AppEnv>, { getTimeZone, glance }: Dependencies) {
  app.get("/v1/today/glance", requireScope("today:read"), async (c) => {
    const principal = c.get("principal");
    return c.json({
      glance: await glance.glance(
        principal,
        await getTimeZone(principal.userId),
        c.get("requestId"),
        c.req.query("includeDone") === "true",
      ),
    });
  });
}
