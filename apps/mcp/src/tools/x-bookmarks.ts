import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

export function registerXBookmarkTools(server: McpServer, api: PersonalOsApiClient): void {
  server.registerTool(
    "list_x_bookmarks",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "List synchronized posts from the user's selected X bookmark folder, newest first. Returns at most limit (up to 100) and has no next page, so a full list may leave out older posts. Use each post URL as source attribution when proposing a calendar event; do not create an event until its date and time are definite.",
      inputSchema: z.object({ limit: z.number().int().min(1).max(100).default(50) }),
      title: "List X bookmarks",
    },
    async ({ limit }) => apiResult(() => api.listXBookmarks(limit)),
  );

  server.registerTool(
    "sync_x_bookmarks",
    {
      annotations: { idempotentHint: true, openWorldHint: false, readOnlyHint: true },
      description:
        "Refresh the selected X bookmark folder into nohmi. This reads X only and never changes X.",
      inputSchema: z.object({}),
      title: "Sync X bookmarks",
    },
    async () => apiResult(async () => ({ changed: await api.syncXBookmarks() })),
  );
}
