import { describe, expect, it } from "vitest";
import {
  automationHostOwner,
  coordinatorHostScopes,
  isManagedMailHostScopeSet,
  isTextingRoutineScopeSet,
  workspaceAgentKeys,
  workspaceAgents,
} from "./workspace-agents.js";

const host = (
  effectiveScopes: string[],
  type: "recurring" | "scheduled" | "event",
  hostSurface = "claude_code_routine",
) => ({ effectiveScopes, trigger: { type }, hostSurface });

describe("workspace agent registry", () => {
  it("lists one agent per workspace plus the coordinator", () => {
    expect(workspaceAgentKeys).toEqual(["finances", "mail", "tasks", "calendar", "coordinator"]);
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
    expect(automationHostOwner(host(scopes, "scheduled", "codex_desktop"))).toBe("coordinator");
    expect(automationHostOwner(host(scopes, "event"))).toBeNull();
    expect(automationHostOwner(host(scopes.slice(1), "recurring"))).toBeNull();
    // A coordinator grant never reads as Finance's: it holds no finances:maintain.
    expect(coordinatorHostScopes).not.toContain("finances:maintain");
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
