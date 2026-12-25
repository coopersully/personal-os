// Render the existing canonical mark with an opaque background for Apple's app icon contract, and
// the mark iOS shows while the app starts, in the colors `LaunchMark` continues with.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { colorRoles } from "@personal-os/design-tokens/native";
import { chromium } from "@playwright/test";

const root = resolve(import.meta.dirname, "../../..");
const svg = await readFile(resolve(root, "apps/web/public/icon-maskable.svg"), "utf8");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
  await page.setContent(
    `<style>html,body{margin:0;background:white}body>svg{display:block;width:1024px;height:1024px}</style>${svg}`,
  );
  await writeFile(
    resolve(root, "apps/mobile/assets/icon.png"),
    await page.screenshot({ omitBackground: false }),
  );
  // The launch mark is flat, like `NohmiMark`: icon.svg's own n on a plain tile.
  const mark = await readFile(resolve(root, "apps/web/public/icon.svg"), "utf8");
  const letter = mark.match(/<svg aria-hidden="true".*?<\/svg>/s)?.[0];
  if (!letter) throw new Error("icon.svg no longer holds the n as its own svg.");
  const { light, dark } = colorRoles;
  for (const [name, tile, glyph] of [
    ["launch-mark", light.canvas, light.foreground],
    ["launch-mark-dark", dark.foreground, dark.canvas],
  ]) {
    await page.setViewportSize({ width: 352, height: 352 });
    await page.setContent(
      `<style>html,body{margin:0}body>svg{display:block;width:352px;height:352px}</style><svg viewBox="0 0 512 512"><rect width="512" height="512" rx="116" fill="${tile}"/>${letter.replace(/fill="[^"]*"/, `fill="${glyph}"`)}</svg>`,
    );
    await writeFile(
      resolve(root, `apps/mobile/assets/${name}.png`),
      await page.screenshot({ omitBackground: true }),
    );
  }
} finally {
  await browser.close();
}
