/** The same page color at an opacity, so the fade never shifts hue as it clears. */
export function fadeColor(color: string, alpha: number) {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];
  const channels = hex
    ? [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))
    : /^rgb\((\d+), ?(\d+), ?(\d+)\)$/.exec(color)?.slice(1);
  if (!channels) return alpha === 0 ? "transparent" : color;
  return `rgba(${channels.join(",")},${alpha})`;
}

/**
 * From the edge that meets the page to the edge of the screen: clear, then the page's color, thin
 * enough that the blur behind it still shows.
 */
const alphas = [0, 0.78, 0.9];
export function fadeColors(color: string) {
  return alphas.map((alpha) => fadeColor(color, alpha)) as [string, string, string];
}

/** How far into the bottom bar its fade ends: where the icons begin. */
export const barSolidFrom = 0.42;
/** A header holds its page's first line right under it, so its fade is short and inside it. */
export const headerFade = 20;

export const fadeLocations = (solidFrom: number) => [0, solidFrom, 1] as const;
/** The blur is whole a little before the color is. */
export const blurSolidFrom = (solidFrom: number) => solidFrom * 0.85;
