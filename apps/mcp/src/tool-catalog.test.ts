import { calendarHostScopes, tasksHostScopes } from "@personal-os/domain";
import { availableToolNames, personalOsToolCatalog } from "./tool-catalog.js";

describe("Tasks and Calendar agent exact grants", () => {
  it("hides the general Task writes from the Tasks agent and keeps its own", () => {
    const tools = availableToolNames(new Set(tasksHostScopes), false);
    for (const general of [
      "create_task",
      "update_task",
      "complete_task",
      "reopen_task",
      "cancel_task",
      "trash_task",
      "move_task",
      "assign_task",
      "create_task_list",
      "create_task_project",
      "answer_tasks_agent_item",
    ])
      expect(tools).not.toContain(general);
    expect(tools).toEqual(
      expect.arrayContaining([
        "suggest_task_from_mail",
        "close_out_task",
        "ask_about_stale_task",
        "plan_week_tasks",
        "undo_tasks_agent_item",
        "list_tasks",
        "get_task",
        "register_workspace_agent",
        "process_workspace_chat",
      ]),
    );
    // A broader grant is not the Tasks agent; its general writes stay.
    expect(availableToolNames(new Set([...tasksHostScopes, "mail:write"]), false)).toContain(
      "create_task",
    );
  });

  it("hides the general Calendar writes from the Calendar agent and keeps its own", () => {
    const tools = availableToolNames(new Set(calendarHostScopes), false);
    for (const general of [
      "create_event",
      "update_event",
      "delete_event",
      "restore_event",
      "block_event",
      "create_calendar",
      "set_calendar_selection",
    ])
      expect(tools).not.toContain(general);
    expect(tools).toEqual(
      expect.arrayContaining([
        "add_calendar_event_from_mail",
        "surface_calendar_conflict",
        "undo_calendar_agent_event",
        "list_events",
        "preview_calendar_commitment",
      ]),
    );
  });
});

describe("Finance maintenance MCP catalog", () => {
  it("declares the complete-workspace Finance intents with least-privilege metadata", () => {
    expect(personalOsToolCatalog.get_finance_status).toMatchObject({
      domain: "finances",
      idempotent: true,
      openWorld: false,
      policy: "read_only",
      readOnly: true,
      requiredScopes: ["finances:read"],
      stage: "inspect",
    });
    expect(personalOsToolCatalog.maintain_finances).toMatchObject({
      domain: "finances",
      idempotent: false,
      openWorld: false,
      policy: "approved_rule",
      readOnly: false,
      requiredScopes: ["finances:maintain"],
      stage: "commit",
    });
    expect(personalOsToolCatalog.answer_finance_question).toMatchObject({
      destructive: true,
      policy: "approve_each",
      readOnly: false,
      requiredScopes: ["finances:write"],
      stage: "commit",
    });
    expect(personalOsToolCatalog.resolve_finance_review).toMatchObject({
      destructive: true,
      policy: "approve_each",
    });
  });

  it("lets an authorized agent record and undo stated categories like agent categorization", () => {
    const execute = ["finances:read", "finances:write", "finances:execute"];
    expect(personalOsToolCatalog.apply_finance_categorizations.policy).toBe("approved_rule");
    expect(personalOsToolCatalog.record_finance_stated_decisions).toMatchObject({
      policy: "approved_rule",
      readOnly: false,
      requiredScopes: execute,
      stage: "commit",
    });
    expect(personalOsToolCatalog.undo_finance_stated_decision).toMatchObject({
      policy: "approved_rule",
      readOnly: false,
      requiredScopes: execute,
      stage: "recover",
    });
  });

  it("advertises Finance intents only to authorized writable connections", () => {
    expect(availableToolNames(new Set(["finances:read"]), false)).toContain("get_finance_status");
    expect(availableToolNames(new Set(["finances:read"]), false)).not.toContain(
      "maintain_finances",
    );
    expect(availableToolNames(new Set(["finances:write"]), false)).not.toContain(
      "maintain_finances",
    );
    expect(availableToolNames(new Set(["finances:maintain"]), false)).toContain(
      "maintain_finances",
    );
    expect(availableToolNames(new Set(["finances:maintain"]), true)).not.toContain(
      "maintain_finances",
    );
    expect(availableToolNames(new Set(), false)).not.toEqual(
      expect.arrayContaining(["get_finance_status", "maintain_finances"]),
    );
  });
});

describe("exact Finance SMS reply status MCP catalog", () => {
  it("requires both read scopes for discovery, including read-only connections", () => {
    expect(personalOsToolCatalog.get_texting_finance_reply_status).toMatchObject({
      domain: "texting",
      policy: "read_only",
      readOnly: true,
      requiredScopes: ["texting:read", "finances:read"],
      scopeMatch: "all",
      stage: "inspect",
    });
    for (const scopes of [[], ["texting:read"], ["finances:read"]] as const) {
      expect(availableToolNames(new Set(scopes), false)).not.toContain(
        "get_texting_finance_reply_status",
      );
      expect(availableToolNames(new Set(scopes), true)).not.toContain(
        "get_texting_finance_reply_status",
      );
    }
    const both = new Set(["texting:read", "finances:read"] as const);
    expect(availableToolNames(both, false)).toContain("get_texting_finance_reply_status");
    expect(availableToolNames(both, true)).toContain("get_texting_finance_reply_status");
    expect(availableToolNames(both, false)).not.toContain("maintain_texting");
    expect(availableToolNames(both, false)).not.toContain("get_texting_status");
  });
});

it("exposes SMS work only with all Texting grants and removes it in read-only mode", () => {
  for (const name of [
    "claim_texting_agent_run",
    "checkpoint_texting_agent_run",
    "reply_to_texting_agent_run",
  ]) {
    expect(
      availableToolNames(new Set(["texting:read", "texting:write", "texting:execute"]), false),
    ).toContain(name);
    expect(availableToolNames(new Set(["texting:read", "texting:write"]), false)).not.toContain(
      name,
    );
    expect(
      availableToolNames(new Set(["texting:read", "texting:write", "texting:execute"]), true),
    ).not.toContain(name);
  }
});

describe("knowledge scope discovery", () => {
  it("requires both write grants and makes only reads visible in read-only sessions", () => {
    const reads = [
      "dream_memories",
      "get_context_for_intent",
      "get_knowledge",
      "search_user_knowledge",
    ];
    const writes = [
      "merge_knowledge_tags",
      "record_memory_use",
      "save_knowledge",
      "update_knowledge",
    ];
    const knowledgeTools = (scopes: Parameters<typeof availableToolNames>[0], readOnly: boolean) =>
      availableToolNames(scopes, readOnly)
        .filter((name) => personalOsToolCatalog[name].domain === "knowledge")
        .sort();
    for (const scopes of [[], ["knowledge:read"], ["knowledge:write"], ["tasks:write"]] as const) {
      expect(knowledgeTools(new Set(scopes), false)).toEqual(
        scopes.some((scope) => scope === "knowledge:read") ? reads : [],
      );
    }
    const both = new Set(["knowledge:read", "knowledge:write"] as const);
    expect(knowledgeTools(both, false)).toEqual([...reads, ...writes].sort());
    expect(knowledgeTools(both, true)).toEqual(reads);
    expect(personalOsToolCatalog.update_knowledge).toMatchObject({
      requiredScopes: ["knowledge:read", "knowledge:write"],
      policy: "approved_rule",
      destructive: true,
      readOnly: false,
    });
  });
});
