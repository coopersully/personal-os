import { activityVolumeQuerySchema } from "@personal-os/domain";
import type { Hono } from "hono";
import { z } from "zod";
import type { createAuditService } from "../audit.js";
import type { createFinanceDiagnosticsService } from "../finance/diagnostics-service.js";
import type { AppEnv } from "../types.js";

const auditQuerySchema = z.object({
  /** What the person did themselves, or everything done for them. */
  actor: z.enum(["agent", "user"]).optional(),
  /** Leaves out routine syncs and check-ins, so a page holds only what changed. */
  changes: z.literal("true").optional(),
  cursor: z.string().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** What happened on the account, and how much of it. */
export function registerAuditRoutes({
  app,
  audit,
  financeDiagnostics,
}: {
  app: Hono<AppEnv>;
  audit: ReturnType<typeof createAuditService>;
  financeDiagnostics: ReturnType<typeof createFinanceDiagnosticsService>;
}) {
  app.get("/v1/audit/volume", async (context) => {
    const query = activityVolumeQuerySchema.parse(context.req.query());
    return context.json({
      volume: await financeDiagnostics.activityVolume(context.get("principal"), query.days),
    });
  });
  app.get("/v1/audit", async (context) => {
    const query = auditQuerySchema.parse(context.req.query());
    // Older pages follow nextCursor; existing clients keep reading events.
    return context.json(await audit.listPage(context.get("principal"), query));
  });
}
