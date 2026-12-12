// Export the production identity and editable campaign artwork from the two masters.
import { readFile, writeFile } from "node:fs/promises";

const assets = new URL("../docs/design/brand-assets/", import.meta.url);
const publicDir = new URL("../apps/web/public/", import.meta.url);
const icon = await readFile(new URL("icon.svg", publicDir), "utf8");
const wordmark = await readFile(new URL("wordmark-baskervville.svg", assets), "utf8");

function innerArtwork(svg) {
  return svg.slice(svg.indexOf(">") + 1, svg.lastIndexOf("</svg>")).trim();
}

async function save(name, viewBox, label, body) {
  await writeFile(
    new URL(name, assets),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${label}">\n${body}\n</svg>\n`,
  );
}

const bounds = wordmark.match(/viewBox="([^"]+)"/)?.[1];
const initial = icon.match(/<svg (?:aria-hidden="true" )?x="[^"]+"[\s\S]*?<\/svg>/)?.[0];
if (!bounds || !initial)
  throw new Error("Expected outlined wordmark bounds and an inset n in the icon");
const [, , width, height] = bounds.split(/\s+/).map(Number);
const ink = "#18181b";
const word = innerArtwork(wordmark);
const tile = innerArtwork(icon).replace(initial, "").trim();
const wordWidth = (52 * width) / height;
const maskable = icon.replace(' rx="116"', "").replace(/^.*<rect id="edge-reflection".*\n/m, "");
await writeFile(new URL("icon-maskable.svg", publicDir), maskable);
await writeFile(new URL("wordmark.svg", publicDir), wordmark);
await save("tile.svg", "0 0 512 512", "graphite tile", tile);
await save("initial.svg", "0 0 512 512", "white Baskervville n", initial);
await save("wordmark-reverse.svg", bounds, "nohmi", `<g fill="#fafafa">${word}</g>`);
await save(
  "lockup.svg",
  `0 0 ${100 + wordWidth} 80`,
  "nohmi",
  `<svg aria-hidden="true" id="mark" width="80" height="80" viewBox="0 0 512 512">${innerArtwork(icon)}</svg>\n` +
    `<svg aria-hidden="true" id="lettering" x="100" y="14" width="${wordWidth}" height="52" viewBox="${bounds}" fill="${ink}">${word}</svg>`,
);

// Embed the photograph so exported covers travel as one file. The photo, paper,
// outlined wordmark and editable headline remain separately selectable objects.
for (const [scene, alignment, photographer, photoId] of [
  ["bicycle", "xMidYMax", "Annaëlle Quionquion", "15522419"],
  ["pottery", "xMaxYMid", "Quang Nguyen Vinh", "2156063"],
  ["reading", "xMidYMid", "Biferyal", "7649786"],
]) {
  const photo = await readFile(new URL(`photos/${scene}.webp`, assets));
  await save(
    `cover-${scene}.svg`,
    "0 0 1080 720",
    `nohmi campaign cover, ${scene}`,
    [
      `<metadata>Photo by ${photographer}, https://www.pexels.com/photo/${photoId}/ · https://www.pexels.com/license/</metadata>`,
      '<rect id="paper" width="1080" height="720" fill="#f3f0e8"/>',
      `<image id="photograph" x="498" y="24" width="558" height="672" preserveAspectRatio="${alignment} slice" href="data:image/webp;base64,${photo.toString("base64")}"/>`,
      `<svg aria-hidden="true" id="wordmark" x="44" y="46" width="145" height="${(145 * height) / width}" viewBox="${bounds}" fill="${ink}">${word}</svg>`,
      `<text id="headline" x="44" y="477" fill="${ink}" font-family="Geist, Helvetica, Arial, sans-serif" font-size="65" font-weight="500" letter-spacing="-3"><tspan x="44">a little less</tspan><tspan x="44" dy="69">to keep in</tspan><tspan x="44" dy="69">your head.</tspan></text>`,
    ].join("\n"),
  );
}
