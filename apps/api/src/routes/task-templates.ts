import {
  copyTaskTemplateInputSchema,
  idSchema,
  saveTaskTemplateInputSchema,
  updateTaskTemplateInputSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import type { createTaskTemplateService } from "../tasks/template-service.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, requireFeatureAccess } from "./support.js";

type Options = {
  app: Hono<AppEnv>;
  mutationContext: (context: Context<AppEnv>) => { principal: Principal; requestId: string };
  templates: ReturnType<typeof createTaskTemplateService>;
};

/** Reusable Projects follow the same access as the Tasks they create. */
export function registerTaskTemplateRoutes({ app, mutationContext, templates }: Options) {
  const requireTasksAccess = requireFeatureAccess("tasks");
  app.use("/v1/task-templates", requireTasksAccess);
  app.use("/v1/task-templates/*", requireTasksAccess);
  app.use("/v1/task-template-copies/*", requireTasksAccess);
  const id = (c: Context<AppEnv>) => idSchema.parse(c.req.param("id"));

  app.get("/v1/task-templates", async (c) =>
    c.json({ templates: await templates.list(c.get("principal").userId) }),
  );
  app.post("/v1/task-templates", async (c) =>
    c.json(
      {
        template: await templates.save(
          await parseBody(c, saveTaskTemplateInputSchema),
          mutationContext(c),
        ),
      },
      201,
    ),
  );
  app.patch("/v1/task-templates/:id", async (c) =>
    c.json({
      template: await templates.update(
        id(c),
        await parseBody(c, updateTaskTemplateInputSchema),
        mutationContext(c),
      ),
    }),
  );
  app.post("/v1/task-templates/:id/copies", async (c) =>
    c.json(
      {
        copy: await templates.copy(
          id(c),
          await parseBody(c, copyTaskTemplateInputSchema),
          mutationContext(c),
        ),
      },
      201,
    ),
  );
  app.post("/v1/task-template-copies/:id/undo", async (c) =>
    c.json({ undo: await templates.undoCopy(id(c), mutationContext(c)) }),
  );
}
