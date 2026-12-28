import { calendarHostScopes, coordinatorHostScopes, tasksHostScopes } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";
import {
  assertAgentMutationAllowed,
  assertDirectedAgent,
  parseOptionalBody,
  refuseWorkspaceAgentGeneralWrite,
  requireFeatureAccess,
} from "./support.js";

function principal(
  scopes: Principal["scopes"],
  actorType: Principal["actorType"] = "agent",
): Principal {
  return { actorId: "actor", actorType, scopes, userId: "user" };
}

describe("agent mutation policy", () => {
  it("parses optional JSON bodies consistently", async () => {
    const schema = z.object({ expectedUpdatedAt: z.string().optional() });
    await expect(
      parseOptionalBody({ req: { text: async () => "" } } as never, schema),
    ).resolves.toEqual({});
    await expect(
      parseOptionalBody(
        { req: { text: async () => '{"expectedUpdatedAt":"revision"}' } } as never,
        schema,
      ),
    ).resolves.toEqual({ expectedUpdatedAt: "revision" });
    await expect(
      parseOptionalBody({ req: { text: async () => "{" } } as never, schema),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("lets the person and an agent they direct in, and refuses scheduled agents", () => {
    const check = (scopes: readonly string[], actorType?: Principal["actorType"]) => () =>
      assertDirectedAgent(principal(new Set(scopes) as Principal["scopes"], actorType), [
        "tasks:write",
      ]);
    expect(check([], "user")).not.toThrow();
    expect(check(["tasks:read", "tasks:write"])).not.toThrow();
    expect(check(["tasks:read"])).toThrow("tasks:write");
    expect(check(["tasks:write"], "system" as Principal["actorType"])).toThrow("interactive");
    for (const grant of [tasksHostScopes, calendarHostScopes, coordinatorHostScopes])
      expect(check(grant)).toThrow("interactive");
  });

  it("allows a scoped agent to run a bounded approved rule", () => {
    expect(() => assertAgentMutationAllowed("agent", false, "approved_rule")).not.toThrow();
  });

  it("allows read-only requests and human mutations without an agent rule", () => {
    expect(() => assertAgentMutationAllowed("agent", true, "read_only")).not.toThrow();
    expect(() => assertAgentMutationAllowed("user", false, "approve_each")).not.toThrow();
  });

  it("requires interactive approval for agent mutations outside an approved rule", () => {
    expect(() => assertAgentMutationAllowed("agent", false, "approve_each")).toThrow(AppError);
  });

  it("selects read and write scopes from the shared feature policy", async () => {
    const next = vi.fn();
    const readContext = {
      get: () => principal(new Set(["tasks:read"])),
      req: { method: "GET" },
    };
    await requireFeatureAccess("tasks")(readContext as never, next);
    expect(next).toHaveBeenCalledOnce();

    await requireFeatureAccess("tasks")(
      {
        get: () => principal(new Set(["tasks:write"])),
        req: { method: "POST" },
      } as never,
      next,
    );
    expect(next).toHaveBeenCalledTimes(2);
  });

  it("lets a Finance agent choose the operation while enforcing the Finance write scope", async () => {
    const next = vi.fn();
    await requireFeatureAccess("finances")(
      {
        get: () => principal(new Set(["finances:write"])),
        req: { method: "POST" },
      } as never,
      next,
    );
    expect(next).toHaveBeenCalledOnce();
  });

  it("rejects a request that lacks the feature's selected scope", async () => {
    await expect(
      requireFeatureAccess("reminders")(
        {
          get: () => principal(new Set(["reminders:read"])),
          req: { method: "POST" },
        } as never,
        vi.fn(),
      ),
    ).rejects.toBeInstanceOf(AppError);
  });
});

describe("workspace agent exact grants", () => {
  it("refuses only the agent's own workspace writes on its exact grant", () => {
    const tasksAgent = principal(new Set(tasksHostScopes));
    const calendarAgent = principal(new Set(calendarHostScopes));
    expect(() => refuseWorkspaceAgentGeneralWrite(tasksAgent, "tasks")).toThrow(
      "The Tasks agent changes tasks only through its own cards and close-outs.",
    );
    expect(() => refuseWorkspaceAgentGeneralWrite(calendarAgent, "calendar")).toThrow(
      "The Calendar agent changes Calendar only through its own events and conflict cards.",
    );
    expect(() => refuseWorkspaceAgentGeneralWrite(tasksAgent, "calendar")).not.toThrow();
    expect(() => refuseWorkspaceAgentGeneralWrite(calendarAgent, "tasks")).not.toThrow();
    expect(() =>
      refuseWorkspaceAgentGeneralWrite(
        principal(new Set([...tasksHostScopes, "mail:write"])),
        "tasks",
      ),
    ).not.toThrow();
    expect(() =>
      refuseWorkspaceAgentGeneralWrite(principal(new Set(tasksHostScopes), "user"), "tasks"),
    ).not.toThrow();
  });
});
