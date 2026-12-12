import type { CSSProperties } from "react";
import type { useTheme } from "../../theme";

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

export const pill = (t: GridTheme): CSSProperties => ({
  ...reset,
  minHeight: 36,
  padding: "0 14px",
  borderRadius: 10,
  backgroundColor: t.surface,
  color: t.tint,
  fontWeight: 600,
});
