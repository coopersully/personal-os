import type { CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { type PersonalOsToolName, personalOsToolCatalog } from "./tool-catalog.js";
import type { FoundTool } from "./tool-listing.js";
import type { MoreTools } from "./tools/more-tools.js";

const longPattern = 60;

/**
 * The same input, said briefly. The library spells dates and ids out as patterns hundreds of
 * characters long; a named format tells an agent the same. The server still checks every rule.
 */
export function briefSchema(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(briefSchema);
  if (!schema || typeof schema !== "object") return schema;
  const { pattern, ...rest } = schema as Record<string, unknown>;
  const brief = Object.fromEntries(
    Object.entries(rest)
      .filter(([key, value]) => !(key === "maximum" && value === Number.MAX_SAFE_INTEGER))
      .map(([key, value]) => [key, briefSchema(value)]),
  );
  if (typeof pattern === "string") {
    if (pattern.length <= longPattern) brief.pattern = pattern;
    // Without a format of its own, a long pattern with a day and a time is a date and time.
    else if (!brief.format && pattern.includes(")T(?:")) brief.format = "date-time";
    else if (!brief.format) brief.pattern = pattern;
  } else if (pattern !== undefined) brief.pattern = briefSchema(pattern);
  if (Array.isArray(brief.anyOf)) {
    const options = [...new Map(brief.anyOf.map((o) => [JSON.stringify(o), o])).values()];
    if (options.length > 1) brief.anyOf = options;
    else {
      delete brief.anyOf;
      return { ...(options[0] as object), ...brief };
    }
  }
  return brief;
}

type Handler = (request: unknown, context: unknown) => unknown;

/**
 * List only some of the registered tools. The rest stay registered, so a client holding an older
 * list keeps working and a found tool runs through the SDK's own validation. Call this before the
 * first registerTool: that is when the SDK installs its list and call handlers.
 */
export function shortenToolList(
  server: McpServer,
  listed: ReadonlySet<string>,
  available: readonly string[],
): MoreTools {
  const unlisted = new Set(available.filter((name) => !listed.has(name)));
  const install = server.server.setRequestHandler.bind(server.server) as (
    method: string,
    ...rest: unknown[]
  ) => void;
  let list: Handler | undefined;
  let call: Handler | undefined;
  const allTools = async () => {
    const all = (await list?.({ method: "tools/list" }, undefined)) as { tools: FoundTool[] };
    return all.tools.map((tool) => ({ ...tool, inputSchema: briefSchema(tool.inputSchema) }));
  };
  server.server.setRequestHandler = ((method: string, ...rest: unknown[]) => {
    const handler = rest.at(-1) as Handler;
    if (method === "tools/call") call = handler;
    if (method !== "tools/list") return install(method, ...rest);
    list = handler;
    return install(method, ...rest.slice(0, -1), async () => ({
      tools: (await allTools()).filter((tool) => listed.has(tool.name)),
    }));
  }) as typeof server.server.setRequestHandler;

  return {
    find: async () => (await allTools()).filter((tool) => unlisted.has(tool.name)),
    has: (name) => unlisted.has(name),
    isReadOnly: (name) => personalOsToolCatalog[name as PersonalOsToolName]?.readOnly ?? false,
    run: async (name, input, context) =>
      (await call?.(
        { method: "tools/call", params: { arguments: input, name } },
        context,
      )) as CallToolResult,
  };
}
