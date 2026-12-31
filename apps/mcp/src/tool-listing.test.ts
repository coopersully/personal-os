import { readFileSync } from "node:fs";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  type AccessScope,
  accessScopeSchema,
  coordinatorHostScopes,
  managedMailHostScopes,
} from "@personal-os/domain";
import { z } from "zod";
import { createPersonalOsMcpServer } from "./server.js";
import { availableToolNames, personalOsToolCatalog } from "./tool-catalog.js";
import { listedToolNames, searchTools } from "./tool-listing.js";
import { briefSchema } from "./tool-shortlist.js";

const every = new Set<AccessScope>(accessScopeSchema.options);
/** What a person gives an app on the connect page, before any agent is turned on. */
const ordinary = new Set<AccessScope>(
  accessScopeSchema.options.filter((scope) => /:(read|write)$/.test(scope)),
);

async function connect(scopes: ReadonlySet<AccessScope>, api: Partial<PersonalOsApiClient> = {}) {
  const server = createPersonalOsMcpServer({
    api: api as PersonalOsApiClient,
    listing: "everyday",
    scopes,
    timeZone: "UTC",
  });
  const client = new Client({ name: "listing", version: "1" });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(far), client.connect(near)]);
  return client;
}
const textOf = (value: unknown) => JSON.stringify((value as { content: unknown }).content);

describe("the everyday tool list", () => {
  it("lists a short menu and leaves every other tool one search away", async () => {
    const client = await connect(ordinary);
    const listed = (await client.listTools()).tools.map((tool) => tool.name);
    expect(listed.length).toBeLessThanOrEqual(100);
    expect(listed.sort()).toEqual(listedToolNames(ordinary, false).sort());

    const hidden = availableToolNames(ordinary, false).filter((name) => !listed.includes(name));
    expect(hidden.length).toBeGreaterThan(200);
    for (let at = 0; at < hidden.length; at += 8) {
      const names = hidden.slice(at, at + 8);
      const found = await client.callTool({
        name: "find_nohmi_tools",
        arguments: { query: names.join(" ") },
      });
      const { result } = found.structuredContent as {
        result: { matches: { name: string; runWith: string; inputSchema: unknown }[] };
      };
      expect(result.matches.map((match) => match.name).sort()).toEqual([...names].sort());
      for (const match of result.matches) {
        const { readOnly } = personalOsToolCatalog[match.name as (typeof names)[number]];
        expect(match.runWith).toBe(readOnly ? "run_nohmi_read" : "run_nohmi_change");
        expect(match.inputSchema).toMatchObject({ type: "object" });
      }
    }
    await client.close();
  });

  it("finds a tool from plain words", async () => {
    const client = await connect(ordinary);
    for (const [query, name] of [
      ["set up a morning ritual", "save_ritual"],
      ["create a mail rule", "create_mail_rule"],
      ["recurring bills", "list_finance_recurring_items"],
      ["merge memory tags", "merge_knowledge_tags"],
      ["reminder settings", "update_reminder_settings"],
      ["change an icon or color", "set_icon_and_color"],
      ["archive a project", "archive_task_project"],
    ] as const) {
      const found = await client.callTool({ name: "find_nohmi_tools", arguments: { query } });
      const { result } = found.structuredContent as {
        result: { matches: { name: string }[] };
      };
      expect(
        result.matches.map((match) => match.name),
        query,
      ).toContain(name);
    }
    expect(
      textOf(await client.callTool({ name: "find_nohmi_tools", arguments: { query: "zzzz" } })),
    ).toContain("Nothing matched");
    await client.close();
  });

  it("says which part of nohmi is off instead of only finding something else", async () => {
    const scopes = new Set([...ordinary].filter((scope) => !scope.startsWith("texting:")));
    const client = await connect(scopes, {
      getPersonalOsContext: vi.fn().mockResolvedValue({ access: { turnedOff: ["texting"] } }),
    } as Partial<PersonalOsApiClient>);
    const context = await client.callTool({ name: "get_nohmi_context", arguments: {} });
    expect(context.structuredContent).toMatchObject({
      result: { mcp: { turnedOff: { areas: ["texting"] } } },
    });
    const search = async (query: string) =>
      (await client.callTool({ name: "find_nohmi_tools", arguments: { query } }))
        .structuredContent as { result: { turnedOff?: { area: string } } };
    expect((await search("send a text message")).result.turnedOff?.area).toBe("texting");
    for (const query of ["create a mail rule", "settings", "create page"])
      expect((await search(query)).result.turnedOff, query).toBeUndefined();
    await client.close();

    // An account that can't have it, or an API that can't say, gets no such advice.
    for (const getPersonalOsContext of [
      vi.fn().mockResolvedValue({ access: {} }),
      vi.fn().mockRejectedValue(new Error("offline")),
    ]) {
      const limited = await connect(scopes, {
        getPersonalOsContext,
      } as Partial<PersonalOsApiClient>);
      const found = await limited.callTool({
        name: "find_nohmi_tools",
        arguments: { query: "send a text message" },
      });
      expect(found.isError).toBeFalsy();
      expect(JSON.stringify(found.structuredContent)).not.toContain("turnedOff");
      await limited.close();
    }
  });

  it("runs a found tool with its own checks, reading apart from changing", async () => {
    const listCalendarAgentEvents = vi.fn();
    const listTrackers = vi.fn().mockResolvedValue({ items: [{ id: "one" }] });
    const createMotive = vi.fn().mockResolvedValue({ id: "motive" });
    const client = await connect(ordinary, {
      createMotive,
      listCalendarAgentEvents,
      listTrackers,
    } as Partial<PersonalOsApiClient>);
    const run = (name: string, tool: string, input: Record<string, unknown> = {}) =>
      client.callTool({ name, arguments: { tool, input } });

    const read = await run("run_nohmi_read", "list_trackers");
    expect(read.isError).toBeFalsy();
    expect(read.structuredContent).toMatchObject({
      _nohmi: { domain: personalOsToolCatalog.list_trackers.domain, readOnly: true },
    });
    expect(listTrackers).toHaveBeenCalledOnce();

    const wrongWay = await run("run_nohmi_read", "create_motive", { title: "Rest" });
    expect(wrongWay.isError).toBe(true);
    expect(textOf(wrongWay)).toContain("run_nohmi_change");
    expect(textOf(await run("run_nohmi_change", "list_trackers"))).toContain("run_nohmi_read");
    const invalid = await run("run_nohmi_change", "create_motive", { title: 7 }).catch(String);
    expect(JSON.stringify(invalid)).toContain("Invalid arguments for tool create_motive");
    expect(createMotive).not.toHaveBeenCalled();
    for (const name of ["list_tasks", "run_nohmi_read", "not_a_tool"])
      expect(textOf(await run("run_nohmi_read", name))).toContain("not one of the tools");
    await client.close();
  });

  it("never finds or runs a tool the connection may not use", async () => {
    const client = await connect(new Set<AccessScope>(["mail:read"]));
    const found = await client.callTool({
      name: "find_nohmi_tools",
      arguments: { query: "create_mail_rule" },
    });
    expect(textOf(found)).not.toContain('"name": "create_mail_rule"');
    const run = await client.callTool({
      name: "run_nohmi_change",
      arguments: { tool: "create_mail_rule", input: {} },
    });
    expect(run.isError).toBe(true);
    await client.close();
  });

  it("still answers a client that remembers an unlisted tool by name", async () => {
    const listTrackers = vi.fn().mockResolvedValue({ items: [] });
    const client = await connect(ordinary, { listTrackers } as Partial<PersonalOsApiClient>);
    expect((await client.callTool({ name: "list_trackers", arguments: {} })).isError).toBeFalsy();
    await client.close();
  });

  it("says how many more tools there are instead of naming them all", async () => {
    const client = await connect(ordinary, {
      getPersonalOsContext: vi.fn().mockResolvedValue({}),
    } as Partial<PersonalOsApiClient>);
    const context = await client.callTool({ name: "get_nohmi_context", arguments: {} });
    expect(context.structuredContent).toMatchObject({
      result: { mcp: { moreTools: expect.stringMatching(/^\d+ more through find_nohmi_tools$/) } },
    });
    expect(textOf(context)).not.toContain("save_ritual");
    await client.close();
  });

  it("keeps nohmi's own scheduled agents on their whole exact list", () => {
    const scopes = new Set<AccessScope>(coordinatorHostScopes);
    expect(listedToolNames(scopes, false)).toEqual(availableToolNames(scopes, false));
  });

  // An unattended run cannot be asked to allow a tool, so what its instructions name stays listed.
  it.each([
    ["mail/host-instructions.ts", new Set<AccessScope>(managedMailHostScopes)],
    ["mail/host-instructions.ts", ordinary],
    ["tasks/agent-instructions.ts", ordinary],
    ["calendar/agent-instructions.ts", ordinary],
    ["agents/setup-service.ts", ordinary],
    ["agents/custom-automation-service.ts", ordinary],
    ["agents/coordinator-instructions.ts", every],
    ["finance/automation-prompts.ts", every],
    ["finance/maintenance-intent-service.ts", every],
    ["finance/diagnostics-service.ts", every],
    ["finance/legacy-maintenance-evidence.ts", every],
    ["finance/monthly-work.ts", every],
    ["finance/profile-budget-service.ts", every],
    ["finance/status-service.ts", every],
  ])("lists every tool %s names", (file, scopes) => {
    const text = readFileSync(new URL(`../../api/src/${file}`, import.meta.url), "utf8");
    const named = availableToolNames(scopes, false).filter((name) =>
      new RegExp(`(?<![a-z_])${name}(?![a-z_])`).test(text),
    );
    expect(named.length).toBeGreaterThan(0);
    const listed = new Set(listedToolNames(scopes, false));
    expect(named.filter((name) => !listed.has(name))).toEqual([]);
  });

  it("says dates and ids briefly and keeps every other rule", () => {
    const schema = z.toJSONSchema(
      z.object({
        at: z.union([z.iso.datetime({ offset: true }), z.iso.datetime({ precision: -1 })]),
        id: z.uuid(),
        pattern: z.string().max(5),
        day: z.string().regex(/^\d{4}$/),
        count: z.number().int().min(1),
      }),
    );
    expect(briefSchema(schema)).toMatchObject({
      properties: {
        at: { type: "string", format: "date-time" },
        id: { type: "string", format: "uuid" },
        pattern: { type: "string", maxLength: 5 },
        day: { type: "string", pattern: "^\\d{4}$" },
        count: { type: "integer", minimum: 1 },
      },
      required: ["at", "id", "pattern", "day", "count"],
    });
    expect(JSON.stringify(briefSchema(schema)).length).toBeLessThan(500);
  });

  it("ranks a name match above a description match", () => {
    const tool = (name: string, description: string) => ({ name, description, inputSchema: {} });
    expect(
      searchTools(
        [tool("list_trackers", "Shows each ritual."), tool("save_ritual", "Change one.")],
        "ritual",
      ).map(({ name }) => name),
    ).toEqual(["save_ritual", "list_trackers"]);
  });
});
