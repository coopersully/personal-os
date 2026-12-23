import {
  createHabitInputSchema,
  habitCheckInInputSchema,
  habitSuggestionAnswerSchema,
  idSchema,
  undoHabitSuggestionInputSchema,
  updateHabitInputSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import type { createHabitService } from "../habit-service.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

type Options = {
  app: Hono<AppEnv>;
  habits: ReturnType<typeof createHabitService>;
  mutationContext: (context: Context<AppEnv>) => { principal: Principal; requestId: string };
};

/** Agents may read habits. Only the person creates one, changes its target or logs a day. */
export function registerHabitRoutes({ app, habits, mutationContext }: Options) {
  app.use("/v1/habits", requireScope("tracking:read"));
  app.use("/v1/habits/*", requireScope("tracking:read"));
  const write = [requireScope("tracking:write"), requireHuman] as const;
  const id = (c: Context<AppEnv>) => idSchema.parse(c.req.param("id"));

  app.get("/v1/habits", async (c) => c.json(await habits.list(c.get("principal"))));
  app.post("/v1/habits", ...write, async (c) =>
    c.json(
      {
        habit: await habits.create(await parseBody(c, createHabitInputSchema), mutationContext(c)),
      },
      201,
    ),
  );
  app.patch("/v1/habits/:id", ...write, async (c) =>
    c.json({
      habit: await habits.update(
        id(c),
        await parseBody(c, updateHabitInputSchema),
        mutationContext(c),
      ),
    }),
  );
  app.post("/v1/habits/:id/check-ins", ...write, async (c) =>
    c.json({
      habit: await habits.checkIn(
        id(c),
        await parseBody(c, habitCheckInInputSchema),
        mutationContext(c),
      ),
    }),
  );
  app.post("/v1/habits/:id/suggestion", ...write, async (c) =>
    c.json(
      await habits.answerSuggestion(
        id(c),
        await parseBody(c, habitSuggestionAnswerSchema),
        mutationContext(c),
      ),
    ),
  );
  app.post("/v1/habits/:id/suggestion/undo", ...write, async (c) => {
    const { weekStart } = await parseBody(c, undoHabitSuggestionInputSchema);
    await habits.undoSuggestion(id(c), weekStart, mutationContext(c));
    return c.body(null, 204);
  });
}
