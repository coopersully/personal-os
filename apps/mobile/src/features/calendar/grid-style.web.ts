import type { CSSProperties } from "react";
import { type useTheme, withAlpha } from "../../theme";

/** The iPhone theme roles plus the Calendar accent, as the DOM grids draw them. */
export type GridTheme = ReturnType<typeof useTheme> & { tint: string };

export const gridFont =
  '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif';

export const reset: CSSProperties = {
  appearance: "none",
  border: 0,
  margin: 0,
  padding: 0,
  background: "none",
  font: "inherit",
  cursor: "pointer",
  textAlign: "left",
};

/**
 * One mark for a day everywhere: today is always Calendar's blue, as a ring until it is the day on
 * screen, and the day on screen is always filled, in ink when it isn't today.
 */
export function dayMark(t: GridTheme, { today, selected }: { today: boolean; selected: boolean }) {
  return {
    color: selected ? t.canvas : today ? t.tint : t.ink,
    backgroundColor: selected ? (today ? t.tint : t.ink) : "transparent",
    boxShadow: today && !selected ? `inset 0 0 0 2px ${t.tint}` : undefined,
    fontWeight: today || selected ? 700 : 400,
  } satisfies CSSProperties;
}

/** The wash over today's column or cell. */
export const todayWash = (t: GridTheme) => withAlpha(t.tint, 0.07);

/** What shapes a view, quieter than the buttons that move through it. */
export const option = (t: GridTheme): CSSProperties => ({
  ...reset,
  flexShrink: 0,
  minHeight: 36,
  padding: "0 12px",
  borderRadius: 10,
  backgroundColor: t.surface,
  color: t.ink,
  fontSize: 14,
  fontWeight: 500,
});

export const pill = (t: GridTheme): CSSProperties => ({
  ...reset,
  minHeight: 36,
  padding: "0 14px",
  borderRadius: 10,
  backgroundColor: t.surface,
  color: t.tint,
  fontWeight: 600,
});
