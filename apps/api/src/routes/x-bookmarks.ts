import type { Hono } from "hono";
import { z } from "zod";
import type { createXBookmarksService } from "../connectors/x-bookmarks-service.js";
import type { AppEnv } from "../types.js";
import { parseBody, requireHuman, requireScope } from "./support.js";

const xBookmarkListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const xFolderInputSchema = z.object({ folderId: z.string().min(1).max(100) });

/** The person's X bookmarks: the account, the folder nohmi reads and what it found. */
export function registerXBookmarkRoutes(
  app: Hono<AppEnv>,
  xBookmarks: ReturnType<typeof createXBookmarksService>,
) {
  app.post("/v1/x-bookmarks/connect/start", requireHuman, async (context) =>
    context.json({ url: await xBookmarks.startAuthorization(context.get("principal").userId) }),
  );
  app.get("/v1/x-bookmarks/account", requireHuman, async (context) =>
    context.json({ account: await xBookmarks.getAccount(context.get("principal").userId) }),
  );
  app.get("/v1/x-bookmarks/folders", requireHuman, async (context) =>
    context.json({ folders: await xBookmarks.folders(context.get("principal").userId) }),
  );
  app.put("/v1/x-bookmarks/folder", requireHuman, async (context) =>
    context.json({
      result: await xBookmarks.selectFolder(
        context.get("principal").userId,
        (await parseBody(context, xFolderInputSchema)).folderId,
      ),
    }),
  );
  app.post("/v1/x-bookmarks/sync", requireScope("bookmarks:read"), async (context) =>
    context.json({ result: await xBookmarks.sync(context.get("principal").userId) }),
  );
  app.get("/v1/x-bookmarks", requireScope("bookmarks:read"), async (context) =>
    context.json({
      bookmarks: await xBookmarks.list(
        context.get("principal").userId,
        xBookmarkListQuerySchema.parse(context.req.query()).limit,
      ),
    }),
  );
  app.delete("/v1/x-bookmarks/account", requireHuman, async (context) => {
    await xBookmarks.disconnect(context.get("principal").userId);
    return context.body(null, 204);
  });
}
