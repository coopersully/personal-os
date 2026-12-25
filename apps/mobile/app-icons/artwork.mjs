// The artwork behind every alternate app icon, drawn on a 512 square with no rounded corners:
// iOS applies its own mask. The names people see, and the order, are in catalog.json. Each icon is
// the brand's n with one simple idea, in two or three colors, and holds up at 60 points
// (docs/design/brand-kit.md, "Icons you can pick").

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
    // An @ around the n: its last stroke runs on into the ring.
    Mail:
      `${rect("#d4005a")}<path transform="translate(238 250) scale(.38) translate(-260.7 221)" fill="#ffffff" d="${serif.replace(/Q433\.13.*$/, "L418 14L375.54 14Z")}"/>` +
      `<path d="M286 326H352C400 326 426 296 426 252A170 170 0 1 0 346 402" fill="none" stroke="#ffffff" stroke-width="27"/><circle cx="346" cy="402" r="13.5" fill="#ffffff"/>`,
    // A checkbox, with the n as its check.
    Tasks:
      `${rect("#7928ff")}<path d="M146 138A62 62 0 0 0 84 200V360A62 62 0 0 0 146 422H316A62 62 0 0 0 378 370" fill="none" stroke="#ffffff" stroke-width="30" stroke-linecap="round"/>` +
      n('fill="#ffffff"', { x: 298, y: 216, size: 0.54 }),
    // Today, ringed in the month.
    Calendar:
      rect("#005be6") +
      [
        ["17", 72, 72],
        ["18", 256, 72],
        ["19", 440, 72],
        ["24", 36, 256],
        ["26", 476, 256],
        ["31", 72, 440],
        ["1", 256, 440],
        ["2", 440, 440],
      ]
        .map(([day, x, y]) => number(day, x, y))
        .join("") +
      `<circle cx="256" cy="256" r="128" fill="#ffffff"/>${n('fill="#005be6"', { size: 0.33 })}`,
    // Two bars through it, the way a letter becomes a currency.
    Finances:
      rect("#007f3d") +
      n('fill="#ffffff"', { size: 0.66 }) +
      `<path d="M74 228H438M74 294H438" stroke="#007f3d" stroke-width="46"/><path d="M74 228H438M74 294H438" stroke="#ffffff" stroke-width="24"/>`,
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

/** Geist Medium figures, outlined (SIL OFL 1.1): each one's width and shape. */
const figures = {
  1: [406, "M189 0V506H39V593H100Q140 593 165 603Q190 614 201 640Q212 665 212 710H297V0Z"],
  2: [
    630,
    "M59 0Q59 80 83 143Q107 206 165 260Q223 314 325 368Q374 393 403 415Q433 436 446 459Q459 482 459 515Q459 549 445 573Q430 598 402 613Q374 627 331 627Q263 627 224 591Q184 554 174 486L62 493Q74 600 143 663Q213 726 331 726Q407 726 461 700Q514 673 543 626Q571 579 571 517Q571 463 553 424Q535 385 493 351Q451 318 379 280Q287 231 240 183Q193 136 190 99H571V0Z",
  ],
  3: [
    625,
    "M309 -16Q186 -16 120 41Q53 98 48 191L159 197Q165 136 205 110Q246 83 309 83Q351 83 387 95Q422 106 443 133Q465 159 465 202Q465 266 422 297Q379 327 308 327H249V421H308Q365 421 403 444Q441 467 441 524Q441 574 409 601Q377 627 311 627Q247 627 214 602Q181 577 175 534L64 540Q74 624 138 675Q201 726 311 726Q387 726 441 702Q495 679 524 635Q553 591 553 532Q553 467 511 426Q470 385 390 370V388Q477 377 527 326Q577 276 577 198Q577 131 543 83Q509 34 449 9Q389 -16 309 -16Z",
  ],
  4: [629, "M386 0V148H28V240L373 710H494V246H581V148H494V0ZM151 246H386V560Z"],
  6: [
    604,
    "M308 -16Q224 -16 166 21Q108 59 78 131Q48 202 48 304Q48 393 64 469Q79 546 113 603Q147 661 202 693Q256 726 335 726Q433 726 488 678Q542 631 563 552L456 543Q444 582 417 605Q389 628 335 628Q253 628 206 558Q159 488 155 344L136 348Q147 382 173 410Q200 439 239 456Q279 474 329 474Q400 474 454 444Q507 415 537 361Q566 307 566 235Q566 157 533 100Q501 44 443 14Q385 -16 308 -16ZM309 80Q374 80 415 122Q456 163 456 235Q456 280 438 313Q421 347 389 365Q358 383 316 383Q272 383 237 365Q202 347 182 313Q162 280 162 235Q162 190 180 155Q198 120 231 100Q264 80 309 80Z",
  ],
  7: [
    531,
    "M173 0Q173 110 203 217Q232 325 287 424Q341 524 417 611H20V710H531V618Q447 522 391 426Q336 331 310 226Q283 122 283 0Z",
  ],
  8: [
    624,
    "M312 -16Q231 -16 169 8Q107 32 73 79Q38 126 38 194Q38 272 85 323Q133 374 211 391L213 371Q149 386 111 426Q72 466 72 531Q72 588 101 632Q131 676 184 701Q238 726 312 726Q386 726 440 701Q494 676 523 632Q552 588 552 531Q552 466 514 426Q475 387 411 371L413 391Q492 374 539 323Q586 272 586 194Q586 126 552 79Q517 32 455 8Q394 -16 312 -16ZM312 83Q386 83 430 114Q474 144 474 205Q474 263 434 298Q394 333 312 333Q231 333 191 298Q150 263 150 205Q150 144 194 114Q238 83 312 83ZM312 422Q373 422 407 448Q440 473 440 526Q440 572 408 600Q375 628 312 628Q250 628 217 600Q184 572 184 526Q184 473 217 448Q251 422 312 422Z",
  ],
  9: [
    606,
    "M276 -16Q185 -16 127 28Q70 72 48 145L157 152Q169 119 199 100Q228 82 276 82Q360 82 404 148Q447 214 448 362L469 357Q443 294 393 261Q343 228 274 228Q205 228 152 258Q99 289 68 344Q38 399 38 472Q38 551 70 608Q103 664 160 695Q218 726 291 726Q383 726 442 685Q501 644 529 570Q558 495 558 391Q558 301 542 226Q527 151 494 97Q461 43 407 14Q354 -16 276 -16ZM289 321Q334 321 368 339Q402 357 421 390Q441 424 441 472Q441 518 423 553Q405 589 372 609Q339 630 293 630Q248 630 216 610Q184 590 166 555Q149 519 149 473Q149 426 167 392Q185 358 216 340Q247 321 289 321Z",
  ],
};

/** A day of the month, centered on a point. */
function number(day, x, y) {
  const digits = [...day].map((digit) => figures[digit]);
  let at = -digits.reduce((sum, [width]) => sum + width, 0) / 2;
  const shapes = digits.map(([width, shape]) => {
    const placed = `<path transform="translate(${at} 0)" d="${shape}"/>`;
    at += width;
    return placed;
  });
  return `<g transform="translate(${x} ${y + 39}) scale(.11 -.11)" fill="#7fb0ff">${shapes.join("")}</g>`;
}
