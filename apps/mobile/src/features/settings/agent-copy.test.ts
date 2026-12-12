import { expect, it } from "vitest";
import { areaLabel, permissionLines, scopeGroups } from "./agent-copy";

it("orders unknown areas and verbs after known ones and keeps a bare scope as written", () => {
  const scopes = ["zeta:read", "alpha:frob", "plain", "mail:zap", "mail:read", "mail:bop"];
  expect(scopeGroups(scopes).map((group) => [group.area, group.scopes])).toEqual([
    ["mail", ["mail:read", "mail:bop", "mail:zap"]],
    ["alpha", ["alpha:frob"]],
    ["plain", ["plain"]],
    ["zeta", ["zeta:read"]],
  ]);
  expect(permissionLines(scopes)).toEqual([
    `${areaLabel("mail")}: read, bop, zap`,
    "Alpha: frob",
    "Plain: plain",
    "Zeta: read",
  ]);
  expect(permissionLines(["knowledge:write", "texting:write"])).toEqual([
    `${areaLabel("knowledge")}: save`,
    `${areaLabel("texting")}: send`,
  ]);
});
