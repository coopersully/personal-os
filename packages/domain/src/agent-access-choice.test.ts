import { describe, expect, it } from "vitest";
import {
  agentAccessAreas,
  agentAccessLevels,
  agentAccessOptions,
  changedAccessScopes,
  chosenAccessScopes,
  packAuthorizeRequest,
  turnedOffAreas,
  unpackAuthorizeRequest,
} from "./agent-access-choice.js";
import { type AccessScope, accessScopeSchema, accountSetupWorkspaceSchema } from "./auth.js";

const asked: AccessScope[] = [
  "mail:read",
  "mail:write",
  "mail:execute",
  "tasks:read",
  "tasks:write",
  "goals:read",
  "finances:read",
  "audit:read",
];

describe("access choices", () => {
  it("offers only the levels the app asked for", () => {
    expect(agentAccessOptions(asked)).toEqual([
      { area: "mail", levels: ["off", "read", "change"] },
      { area: "tasks", levels: ["off", "read", "change"] },
      { area: "finances", levels: ["off", "read"] },
      { area: "today", levels: ["off", "read"] },
    ]);
  });
  it("changes only the areas named, and never adds acting without review", () => {
    expect(agentAccessLevels(asked)).toEqual({
      mail: "change",
      tasks: "change",
      finances: "read",
      today: "read",
    });
    // An area that stays on Change keeps what the connection already had there.
    expect(changedAccessScopes(asked, { mail: "change" })).toEqual(
      expect.arrayContaining([...asked]),
    );
    expect(changedAccessScopes(asked, { mail: "read", tasks: "off", today: "off" })).toEqual([
      "mail:read",
      "finances:read",
    ]);
    const everything = Object.fromEntries(
      agentAccessAreas.map((area) => [area, "change" as const]),
    );
    const raised = changedAccessScopes(["mail:read"], everything);
    expect(raised.filter((scope) => scope.endsWith(":execute"))).toEqual([]);
    expect(raised).not.toContain("today:delegate");
    expect(raised).toContain("finances:maintain");
  });
  it("grants nothing beyond the choice", () => {
    expect(chosenAccessScopes(asked, { mail: "read", tasks: "change", finances: "off" })).toEqual([
      "mail:read",
      "tasks:read",
      "tasks:write",
      "goals:read",
    ]);
    expect(chosenAccessScopes(asked, {})).toEqual([]);
  });
  it("grants exactly what was asked when every area is at its highest level", () => {
    const all = accessScopeSchema.options;
    const choice = Object.fromEntries(
      agentAccessOptions(all).map(({ area, levels }) => [area, levels.at(-1)]),
    );
    expect(chosenAccessScopes(all, choice)).toEqual(all);
  });
});

describe("a sign-in request in an address", () => {
  const request = {
    client_id: "a",
    code_challenge: "c".repeat(43),
    code_challenge_method: "S256" as const,
    redirect_uri: "https://claude.ai/cb?x=1&y=é",
    resource: "https://mcp.nohmi.xyz/mcp",
    state: "a+b c%2B/=?ü",
  };
  it("survives being decoded any number of times", () => {
    const token = packAuthorizeRequest(request);
    expect(decodeURIComponent(token)).toBe(token);
    expect(new URLSearchParams(`request=${token}`).get("request")).toBe(token);
    expect(unpackAuthorizeRequest(token)).toEqual(request);
  });
  it("refuses a missing, cut or foreign token", () => {
    for (const token of [null, "", "%%%", packAuthorizeRequest(request).slice(0, 40)])
      expect(unpackAuthorizeRequest(token)).toBeNull();
  });
});

it("names only what the person could turn on", () => {
  const every = [...accountSetupWorkspaceSchema.options];
  const off = turnedOffAreas(["mail:read", "tasks:write"], every, ["calendar"]);
  expect(off).toContain("texting");
  expect(off).toContain("finances");
  for (const area of ["mail", "tasks", "calendar"]) expect(off).not.toContain(area);
  // An account limited to Finances has nothing else to give.
  expect(turnedOffAreas(["finances:read"], ["finances"])).toEqual([]);
});
