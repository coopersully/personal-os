// Render the existing canonical mark with an opaque background for Apple's app icon contract.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

const root = resolve(import.meta.dirname, "../../..");
const svg = await readFile(resolve(root, "apps/web/public/icon-maskable.svg"), "utf8");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
  await page.setContent(
    `<style>html,body{margin:0;background:white}svg{display:block;width:1024px;height:1024px}</style>${svg}`,
  );
  await writeFile(
    resolve(root, "apps/mobile/assets/icon.png"),
    await page.screenshot({ omitBackground: false }),
  );

  // Isolate the authored eyes before rasterizing, so the account button can supply its own surface.
  const favicon = await readFile(resolve(root, "apps/web/public/icon.svg"), "utf8");
  // Matching transparent layers let the native welcome scene turn the ribbon independently.
  await page.setViewportSize({ width: 640, height: 640 });
  await page.setContent(favicon);
  await page.evaluate(() => {
    const svg = document.querySelector("svg");
    svg.replaceChildren(
      ...["defs", "#orb", "#eyes", "#ribbon"].map((part) => svg.querySelector(part)),
    );
    svg.setAttribute("viewBox", "48 48 416 416");
    svg.setAttribute("width", "640");
    svg.setAttribute("height", "640");
    document.body.style.margin = "0";
  });
  await page.addStyleTag({ content: "#ribbon { visibility: hidden }" });
  await page.screenshot({
    path: resolve(root, "apps/mobile/assets/welcome-orb.png"),
    omitBackground: true,
  });
  await page.addStyleTag({
    content: "#ribbon { visibility: visible } #orb, #eyes { visibility: hidden }",
  });
  await page.screenshot({
    path: resolve(root, "apps/mobile/assets/welcome-aura.png"),
    omitBackground: true,
  });
  await page.setViewportSize({ width: 96, height: 96 });
  await page.setContent(favicon);
  await page.evaluate(() => {
    const svg = document.querySelector("svg");
    const eyes = svg.querySelector("#eyes").cloneNode(true);
    svg.replaceChildren(svg.querySelector("defs"), eyes);
    svg.setAttribute("viewBox", "177 162 158 158");
    svg.setAttribute("width", "96");
    svg.setAttribute("height", "96");
    document.body.style.margin = "0";
  });
  await page.screenshot({
    path: resolve(root, "apps/mobile/assets/agent-eyes.png"),
    omitBackground: true,
  });
  // A template glyph uses the orb outline and the same eye silhouettes at menu-icon weight.
  await page.evaluate(() => {
    const svg = document.querySelector("svg");
    svg.setAttribute("viewBox", "91 91 330 330");
    const orb = document.createElementNS(svg.namespaceURI, "circle");
    for (const [key, value] of Object.entries({
      cx: "256",
      cy: "256",
      r: "143",
      fill: "none",
      stroke: "black",
      "stroke-width": "22",
    }))
      orb.setAttribute(key, value);
    svg.append(orb);
  });
  await page.screenshot({
    path: resolve(root, "apps/mobile/assets/navigation/AgentChat.png"),
    omitBackground: true,
  });
} finally {
  await browser.close();
}
