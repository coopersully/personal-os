import { describe, expect, it } from "vitest";
import {
  agentAccessOptions,
  chosenAccessScopes,
  packAuthorizeRequest,
  unpackAuthorizeRequest,
} from "./agent-access-choice.js";
import { type AccessScope, accessScopeSchema } from "./auth.js";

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
