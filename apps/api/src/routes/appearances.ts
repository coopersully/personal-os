import { appearanceKindSchema, idSchema, setAppearanceInputSchema } from "@personal-os/domain";
import type { Context, Hono } from "hono";
import type { createAppearanceService } from "../appearance-service.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, requireHuman } from "./support.js";

type Options = {
  app: Hono<AppEnv>;
  appearances: ReturnType<typeof createAppearanceService>;
  mutationContext: (context: Context<AppEnv>) => { principal: Principal; requestId: string };
};

/** How a person's own records look. It spans every workspace, so only the person may use it. */
export function registerAppearanceRoutes({ app, appearances, mutationContext }: Options) {
  app.use("/v1/appearances", requireHuman);
  app.use("/v1/appearances/*", requireHuman);
  app.get("/v1/appearances", async (c) =>
    c.json({ appearances: await appearances.list(c.get("principal")) }),
  );
  app.patch("/v1/appearances/:kind/:id", async (c) =>
    c.json({
      appearance: await appearances.set(
        appearanceKindSchema.parse(c.req.param("kind")),
        idSchema.parse(c.req.param("id")),
        await parseBody(c, setAppearanceInputSchema),
        mutationContext(c),
      ),
    }),
  );
}
