import { expect, it } from "vitest";
import { guideIndex, guidePages, guidePageText, guideTopics } from "./guide.js";

it("keeps every page short, and the index shorter still", () => {
  for (const topic of guideTopics) {
    const { sections, forAgents } = guidePages[topic];
    const page = guidePageText(topic);
    expect(page.length, topic).toBeLessThan(2_000);
    for (const line of [...forAgents, ...sections.flatMap(({ lines }) => lines)])
      expect(page).toContain(line);
  }
  expect(guideIndex.length).toBeLessThan(800);
});

it("writes for people without tool names", () => {
  for (const topic of guideTopics)
    expect(JSON.stringify(guidePages[topic].sections)).not.toMatch(/\w_\w|\bMCP\b|scope/);
});
