import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const projectRoot = resolve(import.meta.dirname, "..");
const stylesheet = await readFile(resolve(projectRoot, "apps/web/src/styles.css"), "utf8");
// Shared `--role-*` values are generated from packages/design-tokens and imported by styles.css.
const sharedRoles = await readFile(
  resolve(projectRoot, "packages/design-tokens/src/generated/web.css"),
  "utf8",
);
const sharedRole = /^--role-[\w-]+$/;

function blockRangeFor(selector, source = stylesheet) {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(`^${escapedSelector}\\s*\\{`, "m").exec(source);
  if (!match || match.index === undefined)
    throw new Error(`Could not find ${selector} theme block.`);
  const openingBrace = source.indexOf("{", match.index);
  let depth = 0;

  for (let index = openingBrace; index < source.length; index += 1) {
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") depth -= 1;
    if (depth === 0) return [openingBrace, index + 1];
  }

  throw new Error(`Could not read ${selector} theme block.`);
}

function blockFor(selector, source = stylesheet) {
  const [openingBrace, end] = blockRangeFor(selector, source);
  return source.slice(openingBrace + 1, end - 1);
}

function tokensFor(selector, parentTokens = {}, source = stylesheet) {
  const tokens = { ...parentTokens };
  for (const match of blockFor(selector, source).matchAll(/^(\s*--[\w-]+):\s*([^;]+);/gm)) {
    tokens[match[1].trim()] = match[2].trim();
  }
  return tokens;
}

/** Whether a token resolves through a generated shared role, whose value iPhone owns. */
function resolvesToSharedRole(tokens, token, trail = []) {
  if (sharedRole.test(token)) return true;
  const reference = tokens[token]?.match(/^var\((--[\w-]+)\)$/)?.[1];
  return reference && !trail.includes(token)
    ? resolvesToSharedRole(tokens, reference, [...trail, token])
    : false;
}

function resolveColor(tokens, token, trail = []) {
  if (trail.includes(token))
    throw new Error(`Circular theme token: ${[...trail, token].join(" → ")}`);
  const value = tokens[token];
  if (!value) throw new Error(`Missing theme token ${token}.`);
  if (/^#[\da-f]{6}$/i.test(value)) return value;
  const reference = value.match(/^var\((--[\w-]+)\)$/)?.[1];
  if (reference) return resolveColor(tokens, reference, [...trail, token]);
  throw new Error(`${token} must resolve to a hex color; received ${value}.`);
}

function relativeLuminance(hex) {
  const channels = hex
    .slice(1)
    .match(/.{2}/g)
    .map((channel) => Number.parseInt(channel, 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(first, second) {
  const [lighter, darker] = [relativeLuminance(first), relativeLuminance(second)].sort(
    (left, right) => right - left,
  );
  return (lighter + 0.05) / (darker + 0.05);
}

function oklabChroma(hex) {
  const [red, green, blue] = hex
    .slice(1)
    .match(/.{2}/g)
    .map((channel) => Number.parseInt(channel, 16) / 255)
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  const linearLightness = Math.cbrt(
    0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue,
  );
  const linearMedium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const linearShort = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  const a =
    1.9779984951 * linearLightness - 2.428592205 * linearMedium + 0.4505937099 * linearShort;
  const b =
    0.0259040371 * linearLightness + 0.7827717662 * linearMedium - 0.808675766 * linearShort;
  return Math.hypot(a, b);
}

const sharedLight = tokensFor(":root", {}, sharedRoles);
const sharedDark = tokensFor(".dark", sharedLight, sharedRoles);
for (const token of Object.keys(sharedDark)) {
  if (!sharedRole.test(token)) continue;
  if (!/^#[\da-f]{6}$/.test(sharedLight[token] ?? "") || !/^#[\da-f]{6}$/.test(sharedDark[token]))
    throw new Error(`${token} must be generated as a hex color in both themes.`);
}
const light = tokensFor(":root", sharedLight);
const dark = tokensFor(".dark", { ...light, ...sharedDark });
const violations = [];

const pairs = [
  {
    background: "--accent",
    foreground: "--accent-foreground",
    maxDelta: 5,
    min: 4.5,
    name: "quiet interaction",
  },
  {
    background: "--canvas",
    foreground: "--surface",
    maxDelta: 0.15,
    // The shared iPhone canvas and grouped surface separate by 1.10:1 in light mode.
    min: 1.1,
    name: "canvas/card separation",
  },
  ...["--canvas", "--surface", "--sidebar"].map((background) => ({
    background,
    foreground: "--popover",
    maxDelta: 0.75,
    min: 1.1,
    name: `overlay separation from ${background}`,
  })),
  ...["--popover", "--selection"].map((background) => ({
    background,
    foreground: "--content-secondary",
    maxDelta: 4,
    min: 4.5,
    name: `supporting content on ${background}`,
  })),
  {
    background: "--canvas",
    foreground: "--content-primary",
    maxDelta: 2,
    min: 12,
    name: "primary content",
  },
  {
    background: "--surface",
    foreground: "--content-secondary",
    maxDelta: 1,
    min: 4.5,
    name: "supporting content",
  },
  {
    background: "--sidebar",
    foreground: "--sidebar-foreground",
    maxDelta: 1,
    min: 4.5,
    name: "sidebar content",
  },
  {
    background: "--primary",
    foreground: "--primary-foreground",
    maxDelta: 1.1,
    min: 4.5,
    name: "primary action",
  },
  {
    background: "--status-danger-surface",
    foreground: "--status-danger-foreground",
    maxDelta: 1,
    min: 4.5,
    name: "danger status",
  },
  {
    background: "--status-info-surface",
    foreground: "--status-info-foreground",
    maxDelta: 1,
    min: 4.5,
    name: "info status",
  },
  {
    background: "--status-success-surface",
    foreground: "--status-success-foreground",
    maxDelta: 1,
    min: 4.5,
    name: "success status",
  },
  {
    background: "--status-warning-surface",
    foreground: "--status-warning-foreground",
    maxDelta: 1,
    min: 4.5,
    name: "warning status",
  },
  {
    background: "--calendar-event-surface",
    foreground: "--calendar-event-foreground",
    maxDelta: 1,
    min: 4.5,
    name: "calendar event",
  },
  {
    background: "--calendar-event-surface",
    foreground: "--calendar-event-muted",
    maxDelta: 1,
    min: 4.5,
    name: "calendar metadata",
  },
  // Identity tints label navigation on the canvas and mark icons, charts and edges on cards.
  ...["calendar", "tasks", "mail", "finances"].map((workspace) => ({
    background: "--canvas",
    foreground: `--workspace-${workspace}-accent`,
    maxDelta: 1.5,
    min: 4.5,
    name: `${workspace} workspace identity`,
  })),
  ...["calendar", "tasks", "mail", "finances"].map((workspace) => ({
    background: "--surface",
    foreground: `--workspace-${workspace}-accent`,
    maxDelta: 1.5,
    min: 3,
    name: `${workspace} workspace identity on cards`,
  })),
  ...["calendar", "tasks", "mail", "finances"].map((workspace) => ({
    background: `--workspace-${workspace}-fill`,
    foreground: "--workspace-icon-foreground",
    maxDelta: 1.5,
    min: 4.5,
    name: `${workspace} solid workspace icon`,
  })),
];

for (const workspace of ["calendar", "tasks", "mail", "finances"]) {
  const token = `--workspace-${workspace}-accent`;
  if (!new RegExp(`^\\s*${token}:`, "m").test(blockFor(".dark"))) {
    violations.push(`${token} must be calibrated explicitly in the dark theme block.`);
  }
  for (const [themeName, theme] of [
    ["light", light],
    ["dark", dark],
  ]) {
    const chroma = oklabChroma(resolveColor(theme, token));
    if (chroma < 0.12) {
      violations.push(
        `${token} must remain a high-chroma workspace identity in ${themeName} mode; received ${chroma.toFixed(3)} OKLab chroma.`,
      );
    }
  }
}

for (const { background, foreground, maxDelta, min, name } of pairs) {
  const lightRatio = contrast(resolveColor(light, foreground), resolveColor(light, background));
  const darkRatio = contrast(resolveColor(dark, foreground), resolveColor(dark, background));
  if (lightRatio < min || darkRatio < min) {
    violations.push(
      `${name} needs ${min}:1 contrast (light ${lightRatio.toFixed(2)}:1, dark ${darkRatio.toFixed(2)}:1).`,
    );
  }
  // When both sides are shared roles, the token source (iPhone) owns their cross-theme balance.
  const shared = [light, dark].every(
    (theme) => resolvesToSharedRole(theme, foreground) && resolvesToSharedRole(theme, background),
  );
  if (!shared && Math.abs(lightRatio - darkRatio) > maxDelta) {
    violations.push(
      `${name} themes differ by more than ${maxDelta}:1 (light ${lightRatio.toFixed(2)}:1, dark ${darkRatio.toFixed(2)}:1).`,
    );
  }
}

for (const [name, theme] of [
  ["light", light],
  ["dark", dark],
]) {
  const canvas = resolveColor(theme, "--canvas");
  const surface = resolveColor(theme, "--surface");
  const subtle = resolveColor(theme, "--surface-subtle");
  if (canvas === surface || surface === subtle || canvas === subtle) {
    violations.push(`${name} flat surfaces need three distinct neutral tones.`);
  }
  for (const token of [
    "--material-rose",
    "--material-coral",
    "--material-amber",
    "--material-green",
    "--material-teal",
    "--material-blue",
    "--material-indigo",
    "--material-violet",
  ]) {
    if (contrast(resolveColor(theme, "--material-foreground"), resolveColor(theme, token)) < 4.5) {
      violations.push(`${name} ${token} needs 4.5:1 contrast with material foreground.`);
    }
  }
}

const tokenBlockRanges = [blockRangeFor(":root"), blockRangeFor(".dark")];

// This stylesheet loads after Tailwind's utility layer. A generic inherited
// button colour would therefore override semantic `text-*-foreground`
// utilities and can erase text on primary controls in either theme.
const globalButtonRule = /(?:^|\n)button\s*\{([^}]*)\}/m.exec(stylesheet);
if (globalButtonRule?.[1] && /\bcolor\s*:\s*inherit\b/.test(globalButtonRule[1])) {
  violations.push(
    "Global `button { color: inherit; }` overrides semantic button foreground tokens. Remove it or scope it to a non-interactive component.",
  );
}

for (const match of stylesheet.matchAll(/#[\da-f]{3,8}\b|rgba\(/gi)) {
  if (/^#(?:fff(?:fff)?|000(?:000)?)$/i.test(match[0])) {
    violations.push(
      `Pure white/black ${match[0]} is not permitted in the app theme; use a neutral scale tone.`,
    );
  }
  const index = match.index ?? -1;
  if (!tokenBlockRanges.some(([start, end]) => index >= start && index < end)) {
    const line = stylesheet.slice(0, index).split("\n").length;
    violations.push(`styles.css:${line} uses ${match[0]} outside the semantic token blocks.`);
  }
}

// Page overrides must share the primitive radius scale, rather than bypass it.
for (const match of stylesheet.matchAll(/border-radius:\s*([^;]+);/g)) {
  const value = match[1];
  if (
    /(?<![\w-])(?:\d*\.)?\d+(?:px|rem|em)/.test(value) &&
    value !== "999px" &&
    value !== "min(var(--radius-sm), 0.3em)"
  ) {
    violations.push(`Use a shared radius token instead of border-radius: ${value}.`);
  }
}

if (violations.length > 0) {
  console.error(`Theme token contract violations:\n${violations.join("\n")}`);
  process.exit(1);
}
