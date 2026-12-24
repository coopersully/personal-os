import {
  type KnowledgeCluster,
  type KnowledgeOverview,
  type KnowledgeOverviewMemory,
  knowledgeClusters,
} from "@personal-os/domain";

/** The drawing's own height, and with the row that a sixth and seventh cluster need. */
const skyHeight = 240;
const tallSkyHeight = 324;
/** Dots past this many would run together; the cluster's page says how many are drawn. */
export const dotsPerCluster = 18;
/** From a cluster's middle down to its name. */
const labelDrop = 44;

export const clusterLooks: Record<KnowledgeCluster, { label: string; color: string }> = {
  people: { label: "People", color: "#ffb48a" },
  places: { label: "Places", color: "#ffd98a" },
  routines: { label: "Routines", color: "#b48aff" },
  money: { label: "Money", color: "#71d5a0" },
  work: { label: "Work", color: "#7db4ff" },
  health: { label: "Health", color: "#ff9ec4" },
  you: { label: "About you", color: "#e4e0ff" },
};

type Point = { x: number; y: number };
/** Where each cluster lives. A cluster without a home takes the first free one. */
const homes: Partial<Record<KnowledgeCluster, Point>> = {
  people: { x: 84, y: 72 },
  places: { x: 300, y: 56 },
  routines: { x: 194, y: 128 },
  money: { x: 70, y: 152 },
  work: { x: 322, y: 150 },
};
const lowerRow: readonly Point[] = [
  { x: 126, y: 236 },
  { x: 272, y: 236 },
];

/** A number from 0 to 1 that is always the same for the same memory. */
function seeded(id: string, salt: number) {
  let hash = 2166136261 ^ salt;
  for (let index = 0; index < id.length; index += 1)
    hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

/** The more nohmi leans on a memory, the larger its dot. */
function dotSize({ core, uses, ownerHeld }: KnowledgeOverviewMemory) {
  if (core || uses >= 5) return 5;
  if (uses >= 2) return 3.4;
  return ownerHeld || uses === 1 ? 2.6 : 2;
}

export type SkyDot = Point & { id: string; r: number };
export type SkyCluster = {
  id: KnowledgeCluster;
  label: string;
  color: string;
  count: number;
  center: Point;
  labelY: number;
  dots: SkyDot[];
  links: [SkyDot, SkyDot][];
};

/** Joins about half the dots to their nearest neighbor, so a cluster reads as one shape. */
function linkDots(dots: readonly SkyDot[]): [SkyDot, SkyDot][] {
  const loose = [...dots].sort((a, b) => a.id.localeCompare(b.id));
  const links: [SkyDot, SkyDot][] = [];
  for (let from = loose.shift(); from && loose.length; from = loose.shift()) {
    const { x, y } = from;
    const near = loose.reduce((best, dot) =>
      Math.hypot(dot.x - x, dot.y - y) < Math.hypot(best.x - x, best.y - y) ? dot : best,
    );
    links.push([from, near]);
    loose.splice(loose.indexOf(near), 1);
  }
  return links;
}

/**
 * One dot per memory, in the same place every time: a dot's spot comes only from its own ID, so
 * learning something new never moves what was already there.
 */
export function skyClusters({ clusters, memories }: KnowledgeOverview): SkyCluster[] {
  const shown = knowledgeClusters.filter((id) => clusters.some((cluster) => cluster.id === id));
  const free: Point[] = [
    ...knowledgeClusters.flatMap((id) => (homes[id] && !shown.includes(id) ? [homes[id]] : [])),
    ...lowerRow,
  ];
  return shown.map((id) => {
    const center = homes[id] ?? free.shift() ?? { x: 194, y: 236 };
    const dots = memories
      .filter((memory) => memory.cluster === id)
      .slice(0, dotsPerCluster)
      .map((memory): SkyDot => {
        const angle = seeded(memory.id, 1) * 2 * Math.PI;
        const reach = 0.15 + 0.85 * seeded(memory.id, 2);
        return {
          id: memory.id,
          r: dotSize(memory),
          x: Math.min(380, Math.max(10, center.x + Math.cos(angle) * reach * 54)),
          y: center.y + Math.sin(angle) * reach * 24,
        };
      });
    return {
      id,
      ...clusterLooks[id],
      count: clusters.find((cluster) => cluster.id === id)?.count ?? 0,
      center,
      labelY: center.y + labelDrop,
      dots,
      links: linkDots(dots),
    };
  });
}

export function skyArtHeight(clusters: readonly SkyCluster[]) {
  return clusters.some(({ center }) => center.y > 200) ? tallSkyHeight : skyHeight;
}
