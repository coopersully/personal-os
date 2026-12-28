// The artwork behind every alternate app icon, drawn on a 512 square with no rounded corners:
// iOS applies its own mask. The names people see, and the order, are in catalog.json. Each icon is
// the brand's n with one simple idea, in two or three colors, and holds up at 60 points
// (docs/design/brand-kit.md, "Icons you can pick"). The workspace icons are in workspaces.mjs.

import { drawWorkspaceIcons } from "./workspaces.mjs";

const paper = "#f6f2ea";
const ink = "#1c1a17";
const graphite = "#1e1e22";

const rect = (fill) => `<rect width="512" height="512" fill="${fill}"/>`;
const gradient = (id, stops, direction = 'x2="0" y2="1"') =>
  `<linearGradient id="${id}" ${direction}>${stops
    .map(
      ([at, color, opacity = 1]) =>
        `<stop offset="${at}" stop-color="${color}" stop-opacity="${opacity}"/>`,
    )
    .join("")}</linearGradient>`;
const shadow = (id, { y = 6, blur = 8, color = "#000000", opacity = 0.3 } = {}) =>
  `<filter id="${id}" x="-30%" y="-30%" width="160%" height="170%" color-interpolation-filters="sRGB"><feDropShadow dx="0" dy="${y}" stdDeviation="${blur}" flood-color="${color}" flood-opacity="${opacity}"/></filter>`;
/** Shade just inside a shape's top edge, as if it were cut into what surrounds it. */
const cut = (id, { x = 0, y = 7, blur = 7, color = "#000000", opacity = 0.35 } = {}) =>
  `<filter id="${id}" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB"><feOffset in="SourceAlpha" dx="${x}" dy="${y}"/><feGaussianBlur stdDeviation="${blur}" result="moved"/><feComposite in="SourceAlpha" in2="moved" operator="out" result="edge"/><feFlood flood-color="${color}" flood-opacity="${opacity}"/><feComposite in2="edge" operator="in" result="shade"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="shade"/></feMerge></filter>`;

/**
 * A doorway in the shape of an n: a square shoulder on the left, a round one on the right. Set
 * inside one another they make the n of Four lines.
 */
const doorway = (radius, { foot = 540, center = 262, corner = 10 } = {}) => {
  const left = 256 - radius;
  const top = center - radius;
  return `M${left} ${foot}V${top + corner}Q${left} ${top} ${left + corner} ${top}H256A${radius} ${radius} 0 0 1 ${256 + radius} ${center}V${foot}Z`;
};
/** Layers of cut paper, each one deeper than the last. */
const layers = (radii, colors) =>
  radii
    .map((radius, at) => `<path d="${doorway(radius)}" fill="${colors[at]}" filter="url(#cut)"/>`)
    .join("");

/**
 * @param {{ serif: string; walnut: string }} brand The wordmark's outlined n
 *   (docs/design/brand-assets/wordmark-baskervville.svg) and the walnut the brand's figures are
 *   made of, as a data URL.
 * @returns {Record<string, string>} Each icon's SVG contents by id.
 */
export function drawAppIcons({ serif, walnut }) {
  const n = (attributes, { x = 256, y = 256, size = 0.58 } = {}) =>
    `<path transform="translate(${x} ${y}) scale(${size}) translate(-260.7 221)" ${attributes} d="${serif}"/>`;
  const echo = (color, width) =>
    n(`fill="${color}" stroke="${color}" stroke-width="${width}" stroke-linejoin="round"`, {
      size: 0.46,
    });
  return {
    // Pressed into thick cotton paper.
    Paper:
      `<defs>${gradient("sheet", [
        [0, "#fbf8f1"],
        [1, "#ece5d8"],
      ])}` +
      `<filter id="press" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB"><feOffset in="SourceAlpha" dx="0" dy="14"/><feGaussianBlur stdDeviation="9" result="m"/><feComposite in="SourceAlpha" in2="m" operator="out" result="e"/><feFlood flood-color="#4a3717" flood-opacity=".8"/><feComposite in2="e" operator="in" result="s"/><feOffset in="SourceAlpha" dx="0" dy="5" result="o"/><feGaussianBlur in="o" stdDeviation="2"/><feComposite in2="SourceAlpha" operator="out" result="l"/><feFlood flood-color="#ffffff"/><feComposite in2="l" operator="in" result="light"/><feMerge><feMergeNode in="light"/><feMergeNode in="SourceGraphic"/><feMergeNode in="s"/></feMerge></filter></defs>` +
      rect("url(#sheet)") +
      n('fill="#d2c4a8" filter="url(#press)"'),
    // Black on black: only the light on its edge gives the letter away.
    Black:
      `<defs>${gradient("room", [
        [0, "#222226"],
        [1, "#050506"],
      ])}${gradient("body", [
        [0, "#4a4a54"],
        [1, "#141417"],
      ])}` +
      `<filter id="rim" x="-20%" y="-20%" width="140%" height="150%" color-interpolation-filters="sRGB"><feDropShadow in="SourceGraphic" dx="0" dy="16" stdDeviation="14" flood-color="#000000" flood-opacity=".95" result="body"/><feOffset in="SourceAlpha" dx="1" dy="5"/><feGaussianBlur stdDeviation="1.6" result="m"/><feComposite in="SourceAlpha" in2="m" operator="out" result="e"/><feFlood flood-color="#ffffff" flood-opacity=".95"/><feComposite in2="e" operator="in" result="light"/><feMerge><feMergeNode in="body"/><feMergeNode in="light"/></feMerge></filter></defs>` +
      rect("url(#room)") +
      n('fill="url(#body)" filter="url(#rim)"'),
    // Maple set flush into the walnut that the brand's figures are carved from.
    Walnut:
      `<defs>${gradient("light", [
        [0, "#ffffff", 0.16],
        [0.5, "#000000", 0],
        [1, "#000000", 0.38],
      ])}${gradient("maple", [
        [0, "#fbe9c8"],
        [1, "#e3bd86"],
      ])}${cut("cut", { y: 5, blur: 3, color: "#2b1206", opacity: 0.85 })}</defs>` +
      `<image href="${walnut}" x="-20" y="-20" width="552" height="552" style="filter:saturate(1.15) brightness(.86) contrast(1.35)"/>${rect("url(#light)")}` +
      n('fill="url(#maple)" filter="url(#cut)"'),
    // The letter as it was drawn: guides, nodes and handles.
    Blueprint: drawBlueprint(n),
    CloseUp:
      `<defs>${gradient("tile", [
        [0, "#ff6a3d"],
        [1, "#e8401c"],
      ])}</defs>${rect("url(#tile)")}` + n(`fill="${paper}"`, { x: 296, y: 306, size: 1.3 }),
    Instrument: drawInstrument(),
    FourLines:
      `<defs>${cut("cut", { y: 6, blur: 6, opacity: 0.34 })}</defs>${rect(paper)}` +
      layers([188, 152, 116, 80, 44], ["#e0116a", "#7a35f5", "#1668ea", "#0c9450", paper]),
    // nohmi is "know me": the letter at the center of a fingerprint.
    Fingerprint:
      rect(graphite) +
      Array.from({ length: 14 }, (_, at) => (14 - at) * 66)
        .map((width) => echo(paper, width + 18) + echo(graphite, width - 18))
        .join("") +
      n(`fill="${paper}"`, { size: 0.46 }),
    Keycap:
      `<defs>${gradient("top", [
        [0, "#ffffff"],
        [1, "#ececef"],
      ])}${shadow("lift", { y: 14, blur: 12, opacity: 0.35 })}</defs>${rect("#c9cace")}` +
      `<rect x="66" y="66" width="380" height="386" rx="62" fill="#a9aab0" filter="url(#lift)"/><rect x="66" y="60" width="380" height="372" rx="62" fill="#d9dade"/><rect x="92" y="66" width="328" height="326" rx="50" fill="url(#top)"/>` +
      n(`fill="${ink}"`, { y: 232, size: 0.4 }),
    // The sun coming up under the arch.
    Sunrise:
      `${rect("#fbe3c0")}<circle cx="276" cy="322" r="92" fill="#ff5a2b"/>` +
      n(`fill="${ink}"`, { size: 0.7 }),
    // Where the letter crosses the moon, light and dark trade places.
    Moon:
      `<defs><clipPath id="moon"><circle cx="338" cy="188" r="112"/></clipPath></defs>${rect("#12142b")}` +
      `<circle cx="338" cy="188" r="112" fill="#f7eccb"/>${n('fill="#f7eccb"', { x: 232, y: 276 })}` +
      `<g clip-path="url(#moon)">${n('fill="#12142b"', { x: 232, y: 276 })}</g>`,
    ...drawWorkspaceIcons(),
  };
}

function drawBlueprint(n) {
  const grid = Array.from({ length: 15 }, (_, at) => (at + 1) * 32)
    .map((at) => `M${at} 0V512M0 ${at}H512`)
    .join("");
  const nodes = [
    [112, 385],
    [167, 385],
    [249, 126],
    [156, 129],
    [402, 303],
  ].slice(0, 4);
  return (
    `<defs>${gradient("tile", [
      [0, "#2458c5"],
      [1, "#12357f"],
    ])}</defs>${rect("url(#tile)")}` +
    `<path d="${grid}" stroke="#ffffff" stroke-opacity=".1" stroke-width="1.5"/>` +
    `<path d="M0 117H512M0 397H512M82 480L219 32" stroke="#9cc0ff" stroke-opacity=".75" stroke-width="3" stroke-dasharray="12 9"/>` +
    // The outline sits outside the letter, under a fill that hides where the strokes cross.
    n('fill="#ffffff" stroke="#ffffff" stroke-width="26" stroke-linejoin="round"') +
    n('fill="#2a5cc4"') +
    nodes
      .map(
        ([x, y]) =>
          `<rect x="${x - 10}" y="${y - 10}" width="20" height="20" fill="#12357f" stroke="#ffffff" stroke-width="5"/>`,
      )
      .join("")
  );
}

/** Perforated metal, where the open holes spell the letter and one light is on. */
function drawInstrument() {
  const letter = ["111110", "111111", "110011", "110011", "110011", "110011"];
  const holes = [];
  for (let row = 0; row < 10; row += 1)
    for (let column = 0; column < 10; column += 1) {
      const open = letter[row - 2]?.[column - 2] === "1";
      const lit = row === 1 && column === 8;
      const x = 58 + column * 44;
      const y = 58 + row * 44;
      holes.push(
        `<circle cx="${x}" cy="${y + 2.5}" r="${open ? 18 : 9}" fill="#ffffff"/><circle cx="${x}" cy="${y}" r="${open ? 18 : lit ? 13 : 9}" fill="${lit ? "#ff5a1f" : open ? "#1c1c1f" : "#bdbdb9"}"/>`,
      );
    }
  return `<defs>${gradient("metal", [
    [0, "#f0f0ed"],
    [1, "#d3d3cf"],
  ])}</defs>${rect("url(#metal)")}${holes.join("")}`;
}
