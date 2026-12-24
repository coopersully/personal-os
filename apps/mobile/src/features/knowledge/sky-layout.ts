import {
  type KnowledgeCluster,
  type KnowledgeOverview,
  type KnowledgeOverviewMemory,
  knowledgeClusters,
} from "@personal-os/domain";

/** The drawing's own height, and with the row that a sixth and seventh cluster need. */
const skyHeight = 240;
const tallSkyHeight = 324;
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

/**
 * Where a cluster's memories go around its middle, in the order they were learned. The first few
 * lie far apart, so two to five already read as a shape; the rest fill in between.
 */
const spots: readonly Point[] = (
  [
    [-42, -6],
    [40, 8],
    [-2, -18],
    [14, 14],
    [-22, 14],
    [22, -16],
    [0, 0],
    [-24, -14],
    [44, -10],
    [-44, 10],
    [24, 0],
    [-20, 0],
    [30, 22],
    [-2, 22],
    [-38, 22],
    [9, -9],
    [54, -1],
    [-54, 2],
  ] as const
).map(([x, y]) => ({ x, y }));
/** Dots past this many would run together; the cluster's page says how many are drawn. */
export const dotsPerCluster = spots.length;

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

/** Joins every dot to its nearest neighbor already joined, so a cluster reads as one shape. */
function linkDots(dots: readonly SkyDot[]): [SkyDot, SkyDot][] {
  const [first, ...loose] = dots;
  const joined = first ? [first] : [];
  const links: [SkyDot, SkyDot][] = [];
  while (loose.length) {
    const near = loose
      .flatMap((from) => joined.map((to) => ({ from, to })))
      .reduce((best, pair) => (apart(pair) < apart(best) ? pair : best));
    links.push([near.from, near.to]);
    joined.push(near.from);
    loose.splice(loose.indexOf(near.from), 1);
  }
  return links;
}
const apart = ({ from, to }: { from: Point; to: Point }) =>
  Math.hypot(from.x - to.x, from.y - to.y);

/**
 * One dot per memory. The oldest memory takes the first spot, the next one the second, so learning
 * something new never moves what was there: past the last spot it takes the place of the oldest.
 */
export function skyClusters({ clusters, memories }: KnowledgeOverview): SkyCluster[] {
  const shown = knowledgeClusters.filter((id) => clusters.some((cluster) => cluster.id === id));
  const free: Point[] = [
    ...knowledgeClusters.flatMap((id) => (homes[id] && !shown.includes(id) ? [homes[id]] : [])),
    ...lowerRow,
  ];
  return shown.map((id) => {
    const count = clusters.find((cluster) => cluster.id === id)?.count ?? 0;
    // Clusters side by side are mirrored, so they don't all draw the same shape.
    const index = knowledgeClusters.indexOf(id);
    const flip = { x: index % 2 ? -1 : 1, y: index % 4 > 1 ? -1 : 1 };
    const center = homes[id] ?? free.shift() ?? { x: 194, y: 236 };
    const dots = memories
      .filter((memory) => memory.cluster === id)
      .slice(0, dotsPerCluster)
      .map((memory, newer): SkyDot => {
        const spot = spots[Math.max(0, count - 1 - newer) % spots.length] ?? { x: 0, y: 0 };
        return {
          id: memory.id,
          r: dotSize(memory),
          x: center.x + flip.x * spot.x + 3 * seeded(memory.id, 1) - 1.5,
          y: center.y + flip.y * spot.y + 3 * seeded(memory.id, 2) - 1.5,
        };
      });
    return {
      id,
      ...clusterLooks[id],
      count,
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
