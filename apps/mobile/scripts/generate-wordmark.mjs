// Run from apps/mobile: pnpm exec tsx scripts/generate-wordmark.mjs
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

// The outlined Baskervville Italic wordmark stays canonical in apps/web/public/wordmark.svg.
// Native bundles its rendered pixels as a template image (tinted by the theme at runtime),
// never a second copy of the outlines or a hand-drawn mark.
const HEIGHT = 36;
const source = await readFile(
  resolve(import.meta.dirname, "../../web/public/wordmark.svg"),
  "utf8",
);
const [, , , viewWidth, viewHeight] =
  source.match(/viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/) ?? [];
if (!viewWidth || !viewHeight) throw new Error("The canonical wordmark has no viewBox.");
const width = Math.ceil((HEIGHT * Number(viewWidth)) / Number(viewHeight));
const directory = resolve(import.meta.dirname, "../assets/brand");
await mkdir(directory, { recursive: true });
const browser = await chromium.launch();
try {
  for (const scale of [1, 2, 3]) {
    const page = await browser.newPage({
      viewport: { width, height: HEIGHT },
      deviceScaleFactor: scale,
    });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:${width}px;height:${HEIGHT}px}</style>${source}`,
    );
    await writeFile(
      resolve(directory, `wordmark${scale === 1 ? "" : `@${scale}x`}.png`),
      await page.screenshot({ omitBackground: true }),
    );
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(`wordmark ${width}×${HEIGHT}`);
