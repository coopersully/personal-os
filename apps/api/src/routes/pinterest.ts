import {
  pinterestPinsQuerySchema,
  updatePinterestWallpaperSettingsInputSchema,
} from "@personal-os/domain";
import type { Hono } from "hono";
import type { createPinterestService } from "../connectors/pinterest-service.js";
import type { AppEnv } from "../types.js";
import { parseBody } from "./support.js";

/** The Pinterest board behind the Mac app's wallpaper. */
export function registerPinterestRoutes(
  app: Hono<AppEnv>,
  pinterest: ReturnType<typeof createPinterestService>,
) {
  app.get("/v1/pinterest", async (context) =>
    context.json({ settings: await pinterest.settings(context.get("principal").userId) }),
  );
  app.get("/v1/pinterest/pins", async (context) => {
    const query = pinterestPinsQuerySchema.parse(context.req.query());
    return context.json({
      pins: await pinterest.pins(context.get("principal").userId, query.limit, query.planningDate),
    });
  });
  app.patch("/v1/pinterest", async (context) =>
    context.json({
      settings: await pinterest.updateSettings(
        context.get("principal").userId,
        await parseBody(context, updatePinterestWallpaperSettingsInputSchema),
      ),
    }),
  );
  app.post("/v1/pinterest/applied", async (context) => {
    await pinterest.recordApplied(context.get("principal").userId);
    return context.body(null, 204);
  });
}
