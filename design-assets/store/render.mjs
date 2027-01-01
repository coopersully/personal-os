/**
 * Draws the store pictures from raw captures. Run from the repository root:
 *   node design-assets/store/render.mjs [raw folder] [output folder] [frame id ...]
 * Needs Playwright and its Chromium. Raw captures are 1320 x 2868.
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { frames } from "./frames.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = import.meta.dirname;
const raw = resolve(process.argv[2] ?? join(here, "raw"));
const out = resolve(process.argv[3] ?? join(here, "out"));
const only = process.argv.slice(4);

const data = (path, type) => `data:${type};base64,${readFileSync(path).toString("base64")}`;
const font = (name) => data(join(here, "fonts", name), "font/woff2");
const wordmark = readFileSync(
  join(here, "../../docs/design/brand-assets/wordmark-baskervville.svg"),
  "utf8",
);

const shotPath = (name) =>
  ["png", "jpg", "webp"].map((type) => join(raw, `${name}.${type}`)).find(existsSync);
const shot = (name) => {
  const path = shotPath(name);
  if (!path) throw new Error(`Missing capture ${name} in ${raw}.`);
  return data(path, `image/${path.endsWith("jpg") ? "jpeg" : path.split(".").at(-1)}`);
};

const css = `
@font-face{font-family:Baskervville;font-style:italic;src:url(${font("baskervville-latin-400-italic.woff2")})}
@font-face{font-family:Geist;font-weight:100 900;src:url(${font("geist-latin-wght-normal.woff2")})}
*{box-sizing:border-box;margin:0}
body{width:100vw;height:100vh;overflow:hidden;background:#f6f2ea;color:#1c1a17;font-family:Geist}
body.dark{background:#1c1a17;color:#f6f2ea}
h1{font:italic 400 1em/1.06 Baskervville;letter-spacing:-.015em;white-space:pre-line;text-wrap:balance}
p{font-weight:400;letter-spacing:-.012em;line-height:1.35;opacity:.68;text-wrap:balance}
.phone{position:relative;background:#1e1e22;border-radius:calc(var(--w)*.158);padding:calc(var(--w)*.024);width:var(--w);
  box-shadow:0 calc(var(--w)*.045) calc(var(--w)*.1) calc(var(--w)*-.035) rgb(60 48 30/.34)}
.dark .phone{background:#3a3835;box-shadow:none}
.phone img{display:block;width:100%;border-radius:calc(var(--w)*.136)}
`;

const phone = (name, width) =>
  `<div class="phone" style="--w:${width}"><img src="${shot(name)}" alt=""></div>`;

/** One App Store frame. Everything is in vw, so one layout fills both iPhone sizes. */
const storeFrame = (frame) => `<body class="${frame.dark ? "dark" : ""}">
<main style="height:100%;display:flex;flex-direction:column;align-items:center;text-align:center">
<h1 style="font-size:11.4vw;margin-top:9vw">${frame.title}</h1>
<p style="font-size:3.75vw;margin-top:2.8vw;max-width:84vw">${frame.line}</p>
<div style="margin-top:auto;margin-bottom:5.5vw">${phone(frame.shot, frame.title.includes("\n") ? "77vw" : "82vw")}</div>
</main></body>`;

/** The wide card for link previews, GitHub and posts. */
const card = `<body><main style="height:100%;display:grid;grid-template-columns:47% 53%;align-items:center">
<div style="padding-left:7vw"><div style="width:20vw">${wordmark.replace("<svg ", '<svg style="width:100%;display:block" ')}</div>
<h1 style="font-size:4.5vw;margin-top:4vw;white-space:normal">a little less to keep in your head.</h1>
<p style="font-size:1.75vw;margin-top:2vw;max-width:34vw">Mail, tasks, calendar, notes and money in one place.</p></div>
<div style="display:flex;gap:2vw;align-self:start;padding-top:5vw;justify-content:center">
<div>${phone("01-today-light", "21.5vw")}</div><div style="margin-top:6vw">${phone("13-finances-light", "21.5vw")}</div></div>
</main></body>`;

const sizes = { "iphone-6.9": [1320, 2868], "iphone-6.3": [1206, 2622] };
const cards = { "link-preview": [1200, 630], github: [1280, 640], wide: [1920, 1080] };

const browser = await chromium.launch();
try {
  const draw = async (html, [width, height], path, options) => {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.setContent(
      `<!doctype html><html lang="en"><head><style>${css}</style></head>${html}</html>`,
    );
    await page.evaluate(() => document.fonts.ready);
    const wide = await page.evaluate(() =>
      [...document.querySelectorAll("h1, p")].some(
        (node) => node.getBoundingClientRect().right > innerWidth || node.scrollWidth > node.clientWidth + 1,
      ),
    );
    if (wide) throw new Error(`${path}: words run past the edge.`);
    await page.screenshot({ path, ...options });
    await page.close();
  };
  const jpeg = { type: "jpeg", quality: 94 };
  for (const [name, size] of Object.entries(sizes)) {
    mkdirSync(join(out, name), { recursive: true });
    for (const frame of frames) {
      if (only.length && !only.includes(frame.id)) continue;
      await draw(storeFrame(frame), size, join(out, name, `${frame.id}.jpg`), jpeg);
    }
  }
  if (!only.length || only.includes("cards")) {
    mkdirSync(join(out, "cards"), { recursive: true });
    for (const [name, size] of Object.entries(cards))
      await draw(card, size, join(out, "cards", `${name}.jpg`), jpeg);
  }
} finally {
  await browser.close();
}
