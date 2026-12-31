import { describe, expect, it } from "vitest";
import {
  type AutomationHostSurface,
  automationHostOwner,
  automationHostScheduleSchema,
  calendarHostScopes,
  coordinatorHostScopes,
  isCalendarHostScopeSet,
  isManagedMailHostScopeSet,
  isTasksHostScopeSet,
  isTextingRoutineScopeSet,
  managedMailHostScopes,
  tasksHostScopes,
  textingAgentScopes,
  workspaceAgentKeys,
  workspaceAgents,
} from "./index.js";

const host = (
  effectiveScopes: string[],
  type: "recurring" | "scheduled" | "event",
  hostSurface: AutomationHostSurface = type === "recurring"
    ? "codex_desktop"
    : "claude_code_routine",
) => ({ effectiveScopes, trigger: { type }, hostSurface });

describe("workspace agent registry", () => {
  it("lists one agent per workspace plus the coordinator", () => {
    expect(workspaceAgentKeys).toEqual([
      "finances",
      "mail",
      "tasks",
      "calendar",
      "notes",
      "coordinator",
    ]);
    for (const key of workspaceAgentKeys) {
      expect(workspaceAgents[key].key).toBe(key);
      expect(workspaceAgents[key].owns.length).toBeGreaterThan(0);
    }
  });

  it("speaks as one lowercase name per agent", () => {
    for (const key of workspaceAgentKeys) {
      expect(workspaceAgents[key].name).toBe(workspaceAgents[key].name.toLowerCase());
    }
    expect(workspaceAgents.coordinator.name).toBe("nohmi");
  });
});

describe("automationHostOwner", () => {
  it("keeps Finance's rule: any trigger with finances:maintain", () => {
    for (const type of ["recurring", "scheduled", "event"] as const) {
      expect(automationHostOwner(host(["finances:read", "finances:maintain"], type))).toBe(
        "finances",
      );
    }
  });

  it("keeps Mail's rule: exactly mail:read and mail:write, never event-driven", () => {
    expect(automationHostOwner(host(["mail:write", "mail:read"], "scheduled"))).toBe("mail");
    expect(automationHostOwner(host(["mail:read", "mail:write"], "recurring"))).toBe("mail");
    expect(automationHostOwner(host(["mail:read", "mail:write"], "event"))).toBeNull();
    expect(automationHostOwner(host(["mail:read"], "scheduled"))).toBeNull();
    expect(automationHostOwner(host(["mail:read", "mail:write", "tasks:read"], "scheduled"))).toBe(
      null,
    );
  });

  it("recognizes the coordinator by its exact scope set on a schedule", () => {
    const scopes = [...coordinatorHostScopes].reverse();
    expect(automationHostOwner(host(scopes, "recurring"))).toBe("coordinator");
    expect(automationHostOwner(host(scopes, "scheduled"))).toBe("coordinator");
    expect(automationHostOwner(host(scopes, "event"))).toBeNull();
    expect(automationHostOwner(host(scopes.slice(1), "recurring"))).toBeNull();
    // A coordinator grant never reads as Finance's: it holds no finances:maintain.
    expect(coordinatorHostScopes).not.toContain("finances:maintain");
  });

  it("recognizes the Calendar agent by its exact scope set on a schedule", () => {
    const scopes = [...calendarHostScopes].reverse();
    expect(isCalendarHostScopeSet(scopes)).toBe(true);
    expect(automationHostOwner(host(scopes, "recurring"))).toBe("calendar");
    expect(automationHostOwner(host(scopes, "scheduled"))).toBe("calendar");
    expect(automationHostOwner(host(scopes, "event"))).toBeNull();
    expect(automationHostOwner(host([...scopes, "mail:write"], "recurring"))).toBeNull();
    expect(automationHostOwner(host(scopes.slice(1), "recurring"))).toBeNull();
    // Calendar reads Mail and Tasks but never writes them.
    expect(calendarHostScopes).not.toContain("mail:write");
    expect(calendarHostScopes).not.toContain("tasks:write");
    expect(isCalendarHostScopeSet([...coordinatorHostScopes])).toBe(false);
  });

  it("recognizes the Tasks agent by its exact scope set on a schedule", () => {
    const scopes = [...tasksHostScopes].reverse();
    expect(isTasksHostScopeSet(scopes)).toBe(true);
    expect(automationHostOwner(host(scopes, "recurring"))).toBe("tasks");
    expect(automationHostOwner(host(scopes, "scheduled"))).toBe("tasks");
    expect(automationHostOwner(host(scopes, "event"))).toBeNull();
    expect(automationHostOwner(host([...scopes, "mail:write"], "recurring"))).toBeNull();
    expect(automationHostOwner(host(scopes.slice(1), "recurring"))).toBeNull();
    // Tasks reads Mail, Calendar and Reminders but never writes them.
    for (const scope of ["mail:write", "calendar:write", "reminders:write"])
      expect(tasksHostScopes).not.toContain(scope);
    expect(isTasksHostScopeSet([...calendarHostScopes])).toBe(false);
  });

  it("keeps the texting reply routine: exact scopes, event trigger, Claude routine", () => {
    const scopes = ["texting:read", "texting:write", "texting:execute"];
    expect(automationHostOwner(host(scopes, "event"))).toBe("texting");
    expect(automationHostOwner(host(scopes, "event", "codex_desktop"))).toBeNull();
    expect(automationHostOwner(host(scopes, "scheduled"))).toBeNull();
  });

  it("refuses agents whose registration has not landed", () => {
    expect(automationHostOwner(host(["tasks:read", "today:publish"], "scheduled"))).toBeNull();
    expect(automationHostOwner(host(["calendar:read"], "scheduled"))).toBeNull();
    expect(automationHostOwner(host(["calendar:read", "calendar:write"], "scheduled"))).toBeNull();
    expect(automationHostOwner(host(["today:read", "today:publish"], "scheduled"))).toBeNull();
  });

  it("keeps the exported scope-set helpers", () => {
    expect(isManagedMailHostScopeSet(["mail:write", "mail:read"])).toBe(true);
    expect(isManagedMailHostScopeSet(["mail:read"])).toBe(false);
    expect(isTextingRoutineScopeSet(["texting:execute", "texting:read", "texting:write"])).toBe(
      true,
    );
  });
});

describe("stored schedule compatibility", () => {
  const scheduled = {
    id: "00000000-0000-4000-8000-000000000001",
    tenantAuthorizationConnectionId: "00000000-0000-4000-8000-000000000002",
    label: "Upkeep",
    hostSurface: "claude_code_routine",
    hostAutomationId: "routine",
    trigger: { type: "scheduled", localTimes: ["08:00"], timeZone: "UTC" },
    state: "active",
    nextExpectedAt: "2026-12-12T08:00:00.000Z",
    lastObservedAt: null,
    version: 1,
    createdAt: "2026-12-11T08:00:00.000Z",
    updatedAt: "2026-12-11T08:00:00.000Z",
  };
  const recurring = {
    ...scheduled,
    hostSurface: "codex_desktop",
    trigger: {
      type: "recurring",
      recurrence: { type: "interval", everyMinutes: 60, timeZone: "UTC" },
    },
  };
  const event = {
    ...scheduled,
    trigger: { type: "event", expectedMaximumLatencyMinutes: 5 },
    nextExpectedAt: null,
  };

  it("keeps the public scope tuples minimal and in storage order", () => {
    expect(managedMailHostScopes).toEqual(["mail:read", "mail:write"]);
    expect(textingAgentScopes).toEqual(["texting:read", "texting:write", "texting:execute"]);
  });

  it("preserves normalized grants, including Finance precedence without adding permissions", () => {
    for (const schedule of [recurring, scheduled, event]) {
      const effectiveScopes = ["mail:read", "mail:write", "finances:maintain"];
      const parsed = automationHostScheduleSchema.parse({ ...schedule, effectiveScopes });
      expect(automationHostOwner(parsed)).toBe("finances");
      expect(parsed.effectiveScopes).toEqual(effectiveScopes);
    }
    for (const schedule of [recurring, scheduled]) {
      const parsed = automationHostScheduleSchema.parse({
        ...schedule,
        effectiveScopes: ["mail:write", "mail:read", "mail:write"],
      });
      expect(automationHostOwner(parsed)).toBe("mail");
      expect(parsed.effectiveScopes).toEqual(["mail:write", "mail:read"]);
    }
    const reply = automationHostScheduleSchema.parse({
      ...event,
      effectiveScopes: ["texting:execute", "texting:write", "texting:read"],
    });
    expect(automationHostOwner(reply)).toBe("texting");
  });

  it("uses stored scopes even when a display label suggests a different owner", () => {
    for (const label of ["Manage Mail", "Mail agent", "Finance"]) {
      const mail = automationHostScheduleSchema.parse({
        ...scheduled,
        label,
        effectiveScopes: ["mail:write", "mail:read"],
      });
      expect(automationHostOwner(mail)).toBe("mail");

      const unrecognized = { ...mail, effectiveScopes: ["mail:read", "tasks:read"] };
      expect(automationHostOwner(unrecognized)).toBeNull();
      expect(automationHostScheduleSchema.safeParse(unrecognized).success).toBe(false);
    }
  });

  it("never treats a mixed Finance event as a dedicated texting routine", () => {
    const mixed = automationHostScheduleSchema.parse({
      ...event,
      effectiveScopes: [...textingAgentScopes, "finances:maintain"],
    });
    expect(automationHostOwner(mixed)).toBe("finances");
    expect(isTextingRoutineScopeSet(mixed.effectiveScopes)).toBe(false);

    const extra = [...textingAgentScopes, "mail:read"];
    expect(automationHostOwner(host(extra, "event"))).toBeNull();
    expect(isTextingRoutineScopeSet(extra)).toBe(false);
  });

  it("reports invalid grants on effectiveScopes even when the schedule itself is valid", () => {
    for (const [schedule, effectiveScopes] of [
      [scheduled, ["finances:read"]],
      [scheduled, ["mail:read", "mail:read"]],
      [recurring, [...managedMailHostScopes, "tasks:read"]],
      [event, managedMailHostScopes],
      [scheduled, textingAgentScopes],
      [event, ["texting:read", "texting:write"]],
      [event, [...textingAgentScopes, "mail:read"]],
      [scheduled, ["tasks:read"]],
      [scheduled, ["calendar:read"]],
      [scheduled, ["today:read", "today:publish"]],
    ] as const) {
      const result = automationHostScheduleSchema.safeParse({ ...schedule, effectiveScopes });
      expect(result.error?.issues).toMatchObject([{ code: "custom", path: ["effectiveScopes"] }]);
    }
  });

  it("rejects incompatible surfaces even with recognized grants", () => {
    for (const schedule of [scheduled, event, recurring]) {
      const hostSurface = schedule === recurring ? "claude_code_routine" : "codex_desktop";
      const effectiveScopes = schedule === event ? textingAgentScopes : managedMailHostScopes;
      expect(
        automationHostScheduleSchema.safeParse({ ...schedule, hostSurface, effectiveScopes })
          .success,
      ).toBe(false);
    }
  });
});
