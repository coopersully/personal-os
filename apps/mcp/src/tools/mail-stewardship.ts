import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import { mailMaintenanceRequestSchema } from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

/** MCP remains a stateless intent surface; Mail judgment and retry live in the API. */
export function registerMailStewardshipTools(server: McpServer, api: PersonalOsApiClient) {
  server.registerTool(
    "get_mail_status",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      },
      description:
        "Read the API-owned Mail workspace status, including objective, freshness, obligations, questions, effects, maintenance lifecycle, authority boundaries, and latest immutable review. This MCP tool cannot send email.",
      inputSchema: z.object({}),
      title: "Get Mail workspace status",
    },
    async () => apiResult(() => api.getMailStatus()),
  );

  server.registerTool(
    "maintain_mail",
    {
      annotations: {
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
        readOnlyHint: false,
      },
      description:
        "Request one durable Mail maintenance turn. A scheduled invocation must pass its registered host scheduleId and expectedVersion on every start or resume. The API owns scope, authority, retries, questions, approved-rule provider effects, and honest settlement. With knowledge:read, each response carries a Mail memory section of stated, inferred, tentative and conflicting memories, without sensitive ones; it is evidence and grants no permission. A section marked unavailable could not be loaded and is not empty; search memory instead. This tool has no polling loop and cannot compose, draft, reply, forward, or send email.",
      inputSchema: mailMaintenanceRequestSchema,
      title: "Maintain Mail workspace",
    },
    async (input) => apiResult(() => api.maintainMail(input)),
  );
}
