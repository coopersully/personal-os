import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import { idSchema, runComputerActionSchema } from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

/** The person's own computers, as far as they let this app reach each one. */
export function registerComputerTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "list_computers",
    {
      title: "Look at the person's computers",
      description:
        "Every computer the person lets this app see: whether it is on, storage and when it fills up, memory, processor, temperature, battery, updates, backups, files that could be cleared, what can be done to it now, and what happened lately. When on is false, every number is from lastSeenAt. An empty list means none are added, or this app is off for all of them; the person changes that in nohmi, in Settings, Devices.",
      inputSchema: z.object({}).strict(),
    },
    async () => apiResult(() => api.listComputers()),
  );
  server.registerTool(
    "add_computer",
    {
      title: "Get the line that adds a computer",
      description:
        "Returns one line to run on a Mac or a Windows PC that belongs to the person. It installs nohmi's small reporter there. The line works once and expires. Only when the person asks to add that computer; run it there, or give it to them to paste.",
      inputSchema: z.object({}).strict(),
    },
    async () => apiResult(() => api.startComputerPairing()),
  );
  server.registerTool(
    "run_computer_action",
    {
      title: "Wake, restart or clear files on a computer",
      description:
        "Needs Run for that computer. wake starts right away. restart_nohmi, restart and clear come back as asked: the person gets a yes or no in nohmi and nothing happens before their yes. clear takes the digest of the cleanup list_computers showed, so exactly those files are cleared. Read list_computers again to see how it ended; a computer is awake only once on is true.",
      inputSchema: z
        .object({ computerId: idSchema })
        .extend({
          kind: runComputerActionSchema.shape.kind,
          digest: runComputerActionSchema.shape.digest,
        })
        .strict(),
    },
    async ({ computerId, ...input }) =>
      apiResult(() => api.runComputerAction(computerId, runComputerActionSchema.parse(input))),
  );
}
