import type { McpServer } from "@modelcontextprotocol/server";
import { guidePages, guideTopics } from "@personal-os/domain";
import { expect, it, vi } from "vitest";
import { personalOsToolCatalog } from "../tool-catalog.js";
import { registerGuideTool } from "./guide.js";

it("names only tools that exist", () => {
  const named = guideTopics.flatMap((topic) =>
    guidePages[topic].forAgents.flatMap((line) => line.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []),
  );
  expect(named.length).toBeGreaterThan(20);
  expect(named.filter((name) => !(name in personalOsToolCatalog))).toEqual([]);
});

it("opens one page as plain text", async () => {
  const registerTool = vi.fn();
  registerGuideTool({ registerTool } as unknown as McpServer);
  const [name, config, open] = registerTool.mock.calls[0] ?? [];
  expect(name).toBe("read_nohmi_guide");
  expect(config.inputSchema.safeParse({ topic: "everything" }).success).toBe(false);
  const { content } = await open({ topic: "mail" });
  expect(content[0].text).toMatch(/^# Mail\n/);
  expect(content[0].text).not.toContain("# Finances");
});
