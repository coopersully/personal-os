import type { KnowledgeOverview, KnowledgeOverviewMemory } from "@personal-os/domain";
import { expect, it } from "vitest";
import { dotsPerCluster, skyArtHeight, skyClusters } from "./sky-layout";

const memory = (
  id: string,
  over: Partial<KnowledgeOverviewMemory> = {},
): KnowledgeOverviewMemory => ({
  id,
  cluster: "people",
  statement: "Sam is your roommate",
  origin: "stated",
  ownerHeld: false,
  sensitive: false,
  core: false,
  uses: 0,
  createdAt: "2026-11-12T15:00:00.000Z",
  ...over,
});
function overview(memories: KnowledgeOverviewMemory[]): KnowledgeOverview {
  const ids = [...new Set(memories.map(({ cluster }) => cluster))];
  return {
    total: memories.length,
    newThisWeek: 0,
    sensitive: 0,
    clusters: ids.map((id) => ({
      id,
      count: memories.filter(({ cluster }) => cluster === id).length,
    })),
    memories,
    questions: [],
    questionCount: 0,
  };
}

it("a new memory never moves the dots that were there", () => {
  const known = ["a", "b", "c"].map((id) => memory(id));
  const [before] = skyClusters(overview(known));
  const [after] = skyClusters(overview([memory("new"), ...known]));
  expect(after?.dots).toHaveLength(4);
  for (const dot of before?.dots ?? []) expect(after?.dots).toContainEqual(dot);
});

it("draws at most eighteen dots a cluster and still counts every memory", () => {
  const [people] = skyClusters(
    overview(Array.from({ length: 52 }, (_, index) => memory(`memory-${index}`))),
  );
  expect(people?.count).toBe(52);
  expect(people?.dots).toHaveLength(dotsPerCluster);
  expect(people?.links).toHaveLength(9);
});

it("sizes a dot by how much nohmi leans on it", () => {
  const [people] = skyClusters(
    overview([
      memory("core", { core: true }),
      memory("often", { uses: 9 }),
      memory("twice", { uses: 2 }),
      memory("held", { ownerHeld: true }),
      memory("once", { uses: 1 }),
      memory("guess"),
    ]),
  );
  expect(people?.dots.map(({ r }) => r)).toEqual([5, 5, 3.4, 2.6, 2.6, 2]);
});

it("gives every cluster its own place and grows only for the sixth", () => {
  const all = ["people", "places", "routines", "money", "work", "health", "you"] as const;
  const some = skyClusters(overview([memory("1", { cluster: "health" })]));
  // Health takes the place of a cluster that has nothing yet.
  expect(some[0]?.center.y).toBeLessThan(200);
  expect(skyArtHeight(some)).toBe(240);
  const every = skyClusters(overview(all.map((cluster) => memory(cluster, { cluster }))));
  expect(new Set(every.map(({ center }) => `${center.x},${center.y}`)).size).toBe(7);
  expect(skyArtHeight(every)).toBe(324);
  for (const { dots } of every)
    for (const dot of dots) {
      expect(dot.x).toBeGreaterThanOrEqual(10);
      expect(dot.x).toBeLessThanOrEqual(380);
    }
});
