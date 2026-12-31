/**
 * The skies behind each page's one large drawing (docs/design/pictures.md). They are the same in
 * light and dark appearance, except the pale ones, which have a dark twin. Amber means tight;
 * nothing here is ever red.
 */
export type PicturePalette = {
  top: string;
  middle?: string;
  bottom: string;
  ink: string;
  /** Dark sky: the header and status bar above it turn light. */
  dark: boolean;
};

const white = "#ffffff";
const ink = "#202024";
export const picturePalette = {
  okay: { top: "#0c3626", middle: "#17603f", bottom: "#2c8a5c", ink: white, dark: true },
  tight: { top: "#4a2408", middle: "#8a4a10", bottom: "#a8621a", ink: white, dark: true },
  fog: { top: "#343c42", middle: "#4c575f", bottom: "#66737a", ink: white, dark: true },
  /** Finances before its answer is in: its own green, too gray to say anything is okay. */
  checking: { top: "#22332f", middle: "#33483f", bottom: "#4b6257", ink: white, dark: true },
  /** Spending and buckets, bluer than the green that says money is okay. */
  spending: { top: "#04382f", middle: "#07584a", bottom: "#0c7a5f", ink: white, dark: true },
  payday: { top: "#ffdf9c", middle: "#f7b95d", bottom: "#5da77d", ink, dark: false },
  ground: { top: "#07252f", bottom: "#0e4252", ink: white, dark: true },
  calendar: { top: "#08214f", middle: "#0f3f8c", bottom: "#2c67b8", ink: white, dark: true },
  tasks: { top: "#1e0b4d", middle: "#4318a0", bottom: "#6a35cf", ink: white, dark: true },
  summit: { top: "#5e2a08", middle: "#94500f", bottom: "#b8742a", ink: white, dark: true },
  memory: { top: "#0e0b26", bottom: "#261c5c", ink: white, dark: true },
  /** Agents and computers, while everyone else is asleep. */
  night: { top: "#15161c", bottom: "#2d3040", ink: white, dark: true },
  notes: { top: "#4a2700", middle: "#8f5200", bottom: "#c07a1a", ink: white, dark: true },
  mail: { top: "#470423", middle: "#a3064c", bottom: "#c42d68", ink: white, dark: true },
} satisfies Record<string, PicturePalette>;
