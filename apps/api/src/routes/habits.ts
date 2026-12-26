import {
  createHabitInputSchema,
  habitCheckInInputSchema,
  habitSuggestionAnswerSchema,
  idSchema,
  undoHabitSuggestionInputSchema,
  updateHabitInputSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import type { createHabitService } from "../tasks/habit-service.js";
import type { AppEnv, Principal } from "../types.js";
import { assertDirectedAgent, parseBody, personOrDirectedAgent, requireScope } from "./support.js";

type Options = {
  app: Hono<AppEnv>;
  habits: ReturnType<typeof createHabitService>;
  mutationContext: (context: Context<AppEnv>) => { principal: Principal; requestId: string };
};

/** The person and the agents they direct. A private habit does not exist for an agent. */
export function registerHabitRoutes({ app, habits, mutationContext }: Options) {
  app.use("/v1/habits", requireScope("tracking:read"));
  app.use("/v1/habits/*", requireScope("tracking:read"));
  const write = [requireScope("tracking:write"), personOrDirectedAgent()] as const;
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
  app.post("/v1/habits/:id/suggestion", ...write, async (c) => {
    const input = await parseBody(c, habitSuggestionAnswerSchema);
    // Yes plans a Task, so an agent needs Tasks for it.
    if (input.answer === "accepted") assertDirectedAgent(c.get("principal"), ["tasks:write"]);
    return c.json(await habits.answerSuggestion(id(c), input, mutationContext(c)));
  });
  app.post("/v1/habits/:id/suggestion/undo", ...write, async (c) => {
    assertDirectedAgent(c.get("principal"), ["tasks:write"]);
    const { weekStart } = await parseBody(c, undoHabitSuggestionInputSchema);
    await habits.undoSuggestion(id(c), weekStart, mutationContext(c));
    return c.body(null, 204);
  });
}
