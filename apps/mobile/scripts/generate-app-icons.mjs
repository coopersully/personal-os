// Draws the icons in Settings, Look and the standalone workspace apps:
//   app-icons/<id>.png          1024px, opaque, for the asset catalog (plugins/with-app-icons.cjs)
//   app-icons/<name>App.png     1024px, only for the corresponding standalone iPhone app
//   assets/app-icons/<id>.png   180px, the picture in the picker
//   apps/web/public/brand/home-screen/<page>.png        512px, for the pages that put a workspace
//                               on the Home Screen (apps/web/src/features/public-site/home-screen.ts)
//   targets/notifications/assets/workspace-<name>.png   192px, on that workspace's notifications
// Graphite is the app's own icon (assets/icon.png), so it only needs the small picture.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { drawAppIcons } from "../app-icons/artwork.mjs";
import standaloneIcons from "../app-icons/standalone.json" with { type: "json" };
import { drawWorkspaceIcons } from "../app-icons/workspaces.mjs";

const root = resolve(import.meta.dirname, "../../..");
const mobile = resolve(root, "apps/mobile");
const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);
async function render(file, size, svg) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(
    `<style>html,body{margin:0}body>svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  );
  await writeFile(resolve(mobile, file), await page.screenshot());
  await page.close();
}

const square = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${body}</svg>`;

try {
  for (const name of Object.values(standaloneIcons)) {
    const svg = await readFile(resolve(mobile, `app-icons/standalone/${name}.svg`), "utf8");
    await render(`app-icons/${name}App.png`, 1024, svg);
  }
  if (!process.argv.includes("--standalone")) await renderPicker();
} finally {
  await browser.close();
}

async function renderPicker() {
  const wordmark = await readFile(
    resolve(root, "docs/design/brand-assets/wordmark-baskervville.svg"),
    "utf8",
  );
  const serif = wordmark.match(/ d="([^"]+)"/)?.[1];
  if (!serif) throw new Error("Expected the wordmark’s outlined n");
  const walnut = `data:image/png;base64,${await readFile(
    resolve(root, "docs/design/brand-assets/agents/walnut-tile.png"),
    "base64",
  )}`;
  const catalog = JSON.parse(await readFile(resolve(mobile, "app-icons/catalog.json"), "utf8"));
  const artwork = drawAppIcons({ serif, walnut });
  const graphite = await readFile(resolve(root, "apps/web/public/icon-maskable.svg"), "utf8");

  /** A workspace's Home Screen page, by icon id: Mail is /open/mail/ and MailSun is /open/mail-sun/. */
  const workspaceIcons = Object.fromEntries(
    Object.keys(drawWorkspaceIcons()).map((id) => [id, id.replace("Sun", "-sun").toLowerCase()]),
  );

  for (const { id } of catalog) {
    const primary = id === "Graphite";
    const svg = primary ? graphite : square(artwork[id]);
    if (!primary && !artwork[id]) throw new Error(`No artwork for ${id}`);
    for (const [file, size] of [
      ...(primary ? [] : [[`app-icons/${id}.png`, 1024]]),
      [`assets/app-icons/${id}.png`, 180],
      ...(workspaceIcons[id]
        ? [[`../web/public/brand/home-screen/${workspaceIcons[id]}.png`, 512]]
        : []),
      // Notifications use the Solid set, which is the default.
      ...(workspaceIcons[id] && !id.endsWith("Sun")
        ? [[`targets/notifications/assets/workspace-${workspaceIcons[id]}.png`, 192]]
        : []),
    ]) {
      await render(file, size, svg);
    }
  }
}
