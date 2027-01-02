import { readdir, readFile } from "node:fs/promises";
import { relative, resolve } from "node:path";

// reicon-react is the only icon pack nohmi may use, and every glyph is reached through the registry
// in apps/web/src/components/icons.ts. See docs/design/system.md for the contract this enforces.
const repositoryRoot = resolve(import.meta.dirname, "..");
const scannedRoots = ["apps", "packages", "e2e"];
const registryPath = resolve(repositoryRoot, "apps", "web", "src", "components", "icons.ts");
const brandMarksPath = resolve(
  repositoryRoot,
  "apps",
  "web",
  "src",
  "components",
  "brand-marks.tsx",
);
const sourceExtensions = new Set([".ts", ".tsx"]);
const testSuffixes = [".test.ts", ".test.tsx", ".spec.ts", ".spec.tsx"];
const forbiddenPacks = [
  "lucide-react",
  "@phosphor-icons/react",
  "@tabler/icons-react",
  "react-icons",
  "@radix-ui/react-icons",
  "@heroicons/react",
  // Expo's bundled glyph sets and SF Symbols bypass the shared registry.
  "@expo/vector-icons",
  "expo-symbols",
];
const mobileRoot = resolve(repositoryRoot, "apps", "mobile");
// react-native-svg draws data and decoration, never interface glyphs. Each reviewed non-glyph use is
// listed here; a new glyph belongs in the mobile icon registry instead.
const nativeSvgAllowlist = new Set(
  [
    // The nohmi app mark, drawn in theme colors at any size.
    "apps/mobile/src/components/nohmi-mark.tsx",
    // Spending progress ring.
    "apps/mobile/src/features/briefing/today-spending.tsx",
    // The strings between the last page and the pages it leads to.
    "apps/mobile/src/features/notes/home-picture.tsx",
    // The lines between a page and the pages one link away.
    "apps/mobile/src/features/notes/map.tsx",
    // Budget progress rings.
    "apps/mobile/src/features/finances/budget-overview.tsx",
    // The disc on a toast and the ring that empties while Undo is still possible.
    "apps/mobile/src/components/app-toaster.tsx",
    // Sky gradient behind the Today hero.
    "apps/mobile/src/features/briefing/today-hero.tsx",
    // The landscape a ritual happens on, its rating moons and its countdown ring.
    "apps/mobile/src/features/briefing/ritual-scene.tsx",
    // The weather and hills across Today's header, and how much of the due ritual is done.
    "apps/mobile/src/features/briefing/sky-scene.tsx",
    "apps/mobile/src/features/briefing/ritual-card.tsx",
    "apps/mobile/src/features/briefing/ritual-timer.tsx",
    // Sky gradient behind the Mail status.
    "apps/mobile/src/features/mail/status-backdrop.ios.tsx",
    // Connected apps wired to the workspaces they reach, over the day's runs.
    "apps/mobile/src/features/settings/agents-overview.tsx",
    "apps/mobile/src/features/settings/agents-wires.tsx",
    // The person's computers side by side, and one computer's storage over time.
    "apps/mobile/src/features/settings/computers-art.tsx",
    "apps/mobile/src/features/settings/device.tsx",
    "apps/mobile/src/features/settings/desk-page.tsx",
    // Each storage account as a cloud filled as far as it is, and one account's use over time.
    "apps/mobile/src/features/settings/cloud-account.tsx",
    "apps/mobile/src/features/settings/cloud-art.tsx",
    // The large page drawings; docs/design/pictures.md holds their rules.
    "apps/mobile/src/components/picture.tsx",
    // The person’s day on the front page of Settings: a sky with the briefing, work and quiet hours on it.
    "apps/mobile/src/features/settings/day-card.tsx",
    "apps/mobile/src/features/calendar/away-picture.tsx",
    "apps/mobile/src/features/calendar/day-sky-picture.tsx",
    "apps/mobile/src/features/calendar/event-page.tsx",
    "apps/mobile/src/features/calendar/your-day.tsx",
    "apps/mobile/src/features/finances/accounts-picture.tsx",
    "apps/mobile/src/features/finances/months-card.tsx",
    "apps/mobile/src/features/finances/months-picture.tsx",
    "apps/mobile/src/features/finances/months-wide.tsx",
    // Progress: the last weeks as bars, on a card in the browser, and the small bars in rows.
    "apps/mobile/src/components/spark.tsx",
    "apps/mobile/src/features/progress/frame.tsx",
    "apps/mobile/src/features/progress/pictures.tsx",
    "apps/mobile/src/features/finances/new-bill.tsx",
    "apps/mobile/src/features/finances/overview-picture.tsx",
    "apps/mobile/src/features/finances/payday-picture.tsx",
    "apps/mobile/src/features/finances/plan-picture.tsx",
    "apps/mobile/src/features/finances/spending-picture.tsx",
    "apps/mobile/src/features/knowledge/memory-picture.tsx",
    "apps/mobile/src/features/settings/agents-night.tsx",
    "apps/mobile/src/features/mail/inbox-picture.tsx",
    "apps/mobile/src/features/rituals/steps-picture.tsx",
    "apps/mobile/src/features/tasks/goal-picture.tsx",
    "apps/mobile/src/features/tasks/project-path.tsx",
    "apps/mobile/src/features/tasks/today-picture.tsx",
    "apps/mobile/src/features/tasks/week-picture.tsx",
    // The first-run tour's small example phones.
    "apps/mobile/src/features/auth/tour-pages.tsx",
    // Setup's letter, and the four workspace headers that fold away when one is unchecked.
    "apps/mobile/src/features/onboarding/art.tsx",
    "apps/mobile/src/features/onboarding/band-art.tsx",
    "apps/mobile/src/features/auth/tour-picture-phone.tsx",
  ].map((path) => resolve(repositoryRoot, path)),
);

function importPattern(packages) {
  const alternatives = packages
    .map((packageName) => packageName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  return new RegExp(
    `(?:\\bfrom\\s*|\\bimport\\s*(?:\\(\\s*)?)["'](?:${alternatives})(?:/[^"']*)?["']`,
    "g",
  );
}

const rules = [
  {
    name: "forbidden icon pack",
    detail: "import icons from @/components/icons instead",
    pattern: importPattern(forbiddenPacks),
    appliesTo: () => true,
  },
  {
    name: "direct reicon-react import",
    detail: "only apps/web/src/components/icons.ts may import reicon-react",
    pattern: importPattern(["reicon-react"]),
    appliesTo: (path) => path !== registryPath,
  },
  {
    // Third-party brand marks are trademarks, not interface glyphs: their artwork is fixed by the
    // owner and some may not be recolored, so no icon pack can supply them. They live in one
    // reviewed module that records each mark's provenance, rather than as scattered exemptions.
    name: "inline svg markup",
    detail: "add an interface glyph to the icon registry, or a third-party mark to brand-marks.tsx",
    pattern: /<svg[\s>/]/g,
    appliesTo: (path) =>
      path !== registryPath &&
      path !== brandMarksPath &&
      !testSuffixes.some((suffix) => path.endsWith(suffix)),
  },
  {
    name: "react-native-svg outside the reviewed drawings",
    detail:
      "add an interface glyph to the mobile icon registry; list a reviewed non-glyph drawing in nativeSvgAllowlist",
    pattern:
      /<Svg[\s>/.]|(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)["']react-native-svg(?:\/[^"']*)?["']/g,
    appliesTo: (path) =>
      path.startsWith(`${mobileRoot}/`) &&
      !nativeSvgAllowlist.has(path) &&
      !testSuffixes.some((suffix) => path.endsWith(suffix)),
  },
  {
    name: "brand artwork outside the brand-mark registry",
    detail: "import BrandMark from @/components/brand-marks instead",
    pattern: importPattern(["simple-icons"]),
    appliesTo: (path) => path !== brandMarksPath,
  },
];

async function sourceFiles(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = resolve(directory, entry.name);
      if (entry.name === "node_modules" || entry.name === "dist") return [];
      if (entry.isDirectory()) return sourceFiles(path);
      if (!sourceExtensions.has(entry.name.slice(entry.name.lastIndexOf(".")))) return [];
      return [path];
    }),
  );
  return nested.flat();
}

const violations = [];
const paths = (
  await Promise.all(scannedRoots.map((root) => sourceFiles(resolve(repositoryRoot, root))))
).flat();

for (const path of paths) {
  const source = await readFile(path, "utf8");
  for (const { name, detail, pattern, appliesTo } of rules) {
    if (!appliesTo(path)) continue;
    for (const match of source.matchAll(pattern)) {
      const line = source.slice(0, match.index).split("\n").length;
      violations.push(`${relative(repositoryRoot, path)}:${line} ${name}: ${detail}`);
    }
  }
}

if (violations.length > 0) {
  console.error(`Icon contract violations:\n${violations.join("\n")}`);
  process.exit(1);
}
