import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { z } from "zod";
import { type FoundTool, searchTools, turnedOffHint, unheldMatch } from "../tool-listing.js";
import { result } from "../tool-result.js";

export type MoreTools = {
  /** Every tool this connection may use that is not in its list. */
  find: () => Promise<readonly FoundTool[]>;
  has: (name: string) => boolean;
  isReadOnly: (name: string) => boolean;
  /** Runs one through the same validation, permissions and approval as a listed tool. */
  run: (name: string, input: Record<string, unknown>, context: unknown) => Promise<CallToolResult>;
};

const runInput = z.object({
  tool: z.string().min(1).describe("The exact name find_nohmi_tools returned."),
  input: z
    .record(z.string(), z.unknown())
    .default({})
    .describe("The tool's own input, matching the inputSchema find_nohmi_tools returned."),
});

const refuse = (message: string): CallToolResult => ({
  content: [{ text: message, type: "text" }],
  isError: true,
});

/** Reach the tools that are not listed up front. Reading and changing stay separate, so a person can allow one without the other. */
export function registerMoreTools(
  server: McpServer,
  more: MoreTools,
  scopes: ReadonlySet<AccessScope>,
  api: PersonalOsApiClient,
) {
  server.registerTool(
    "find_nohmi_tools",
    {
      description:
        "Find a nohmi tool that is not in your list, such as rituals, habits, mail rules, budgets, recurring bills, projects, templates, saved views or settings. Say what you want to do in a few words, or give exact tool names. Returns each match with its input and whether to run it with run_nohmi_read or run_nohmi_change.",
      inputSchema: z.object({ query: z.string().trim().min(2).max(400) }),
      title: "Find more nohmi tools",
    },
    async ({ query }) => {
      const tools = await more.find();
      const matches = searchTools(tools, query);
      const area = unheldMatch(scopes, query);
      // The API knows whether the person could turn it on. A search still answers without it.
      const access = area && (await api.getPersonalOsContext().catch(() => undefined))?.access;
      const turnedOff = area && access?.turnedOff?.includes(area) ? area : undefined;
      return result({
        ...(turnedOff ? { turnedOff: { area: turnedOff, next: turnedOffHint } } : {}),
        matches: matches.map((tool) => ({
          name: tool.name,
          description: tool.description,
          runWith: more.isReadOnly(tool.name) ? "run_nohmi_read" : "run_nohmi_change",
          inputSchema: tool.inputSchema,
        })),
        ...(matches.length
          ? {}
          : { next: "Nothing matched. Try other words, or check what this connection may do." }),
      });
    },
  );
  const run = async (
    { tool, input }: z.infer<typeof runInput>,
    context: unknown,
    readOnly: boolean,
  ) => {
    if (!more.has(tool))
      return refuse(
        `${tool} is not one of the tools find_nohmi_tools returns. Call it directly if it is in your list; otherwise search again.`,
      );
    if (more.isReadOnly(tool) !== readOnly)
      return refuse(
        `${tool} ${readOnly ? "changes something. Run it with run_nohmi_change" : "only reads. Run it with run_nohmi_read"}.`,
      );
    return more.run(tool, input, context);
  };
  server.registerTool(
    "run_nohmi_read",
    {
      description:
        "Run a tool found with find_nohmi_tools that only reads or previews. Refuses any tool that changes something.",
      inputSchema: runInput,
      title: "Read with another nohmi tool",
    },
    (args, context) => run(args, context, true),
  );
  server.registerTool(
    "run_nohmi_change",
    {
      description:
        "Run a tool found with find_nohmi_tools that changes something. nohmi applies the same access and approval as for any other change.",
      inputSchema: runInput,
      title: "Change with another nohmi tool",
    },
    (args, context) => run(args, context, false),
  );
}
