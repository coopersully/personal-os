import { expect, it } from "vitest";
import { requireEntitledRoute } from "./account-entitlements.js";

/** Whether an account with only Finances may use a path, as the person or as their agent. */
const opens = (path: string, actorType: "user" | "agent" = "user") => {
  const principal = {
    actorType,
    entitlements: { workspaces: ["finances"] },
    scopes: new Set(["finances:read"]),
  } as unknown as Parameters<typeof requireEntitledRoute>[0];
  try {
    requireEntitledRoute(principal, "GET", path);
    return true;
  } catch {
    return false;
  }
};

it("opens the agents page and balances to a Finances account, and memory to neither", () => {
  expect(opens("/v1/agents/overview")).toBe(true);
  expect(opens("/v1/agents/overview", "agent")).toBe(false);
  expect(opens("/v1/agents/overview/mail")).toBe(false);
  expect(opens("/v1/finances/balance-history")).toBe(true);
  expect(opens("/v1/finances/months")).toBe(true);
  expect(opens("/v1/knowledge/overview")).toBe(false);
  expect(opens("/v1/knowledge/10000000-0000-4000-8000-000000000001/usage")).toBe(false);
  expect(opens("/v1/audit")).toBe(false);
});
