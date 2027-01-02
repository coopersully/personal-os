import type { TodayGlance } from "@personal-os/domain";
import { expect, it } from "vitest";
import { steadyGlance } from "./steady-glance";

const glance = (
  decisions: [id: string, workspace: string][],
  coverage: Record<string, string> = {},
  agentConnected = true,
) =>
  ({
    agentConnected,
    decisions: decisions.map(([id, workspace]) => ({ id, workspace })),
    sources: ["tasks", "calendar", "mail"].map((workspace) => ({
      workspace,
      coverage: coverage[workspace] ?? "covered",
    })),
  }) as unknown as TodayGlance;
const ids = (read: TodayGlance) => read.decisions?.map(({ id }) => id);

it("keeps the choices of a workspace this read couldn't reach", () => {
  const before = glance([
    ["a", "tasks"],
    ["b", "calendar"],
  ]);
  expect(ids(steadyGlance(before, glance([["c", "tasks"]], { calendar: "failed" })))).toEqual([
    "c",
    "b",
  ]);
  // Without the agent's own read, neither workspace was asked.
  const unread = steadyGlance(before, glance([], { tasks: "failed", calendar: "failed" }, false));
  expect(ids(unread)).toEqual(["a", "b"]);
  expect(unread.agentConnected).toBe(true);
});

it("lets a read that did reach it empty the stack", () => {
  const next = glance([]);
  expect(steadyGlance(glance([["a", "tasks"]]), next)).toBe(next);
  const off = glance([], {}, false);
  expect(steadyGlance(glance([["a", "tasks"]]), off)).toBe(off);
  expect(steadyGlance(undefined, next)).toBe(next);
});

it("keeps choices when the read that failed has no list at all, and adds none of its own", () => {
  const before = glance([["a", "tasks"]]);
  const bare = {
    ...glance([], { tasks: "failed" }),
    decisions: undefined,
  } as unknown as TodayGlance;
  expect(ids(steadyGlance(before, bare))).toEqual(["a"]);
  expect(steadyGlance({ ...bare, agentConnected: true }, bare)).toBe(bare);
});
