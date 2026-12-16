import { expect, it } from "vitest";
import { listOption, listTint, normalizedListColor } from "./list-presentation";

function contrast(hex: string, surface: [number, number, number]) {
  const lum = (rgb: number[]) =>
    rgb.reduce((sum, value, i) => {
      const s = value / 255;
      const linear = s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      return sum + linear * [0.2126, 0.7152, 0.0722][i];
    }, 0);
  const fg = lum([1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)));
  const bg = lum(surface);
  return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
}

it("maps named list colors to their stored hex and keeps custom values", () => {
  expect(normalizedListColor("Blue")).toBe("#3b82f6");
  expect(normalizedListColor("#123456")).toBe("#123456");
  expect(normalizedListColor(null)).toBe("");
  expect(normalizedListColor()).toBe("");
});

it("uses the fallback tint when the color is not a six-digit hex", () => {
  expect(listTint("teal-ish", false, "#000000")).toBe("#000000");
  expect(listTint(undefined, true, "#ffffff")).toBe("#ffffff");
});

it("keeps a color that already contrasts with the surface", () => {
  expect(listTint("#3b82f6", false, "#000")).toBe("#3b82f6");
  expect(listTint("yellow", true, "#000")).toBe("#eab308");
});

it("darkens a pale glyph on light surfaces and lightens a dim glyph on dark surfaces", () => {
  const light = listTint("yellow", false, "#000");
  expect(light).not.toBe("#eab308");
  expect(contrast(light, [255, 255, 255])).toBeGreaterThanOrEqual(3);
  const dark = listTint("#202024", true, "#fff");
  expect(dark).not.toBe("#202024");
  expect(contrast(dark, [39, 39, 43])).toBeGreaterThanOrEqual(3);
});

it("describes a list as a picker option with its icon and optional color", () => {
  expect(listOption({ id: "l1", name: "Home", icon: "home", color: "green" } as never)).toEqual({
    value: "l1",
    label: "Home",
    icon: "home",
    color: "green",
  });
  expect(listOption({ id: "l2", name: "Inbox", icon: null, color: null } as never)).toEqual({
    value: "l2",
    label: "Inbox",
    icon: "views",
    color: undefined,
  });
});
