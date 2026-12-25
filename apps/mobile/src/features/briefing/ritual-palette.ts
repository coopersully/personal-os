/** The dawn and night an opened ritual, its card on Today and its editor share. */
export type RitualPhase = "morning" | "evening";
export type RitualPalette = {
  top: string;
  middle: string;
  bottom: string;
  ink: string;
  secondary: string;
  /** The three hills, far to near, and the ground the last one fades into. */
  hills: readonly [string, string, string];
  ground: string;
  /** The sun in the morning, the stars in the evening, and the light around them. */
  light: string;
  glow: string;
  /** A finished step's tile, its quiet line, and the round tick on it. */
  done: string;
  onDone: string;
  tick: string;
  onTick: string;
  dark: boolean;
};

const dawn: RitualPalette = {
  top: "#a9a8e8",
  middle: "#e6b9cf",
  bottom: "#ffd9b0",
  ink: "#202024",
  secondary: "#33344a",
  hills: ["#e2a4a8", "#a8688c", "#563c66"],
  ground: "#38294c",
  light: "#ffad55",
  glow: "#ffc27a",
  done: "rgba(58,40,78,0.72)",
  onDone: "#ece4f2",
  tick: "#ffc27a",
  onTick: "#38294c",
  dark: false,
};
const night: RitualPalette = {
  top: "#0c1636",
  middle: "#25356b",
  bottom: "#5a5f9c",
  ink: "#f8f8fc",
  secondary: "#d6dbee",
  hills: ["#3b4684", "#28336a", "#19224c"],
  ground: "#101736",
  light: "#fff1c9",
  glow: "#cfd2ff",
  done: "rgba(48,60,112,0.8)",
  onDone: "#e2e6f6",
  tick: "#ffe9b0",
  onTick: "#142141",
  dark: true,
};
export const ritualPalette = (phase: RitualPhase) => (phase === "evening" ? night : dawn);

/** An opened step is a cream sheet over the scene, in light and dark appearance alike. */
export const ritualSheet = {
  paper: "#fffaf5",
  tile: "rgba(255,250,245,0.95)",
  field: "#f3ebe7",
  ink: "#202024",
  secondary: "#5a5666",
  ring: "#8a8494",
  onInk: "#ffffff",
  quietOnInk: "#d9d6e2",
  back: "#efe7e4",
  off: "#d8cfcc",
  onOff: "#5f5964",
  accent: "#ff9a3d",
  side: "#ddd9f3",
  onSide: "#2b2560",
  moon: "#ffe6a6",
  moonShade: "#3b3f70",
} as const;

/** A soft patch and a dark glyph for each way of answering. */
export const ritualTints = {
  orange: ["#ffe3c9", "#8a3c00"],
  violet: ["#e4dcff", "#4a22a8"],
  blue: ["#d8e6ff", "#0b459f"],
  green: ["#d9efdd", "#0f5c33"],
  pink: ["#ffdbe6", "#96063f"],
  yellow: ["#fbeabf", "#6b4a00"],
} as const;
export type RitualTint = keyof typeof ritualTints;
