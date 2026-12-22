import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

const read = {
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
  readOnlyHint: true,
} as const;

/** Read-only tracker and observation adapters. Writes stay human-only until agent grants exist. */
export function registerObservationTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "list_trackers",
    {
      annotations: read,
      description:
        "List the person's trackers (habits and check-ins) with each one's kind, unit and archive state. Sensitive trackers are never listed to agents. Use a tracker's id with list_observation_history.",
      inputSchema: z.object({}),
      title: "List trackers",
    },
    async () => apiResult(() => api.listTrackers()),
  );

  server.registerTool(
    "list_habits",
    {
      annotations: read,
      description:
        "List the person's habits with each one's weekly target in days, this week's days and entries, pause and archive state, and any suggested time for a habit that is behind. An open day has nothing recorded: never call it missed, never mention streaks, and never treat a planned Task or calendar event as a logged day. Private habits are never listed. Only the person creates habits, changes targets, logs days or answers a suggestion.",
      inputSchema: z.object({}),
      title: "List habits",
    },
    async () => apiResult(() => api.listHabits()),
  );

  server.registerTool(
    "list_observation_history",
    {
      annotations: read,
      description:
        'Read the latest recorded entry for each observation on up to 20 trackers, with a total when exactly one numeric tracker is requested. If coverage is "restricted", at least one tracker was withheld and total is null: never describe withheld or missing data as zero, and never infer a missed day from a missing entry.',
      inputSchema: z.object({
        trackerIds: z.array(z.uuid()).min(1).max(20),
        search: z.string().trim().max(200).optional(),
      }),
      title: "List observation history",
    },
    async (input) =>
      apiResult(() =>
        api.listObservationHistory({
          trackerIds: input.trackerIds,
          ...(input.search ? { search: input.search } : {}),
        }),
      ),
  );
}
