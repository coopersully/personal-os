import type { McpServer } from "@modelcontextprotocol/server";
import { guideIndex, guidePageText, guideTopics } from "@personal-os/domain";
import { z } from "zod";

/** The same short pages people read in Settings, one at a time, so none of them is carried unread. */
export function registerGuideTool(server: McpServer) {
  server.registerTool(
    "read_nohmi_guide",
    {
      description: `Open one short page on how a part of nohmi works, what it is for and which tools to use. Read only the page you need. ${guideIndex}.`,
      inputSchema: z.object({ topic: z.enum(guideTopics) }),
      title: "Read how nohmi works",
    },
    async ({ topic }) => {
      const page = guidePageText(topic);
      return {
        content: [{ text: page, type: "text" as const }],
        structuredContent: { ok: true, result: { topic } },
      };
    },
  );
}
