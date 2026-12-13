import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { ApiClientError, type PersonalOsApiClient } from "@personal-os/api-client";
import type { AccessScope } from "@personal-os/domain";
import { createPersonalOsMcpServer } from "./server.js";
import { availableToolNames, personalOsToolCatalog } from "./tool-catalog.js";

describe("read-only task workspace MCP adapter", () => {
  it("requires both read scopes for mixed discovery, preserving single-domain tools", () => {
    const tasks = availableToolNames(new Set(["tasks:read"]), true);
    expect(tasks).toContain("list_tasks");
    expect(tasks).not.toContain("list_task_workspace");
    const reminders = availableToolNames(new Set(["reminders:read"]), true);
    expect(reminders).toContain("list_reminders");
    expect(reminders).not.toContain("list_task_workspace");
    expect(availableToolNames(new Set(["tasks:read", "reminders:read"]), true)).toContain(
      "list_task_workspace",
    );
    expect((personalOsToolCatalog as Record<string, unknown>).list_task_workspace).toMatchObject({
      readOnly: true,
      policy: "read_only",
      requiredScopes: ["tasks:read", "reminders:read"],
    });
  });

  it("exposes the global page and shared output metadata through the typed MCP protocol", async () => {
    const listTaskWorkspace = vi.fn().mockResolvedValue({ items: [], nextCursor: null, total: 42 });
    const scopes = new Set<AccessScope>(["tasks:read", "reminders:read"]);
    const server = createPersonalOsMcpServer({
      api: { listTaskWorkspace } as unknown as PersonalOsApiClient,
      readOnly: true,
      scopes,
      timeZone: "UTC",
    });
    const client = new Client({ name: "workspace-test", version: "1" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      const tools = await client.listTools();
      const tool = tools.tools.find((item) => item.name === "list_task_workspace");
      expect(tool?.annotations).toMatchObject({
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
        readOnlyHint: true,
      });
      const result = await client.callTool({
        name: "list_task_workspace",
        arguments: { view: "upcoming", sort: "priority", limit: 10 },
      });
      expect(result.structuredContent).toMatchObject({
        result: { items: [], nextCursor: null, total: 42 },
        _nohmi: { domain: "tasks", policy: "read_only", readOnly: true },
      });
      expect(listTaskWorkspace).toHaveBeenCalledWith(
        expect.objectContaining({ view: "upcoming", sort: "priority", limit: 10 }),
      );
      listTaskWorkspace.mockRejectedValueOnce(
        new ApiClientError({
          status: 403,
          code: "forbidden",
          message: "Missing scope",
          requestId: "request-1",
        }),
      );
      const denied = await client.callTool({ name: "list_task_workspace", arguments: {} });
      expect(denied.isError).toBe(true);
      expect(denied.structuredContent).toMatchObject({ error: { code: "forbidden", status: 403 } });
    } finally {
      await client.close();
      await server.close();
    }
  });
});

it("discovers all minimum Tasks bootstrap tools without Reminders or direct writes", () => {
  const names = availableToolNames(new Set(["tasks:read", "today:publish"]), false);
  expect(names).toEqual(
    expect.arrayContaining([
      "get_tasks_host_setup",
      "register_tasks_host",
      "list_tasks",
      "get_task",
      "report_tasks_check",
      "propose_task_suggestion",
      "propose_schedule_decision",
    ]),
  );
  for (const name of ["list_task_workspace", "update_task", "create_task"])
    expect(names).not.toContain(name);
  expect(availableToolNames(new Set(["tasks:read"]), false)).not.toContain("report_tasks_check");
});

it("registers, reads and reports through the minimum-grant MCP transport", async () => {
  const api = {
    registerTasksHost: vi.fn().mockResolvedValue({ bootstrap: "Read open Tasks" }),
    listTasks: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    reportTasksCheck: vi.fn().mockResolvedValue({ schedule: { state: "active" } }),
  };
  const server = createPersonalOsMcpServer({
    api: api as unknown as PersonalOsApiClient,
    scopes: new Set(["tasks:read", "today:publish"]),
    timeZone: "UTC",
  });
  const client = new Client({ name: "tasks-check", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  await client.connect(a);
  try {
    const input = {
      hostSurface: "claude_code_routine",
      hostAutomationId: "routine",
      trigger: { type: "scheduled", timeZone: "America/Chicago", localTimes: ["08:00"] },
    };
    const report = {
      scheduleId: "12340000-0000-4000-8000-000000000001",
      expectedVersion: 1,
      observedAt: "2026-12-12T14:00:00Z",
    };
    for (const [name, args] of [
      ["register_tasks_host", input],
      ["list_tasks", { lifecycle: "open" }],
      ["report_tasks_check", report],
    ] as const) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
    }
    expect(api.registerTasksHost).toHaveBeenCalledWith(input);
    expect(api.listTasks).toHaveBeenCalled();
    expect(api.reportTasksCheck).toHaveBeenCalledWith(report);
  } finally {
    await client.close();
    await server.close();
  }
});
