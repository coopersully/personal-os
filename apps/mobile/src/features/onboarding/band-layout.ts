import type { AccountSetupWorkspace } from "@personal-os/domain";

/** The order the four headers stand in, once they are picked. */
export const bandOrder = ["mail", "calendar", "tasks", "finances"] as const;

/** Loose on the first page, picked in order, back in order at the end, and otherwise in the n. */
export type BandMode = "pile" | "pick" | "ready" | "away";

export type BandPlace = {
  top: number;
  height: number;
  x: number;
  y: number;
  turn: number;
  scale: number;
  /** The header itself. */
  shown: number;
  /** Its color and drawing: gone when it is folded. */
  open: number;
  /** The check, which only the picking page has. */
  check: number;
};

export const foldedBand = 58;
const gap = 8;
/** Any lower and a drawing runs into its words. The page scrolls instead. */
const lowest = 116;
/** Each header's place in the pile: how far down, how far across, and how far it is turned. */
const pile = {
  mail: [58, -26, -7],
  calendar: [140, 34, 5],
  tasks: [226, -14, -4],
  finances: [308, 30, 6],
} as const;
/** The page was drawn this tall. */
export const drawnHeight = 844;

export function bandLayout({
  mode,
  kept,
  from,
  room,
  scale,
}: {
  mode: BandMode;
  kept: readonly AccountSetupWorkspace[];
  /** Where the headers start, under the page's words. */
  from: number;
  /** How much height there is for them before the page has to scroll. */
  room: number;
  /** This screen's height against the drawing's. */
  scale: number;
}) {
  const open = bandOrder.filter((workspace) => kept.includes(workspace));
  const folded = mode === "pick" ? bandOrder.length - open.length : 0;
  const rows = open.length + folded;
  const each =
    (room - gap * Math.max(0, rows - 1) - folded * foldedBand) / Math.max(1, open.length);
  const height = Math.round(Math.max(lowest, Math.min(mode === "ready" ? 170 : 190, each)));
  let top = from;
  const places = {} as Record<AccountSetupWorkspace, BandPlace>;
  for (const workspace of bandOrder) {
    const on = open.includes(workspace);
    if (mode === "pile") {
      const [down, x, turn] = pile[workspace];
      places[workspace] = {
        top: Math.round(down * scale),
        height: 118,
        x,
        y: 0,
        turn,
        scale: 0.84 * Math.min(1, scale),
        shown: 1,
        open: 1,
        check: 0,
      };
      continue;
    }
    const here = mode === "pick" || (mode === "ready" && on);
    const tall = here ? (on ? height : foldedBand) : 118;
    places[workspace] = {
      top: here ? top : 60,
      height: tall,
      x: here ? 0 : -150,
      y: here ? 0 : -40,
      turn: 0,
      scale: here ? 1 : 0.08,
      shown: here ? 1 : 0,
      open: on ? 1 : 0,
      check: mode === "pick" ? 1 : 0,
    };
    if (here) top += tall + gap;
  }
  return { places, height: Math.max(0, top - from - gap) };
}
