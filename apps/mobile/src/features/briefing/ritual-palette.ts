/** The dawn and night skies an opened ritual and its Live Activity share (approved Dec 22). */
export type RitualPalette = {
  top: string;
  bottom: string;
  ink: string;
  secondary: string;
  /** The unwalked line and the steps still ahead. */
  track: string;
  ahead: string;
  orb: string;
  /** The orb's color at low opacity, for its halo. */
  halo: string;
  button: string;
  onButton: string;
  dark: boolean;
};

const dawn: RitualPalette = {
  top: "#adabe6",
  bottom: "#fedab5",
  ink: "#202024",
  secondary: "#393c49",
  track: "rgba(32,32,36,0.2)",
  ahead: "rgba(32,32,36,0.42)",
  orb: "#ff8a2b",
  halo: "rgba(255,138,43,0.26)",
  button: "#202024",
  onButton: "#ffffff",
  dark: false,
};
const night: RitualPalette = {
  top: "#142141",
  bottom: "#31416e",
  ink: "#f8f8fc",
  secondary: "#d0d6e8",
  track: "rgba(255,255,255,0.24)",
  ahead: "rgba(248,248,252,0.42)",
  orb: "#ffe9b0",
  halo: "rgba(255,233,176,0.26)",
  button: "#f8f8fc",
  onButton: "#142141",
  dark: true,
};

export const ritualPalette = (phase: "morning" | "evening") => (phase === "evening" ? night : dawn);

/** The sky's color at a height, from 0 at the top of the screen to 1 at the bottom. */
export function skyAt({ top, bottom }: Pick<RitualPalette, "top" | "bottom">, at: number) {
  const part = Math.min(1, Math.max(0, at));
  const channel = (hex: string, index: number) => Number.parseInt(hex.slice(index, index + 2), 16);
  return `#${[1, 3, 5]
    .map((index) =>
      Math.round(channel(top, index) + (channel(bottom, index) - channel(top, index)) * part)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** The card rests on Today's own sky, so its line and text follow that sky, not the ritual's. */
export function cardPalette(
  phase: "morning" | "evening",
  sky: { ink: string; secondary: string; dark: boolean },
): RitualPalette {
  const base = sky.dark ? night : dawn;
  // A pale moon disappears in a daytime sky, so there it is drawn in dusk blue.
  const { orb, halo } =
    phase === "evening" && !sky.dark
      ? { orb: "#4a5590", halo: "rgba(74,85,144,0.24)" }
      : ritualPalette(phase);
  return { ...base, ink: sky.ink, secondary: sky.secondary, orb, halo };
}
