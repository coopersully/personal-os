// The workspace icons, on the same 512 square as artwork.mjs. Cooper chose both sets on
// December 28, 2026: Solid is the default and Sun is the other choice. Everything that matters stays
// inside a centered circle, because a notification or an avatar may crop the square to one.

const white = "#ffffff";
const amber = "#ffb52e";

const rect = (x, y, width, height, radius, fill, extra = "") =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}" ${extra}/>`;
const circle = (x, y, radius, fill, extra = "") =>
  `<circle cx="${x}" cy="${y}" r="${radius}" fill="${fill}" ${extra}/>`;
const shape = (d, fill, extra = "") => `<path d="${d}" fill="${fill}" ${extra}/>`;
const line = (d, color, width) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const see = (opacity) => `fill-opacity="${opacity}"`;
/** Three columns and two rows of days; today is the middle of the first row. */
const days = (left, top, across, down, radius, fill, extra = "") =>
  [0, 1, 2, 3, 4, 5]
    .filter((at) => at !== 1)
    .map((at) =>
      circle(left + (at % 3) * across, top + Math.floor(at / 3) * down, radius, fill, extra),
    )
    .join("");
const tile = ([top, bottom], body) =>
  `<defs><linearGradient id="tile" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>` +
  `<filter id="lift" x="-40%" y="-40%" width="180%" height="190%" color-interpolation-filters="sRGB"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000000" flood-opacity=".26"/></filter></defs>` +
  `<rect width="512" height="512" fill="url(#tile)"/>${body}`;
const lift = 'filter="url(#lift)"';

/** One white shape on the workspace's color, with a see-through partner. */
function solid() {
  const calendar = "#0050d6";
  const notes = "#9a5700";
  const rays = [-72, -36, 0, 36, 72]
    .map((turn) =>
      rect(240, 92, 32, 62, 16, white, `${see(0.6)} transform="rotate(${turn} 256 300)"`),
    )
    .join("");
  return {
    Today: tile(
      ["#ff7a3d", "#e2480f"],
      rays +
        shape(
          "M154 300A102 102 0 0 1 358 300Z",
          white,
          `stroke="${white}" stroke-width="20" stroke-linejoin="round"`,
        ) +
        rect(84, 346, 344, 36, 18, white, see(0.6)),
    ),
    Mail: tile(
      ["#f0246f", "#c70053"],
      shape(
        "M84 216V340A48 48 0 0 0 132 388H380A48 48 0 0 0 428 340V216L292 308Q256 332 220 308Z",
        white,
        see(0.55),
      ) +
        shape(
          "M84 172A48 48 0 0 1 132 124H380A48 48 0 0 1 428 172V176L290 270Q256 293 222 270L84 176Z",
          white,
        ),
    ),
    Tasks: tile(
      ["#9150ff", "#6a19f0"],
      rect(166, 92, 252, 252, 72, white, see(0.45)) +
        rect(94, 164, 252, 252, 72, white) +
        line("M162 294l40 40l78 -86", "#6a19f0", 34),
    ),
    Calendar: tile(
      ["#2b80ff", calendar],
      shape("M92 188V160A60 60 0 0 1 152 100H360A60 60 0 0 1 420 160V188Z", white, see(0.55)) +
        shape("M92 208H420V352A60 60 0 0 1 360 412H152A60 60 0 0 1 92 352Z", white) +
        days(174, 274, 82, 72, 19, calendar, see(0.35)) +
        circle(256, 274, 19, calendar),
    ),
    Finances: tile(
      ["#16a35a", "#00753a"],
      rect(100, 286, 88, 126, 30, white, see(0.4)) +
        rect(212, 200, 88, 212, 30, white, see(0.68)) +
        rect(324, 100, 88, 312, 30, white),
    ),
    Notes: tile(
      ["#c98212", notes],
      rect(110, 88, 260, 336, 48, white) +
        line("M166 168H314M166 232H314M166 296H236", "#d2b385", 24) +
        shape(
          "M430 214a34 34 0 0 1 0 48L300 392L236 408L252 344L382 214a34 34 0 0 1 48 0Z",
          white,
          `stroke="${notes}" stroke-width="18" stroke-linejoin="round"`,
        ),
    ),
  };
}

/** The app's skies, and its amber sun as a working part of each thing: a seal, today, a clasp. */
function sun() {
  const glow = (x, y, radius, size, opacity) =>
    circle(x, y, radius * size, white, see(opacity)) + circle(x, y, radius, amber);
  const onPaper = (x, y, radius) =>
    circle(x, y, radius * 1.5, amber, see(0.28)) + circle(x, y, radius, amber);
  return {
    Today: tile(
      ["#8f8be6", "#ffcf9e"],
      glow(256, 236, 98, 1.5, 0.3) +
        shape("M-10 356Q120 268 270 330T522 312V522H-10Z", "#6a55cf", lift) +
        shape("M-10 430Q160 356 310 408T522 396V522H-10Z", "#3d2f94"),
    ),
    Mail: tile(
      ["#7d0038", "#f0287c"],
      rect(88, 144, 336, 236, 40, "#ffd3e4", lift) +
        shape(
          "M88 336V340A40 40 0 0 0 128 380H384A40 40 0 0 0 424 340V336L300 238Q256 206 212 238Z",
          white,
          see(0.75),
        ) +
        shape(
          "M88 184A40 40 0 0 1 128 144H384A40 40 0 0 1 424 184Q424 200 410 211L290 302Q256 328 222 302L102 211Q88 200 88 184Z",
          white,
          lift,
        ) +
        circle(256, 292, 46, amber, lift),
    ),
    Tasks: tile(
      ["#2c0f80", "#8748ff"],
      glow(366, 166, 56, 1.5, 0.24) +
        circle(212, 286, 128, white, lift) +
        line("M154 290l42 42l78 -86", "#6d2be8", 34),
    ),
    Calendar: tile(
      ["#0a3a94", "#4aa3f5"],
      rect(96, 100, 320, 312, 56, white, lift) +
        shape("M96 156A56 56 0 0 1 152 100H360A56 56 0 0 1 416 156V196H96Z", "#0b5be0") +
        days(168, 268, 88, 76, 20, "#a9cdfa") +
        onPaper(256, 268, 32),
    ),
    Finances: tile(
      ["#034d2a", "#19a860"],
      rect(130, 108, 270, 170, 36, "#8fe0b4") +
        rect(108, 136, 296, 170, 36, "#c9f2db", lift) +
        rect(88, 168, 336, 232, 48, white, lift) +
        shape("M424 236H338A48 48 0 0 0 338 332H424Z", "#0b8a4b") +
        circle(344, 284, 28, amber),
    ),
    Notes: tile(
      ["#7a3f00", "#e79a2c"],
      rect(150, 84, 252, 316, 40, "#ffe3b3", 'transform="rotate(8 276 242)"') +
        rect(116, 92, 264, 328, 40, white, lift) +
        onPaper(174, 166, 22) +
        line("M222 166H322", "#8a4b00", 24) +
        line("M170 240H326M170 298H326M170 356H266", "#e8c08a", 20),
    ),
  };
}

/** Every workspace icon by its id in catalog.json: `Mail` is Solid and `MailSun` is Sun. */
export const drawWorkspaceIcons = () => ({
  ...solid(),
  ...Object.fromEntries(Object.entries(sun()).map(([id, svg]) => [`${id}Sun`, svg])),
});
