import {
  prepareWeekPlanSchema,
  skipWeekPlanSchema,
  weekPlanAutomaticSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { createWeekPlanService } from "../today/week-plan-service.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, requireScope } from "./support.js";

/**
 * The Sunday plan: read it, ask its cards, skip a week. Its cards are ordinary schedule decisions,
 * so they are answered and undone through /v1/decisions/schedule/tasks.
 */
export function registerWeekPlanRoutes(
  app: Hono<AppEnv>,
  {
    plans,
    mutationContext,
  }: {
    plans: ReturnType<typeof createWeekPlanService>;
    mutationContext: (context: Context<AppEnv>) => { principal: Principal; requestId: string };
  },
) {
  const root = "/v1/today/week-plan";
  // A plan shows task titles beside free time, so every route needs all three reads.
  for (const scope of ["today:read", "tasks:read", "calendar:read"] as const) {
    app.use(root, requireScope(scope));
    app.use(`${root}/*`, requireScope(scope));
  }
  app.get(root, async (c) =>
    c.json(
      await plans.read(
        c.get("principal").userId,
        z.iso.date().optional().parse(c.req.query("weekOf")),
      ),
    ),
  );
  app.post(`${root}/prepare`, requireScope("today:publish"), async (c) =>
    c.json(await plans.prepare(mutationContext(c), await parseBody(c, prepareWeekPlanSchema))),
  );
  app.post(`${root}/skip`, requireScope("today:publish"), async (c) =>
    c.json(await plans.skip(mutationContext(c), await parseBody(c, skipWeekPlanSchema))),
  );
  app.patch(`${root}/automatic`, requireScope("today:publish"), async (c) => {
    const { automatic } = await parseBody(c, weekPlanAutomaticSchema);
    return c.json(await plans.setAutomatic(c.get("principal"), automatic));
  });
}
