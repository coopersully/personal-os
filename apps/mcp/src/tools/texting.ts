import type { McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  textingAgentCheckpointSchema,
  textingAgentClaimSchema,
  textingAgentReplySchema,
  textWorkspaceSchema,
} from "@personal-os/domain";
import { z } from "zod";
import { apiResult } from "../tool-result.js";

export function registerTextingTools(
  server: McpServer,
  api: PersonalOsApiClient,
  timeZone: string,
) {
  server.registerTool(
    "claim_texting_agent_run",
    {
      annotations: { openWorldHint: false, readOnlyHint: false, idempotentHint: true },
      title: "Claim SMS conversation work",
      description:
        "Claim the exact run ID supplied by a nohmi_texting_ready routine trigger using a fresh invocation UUID. Reuse that UUID only within this invocation. Returns the fixed inbound batch, pending work from earlier sessions and API-owned instructions. A competing invocation cannot take this run. Domain APIs retain all action authority.",
      inputSchema: { runId: z.uuid(), ...textingAgentClaimSchema.shape },
    },
    async ({ runId, ...input }) => apiResult(() => api.claimTextingAgentRun(runId, input)),
  );
  server.registerTool(
    "checkpoint_texting_agent_run",
    {
      annotations: { openWorldHint: false, readOnlyHint: false, idempotentHint: true },
      title: "Save SMS work progress",
      description:
        "Save pending work before an action and its domain record or operation references afterward. Completed work cannot be overwritten. These are agent reports; domain receipts are the authority for actual effects. Retain stable domain/key identities across sessions. Classify every saved inbound message with annotations (messageId, workspaces and optional replyToMessageIds) before replying; an empty workspace list means general.",
      inputSchema: { runId: z.uuid(), ...textingAgentCheckpointSchema.shape },
    },
    async ({ runId, ...input }) => apiResult(() => api.checkpointTextingAgentRun(runId, input)),
  );
  server.registerTool(
    "reply_to_texting_agent_run",
    {
      annotations: { openWorldHint: true, readOnlyHint: false, idempotentHint: true },
      title: "Reply to SMS conversation work",
      description:
        "Record a concise topic-specific SMS reply, workspace tags and reply references atomically. Use distinct stable replyKey values and final:false for intermediate replies (at most four); final:true completes the run. Retry only with the same invocation, replyKey and identical content; an uncertain send is never repeated. Preserve blocked or uncertain workspace outcomes honestly. Do not also send_text_message for the same run.",
      inputSchema: { runId: z.uuid(), ...textingAgentReplySchema.shape },
    },
    async ({ runId, ...input }) => apiResult(() => api.replyToTextingAgentRun(runId, input)),
  );
  server.registerTool(
    "get_texting_finance_reply_status",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read the redacted status of one signed Finance SMS reply by its inbound message ID. Requires both Texting and Finance read access. This does not retry work or send a text.",
      inputSchema: {
        inboundMessageId: z.uuid().describe("Exact local ID of the inbound SMS message."),
      },
      title: "Get Finance SMS reply status",
    },
    async ({ inboundMessageId }) =>
      apiResult(() => api.getFinanceTextReplyStatus(inboundMessageId)),
  );

  server.registerTool(
    "read_text_conversation",
    {
      annotations: { openWorldHint: false, readOnlyHint: true },
      description:
        "Read the person's texts with nohmi, newest page first, and whether texting is set up. Read it before answering a text: pass the returned conversationReceipt to send_text_message, and read again if it expires or the conversation changes. When hasEarlierMessages is true, page back with beforeCursor.",
      inputSchema: {
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(100)
          .describe("Recent messages to return. Use 100 unless the thread is known to be short."),
        beforeCursor: z
          .string()
          .min(1)
          .optional()
          .describe(
            "Read older messages: pass earlierCursor from a previous result while hasEarlierMessages is true. A cursor read returns no send receipt; read the latest messages again before sending.",
          ),
      },
      title: "Read text conversation",
    },
    async (input) => apiResult(() => api.getTextConversation(timeZone, input)),
  );

  server.registerTool(
    "send_text_message",
    {
      annotations: { openWorldHint: true },
      description:
        "Text the person on their own verified phone, the only number nohmi texts. Say it in one short, plain message. One call is enough to tell them something. To answer a text they sent, call read_text_conversation first and pass its conversationReceipt. Three segments need necessity; a longer text is refused once with a token to confirm it; over 10 is refused. Limits: 6 an hour, 15 a day. If delivery is uncertain, read the conversation instead of sending again.",
      inputSchema: {
        workspaces: z
          .array(textWorkspaceSchema)
          .max(4)
          .optional()
          .describe(
            "Related workspaces; use [] for general conversation. Tag each message explicitly.",
          ),
        replyToMessageIds: z
          .array(z.uuid())
          .max(25)
          .optional()
          .describe("Original messages this reply answers, from this owner conversation."),
        body: z.string().min(1).max(1600).describe("Final concise text, without a nohmi prefix."),
        contentKind: z
          .enum([
            "concise",
            "essential_context",
            "structured_data",
            "requested_large_content",
            "safety_critical",
          ])
          .default("concise"),
        conversationReceipt: z
          .string()
          .min(1)
          .optional()
          .describe(
            "From read_text_conversation. Needed only when the person has texted since the last text to them.",
          ),
        exceptionalLengthToken: z
          .string()
          .optional()
          .describe("Retry token returned only after the exceptional 7–10 segment stop."),
        lengthReviewToken: z
          .string()
          .optional()
          .describe("Retry token returned after the 4–6 segment review stop."),
        necessity: z
          .string()
          .max(240)
          .optional()
          .describe("Why three or more segments are truly necessary."),
        seriesId: z.string().uuid().optional(),
        seriesPart: z.number().int().min(1).max(3).optional(),
        seriesTotal: z.number().int().min(2).max(3).optional(),
      },
      title: "Send text message",
    },
    async (input) => apiResult(() => api.sendTextMessage(timeZone, input)),
  );
}
