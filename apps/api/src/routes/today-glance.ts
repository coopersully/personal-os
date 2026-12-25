import { timeZoneSchema } from "@personal-os/domain";
import type { Hono } from "hono";
import { z } from "zod";
import type { createTodayGlanceService } from "../today-glance-service.js";
import type { AppEnv } from "../types.js";
import { requireScope } from "./support.js";

type Dependencies = {
  getTimeZone: (userId: string) => Promise<string>;
  glance: ReturnType<typeof createTodayGlanceService>;
};

const glanceQuerySchema = z.object({
  /** Where the person is now, for a phone away from home. */
  timeZone: timeZoneSchema
    .refine((zone) => {
      try {
        return !!new Intl.DateTimeFormat("en-US", { timeZone: zone });
      } catch {
        return false;
      }
    }, "Use a time zone name such as America/Chicago.")
    .optional(),
});

/**
 * One read-only payload for Today, widgets, the morning notification, the Mac menu bar and Siri.
 * Workspace grants still apply inside it: a source the caller cannot read reports `no_access`.
 */
export function registerTodayGlance(app: Hono<AppEnv>, { getTimeZone, glance }: Dependencies) {
  app.get("/v1/today/glance", requireScope("today:read"), async (c) => {
    const { timeZone } = glanceQuerySchema.parse(c.req.query());
    const principal = c.get("principal");
    return c.json({
      glance: await glance.glance(
        principal,
        timeZone ?? (await getTimeZone(principal.userId)),
        c.get("requestId"),
      ),
    });
  });
}
