/** The same page color at an opacity, so the fade never shifts hue as it clears. */
export function fadeColor(color: string, alpha: number) {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return alpha === 0 ? "transparent" : color;
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r},${g},${b},${alpha})`;
}

// Clear at the top, near solid where the icons sit, so the bar dissolves into the page.
const alphas = [0, 0.88, 1];
export const fadeLocations = [0, 0.42, 1] as const;
export function fadeColors(color: string) {
  return alphas.map((alpha) => fadeColor(color, alpha)) as [string, string, string];
}
/** The blur fades in by the time it reaches the icons. */
export const blurSolidFrom = 0.35;
