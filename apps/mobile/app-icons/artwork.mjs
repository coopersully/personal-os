// The artwork behind every alternate app icon, drawn on a 512 square with no rounded corners:
// iOS applies its own mask. The names people see, and the order, are in catalog.json. Each icon is
// one idea about the n, and holds up at 60 points. They are pictures, so light, shadow and
// material are allowed here (docs/design/brand-kit.md, "Icons you can pick").

const paper = "#f6f2ea";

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
 * inside one another they make the n that the sky, line and workspace icons share.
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

/** The four workspace icons: one white n, and what the workspace holds standing in its doorway. */
const workspace = (from, to, deep, thing) => {
  // Around the outside, then back up through the doorway, so the feet stay open.
  const letter =
    "M94 414V114Q94 98 110 98H256A162 162 0 0 1 418 260V414H354V262A98 98 0 0 0 256 164H164Q158 164 158 170V414Z";
  return (
    `<defs>${gradient("tile", [
      [0, from],
      [1, to],
    ])}${gradient("face", [
      [0, "#ffffff"],
      [1, "#efedf2"],
    ])}` +
    `${shadow("lift", { y: 10, blur: 12, color: deep, opacity: 0.5 })}</defs>${rect("url(#tile)")}` +
    `<path d="${letter}" fill="url(#face)" filter="url(#lift)"/>${thing}`
  );
};

/**
 * @param {{ serif: string; walnut: string }} brand The wordmark's outlined n
 *   (docs/design/brand-assets/wordmark-baskervville.svg) and the walnut the brand's figures are
 *   made of, as a data URL.
 * @returns {Record<string, string>} Each icon's SVG contents by id.
 */
export function drawAppIcons({ serif, walnut }) {
  const n = (attributes, { x = 256, y = 256, size = 0.58 } = {}) =>
    `<path transform="translate(${x} ${y}) scale(${size}) translate(-260.7 221)" ${attributes} d="${serif}"/>`;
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
    Ribbon: drawRibbon(),
    FourLines:
      `<defs>${cut("cut", { y: 6, blur: 6, opacity: 0.34 })}</defs>${rect(paper)}` +
      layers([188, 152, 116, 80, 44], ["#e0116a", "#7a35f5", "#1668ea", "#0c9450", paper]),
    Morning: drawHorizon({
      frame: "#f28c50",
      paper: ["#f7aa70", "#fbc48d", "#fedcae"],
      sky: ["#fff6e2", "#ffe3b0"],
      sun: ["#ff8a45", "#ff6a2e", 58, 376],
      sea: ["#fbb87c", "#f28c50"],
      shade: ["#9c3f12", 0.45],
    }),
    Evening: drawHorizon({
      frame: "#27105a",
      paper: ["#561a72", "#962372", "#d8415f"],
      sky: ["#ff7a5e", "#ffc27a"],
      sun: ["#fff3cf", "#ffe09a", 46, 376],
      sea: ["#a62a6c", "#3a1360"],
      shade: ["#12042e", 0.6],
    }),
    Night:
      `<defs>${cut("cut", { color: "#02041a", opacity: 0.65 })}</defs>${rect("#0c1033")}` +
      layers([200, 162, 124, 86], ["#1a2158", "#28327c", "#3a49a0", "#566bc8"]) +
      `<path d="M252 236A50 50 0 1 0 306 312A41 41 0 0 1 252 236Z" fill="#fff3cf"/>` +
      [
        [202, 226, 4],
        [306, 232, 5],
        [204, 372, 4.5],
        [300, 388, 4],
        [238, 440, 4],
      ]
        .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#ffffff"/>`)
        .join(""),
    Mail: workspace(
      "#f0207b",
      "#bd004f",
      "#8a0039",
      `<g filter="url(#lift)"><rect x="174" y="278" width="164" height="124" rx="12" fill="#ffd3e4"/><path d="M174 292V290Q174 278 186 278H326Q338 278 338 290V292L264 350Q256 356 248 350Z" fill="#ffffff"/></g>`,
    ),
    Tasks: workspace(
      "#8f49ff",
      "#5a10d6",
      "#3f069f",
      `<path d="M196 318L240 364L318 250" fill="none" stroke="#ffffff" stroke-width="36" stroke-linecap="round" stroke-linejoin="round"/>`,
    ),
    Calendar: workspace(
      "#2180ff",
      "#0049c4",
      "#003388",
      [0, 1, 2]
        .flatMap((row) =>
          [0, 1, 2].map((column) => [204 + column * 52, 266 + row * 52, row === 1 && column === 1]),
        )
        .map(
          ([x, y, today]) =>
            `<circle cx="${x}" cy="${y}" r="${today ? 24 : 14}" fill="${today ? "#ffffff" : "#9cc6ff"}"/>`,
        )
        .join(""),
    ),
    Finances: workspace(
      "#12a35a",
      "#006b33",
      "#00451f",
      [368, 330, 292]
        .map(
          (y) =>
            `<g><path d="M180 ${y}V${y + 26}A76 24 0 0 0 332 ${y + 26}V${y}Z" fill="#dc9a22"/><ellipse cx="256" cy="${y}" rx="76" ry="24" fill="#ffd36b"/><ellipse cx="256" cy="${y}" rx="54" ry="15" fill="none" stroke="#e9b244" stroke-width="5"/></g>`,
        )
        .join(""),
    ),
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

/** The sun on the water, seen through a doorway of cut paper. */
function drawHorizon({ frame, paper, sky, sun, sea, shade }) {
  const [near, far, radius, line] = sun;
  const glints = [
    [0.8, 20],
    [0.55, 44],
    [0.3, 68],
  ]
    .map(
      ([width, down]) =>
        `<rect x="${256 - radius * width}" y="${line + down}" width="${radius * width * 2}" height="9" rx="4.5" fill="${near}"/>`,
    )
    .join("");
  return (
    `<defs>${cut("cut", { color: shade[0], opacity: shade[1] })}${gradient("sky", [
      [0, sky[0]],
      [1, sky[1]],
    ])}${gradient("sun", [
      [0, near],
      [1, far],
    ])}${gradient("sea", [
      [0, sea[0]],
      [1, sea[1]],
    ])}<clipPath id="door"><path d="${doorway(86)}"/></clipPath></defs>${rect(frame)}` +
    layers([200, 162, 124], paper) +
    `<g filter="url(#cut)"><g clip-path="url(#door)">${rect("url(#sky)")}<circle cx="256" cy="${line}" r="${radius}" fill="url(#sun)"/><rect x="150" y="${line}" width="212" height="140" fill="url(#sea)"/>${glints}</g></g>`
  );
}

/** One strip of paper, folded three times. */
function drawRibbon() {
  const fold = (points, fill) => `<polygon points="${points}" fill="${fill}"/>`;
  return (
    `<defs>${gradient("tile", [
      [0, "#1b6b4a"],
      [1, "#0c3a27"],
    ])}` +
    gradient("up", [
      [0, "#ffffff"],
      [1, "#f3ecdf"],
    ]) +
    gradient(
      "over",
      [
        [0, "#e4d9c3"],
        [1, "#d3c5a9"],
      ],
      'x2="1" y2="0"',
    ) +
    gradient(
      "turn",
      [
        [0, "#f8f2e6"],
        [1, "#e9dfcb"],
      ],
      'x2="1" y2="1"',
    ) +
    gradient("down", [
      [0, "#d9ccb2"],
      [0.35, "#fbf7ee"],
      [1, "#fffdf8"],
    ]) +
    `${shadow("lift", { y: 14, blur: 14, opacity: 0.42 })}</defs>${rect("url(#tile)")}<g filter="url(#lift)">` +
    fold("116,400 116,112 204,200 204,400", "url(#up)") +
    fold("116,112 296,112 260,200 204,200", "url(#over)") +
    fold("296,112 396,212 308,248 260,200", "url(#turn)") +
    fold("396,212 396,400 308,400 308,248", "url(#down)") +
    "</g>"
  );
}
