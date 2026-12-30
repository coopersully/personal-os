import { mixed, type useTheme } from "../theme";

/** The strong red of the light theme, on both themes: white words stay readable on it. */
const alarm = "#ba2944";
/** The dark theme's warning color. The light one is a brown made for text, dull as a ground. */
const amber = "#efbe6a";

/** Red waits for the person to reconnect; amber is trouble nohmi keeps trying to get past. */
export function connectionLook(t: ReturnType<typeof useTheme>, urgent: boolean) {
  return urgent
    ? { ground: alarm, ink: t.white, quiet: t.white, fill: t.white, onFill: "#9b1f37" }
    : {
        ground: mixed(t.canvas, amber, t.dark ? 0.24 : 0.5),
        ink: t.ink,
        quiet: mixed(t.canvas, t.ink, 0.8),
        fill: t.primary,
        onFill: t.onPrimary,
      };
}
