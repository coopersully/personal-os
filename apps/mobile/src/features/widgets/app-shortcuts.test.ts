import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import appConfig from "../../../app.json";

// The Siri phrases live in Swift (native/app-shortcuts), which this host cannot run; these checks
// read the sources so the phrase budget and the "nohmi" rule hold on every change.
const root = join(__dirname, "../../..");
const shortcutsDir = join(root, "native/app-shortcuts");
const provider = readFileSync(join(shortcutsDir, "NohmiShortcuts.swift"), "utf8");
const require = createRequire(import.meta.url);
const plugin = require(join(root, "plugins/with-app-shortcuts.cjs")) as { sources: string[] };

/** Each `phrases: [...]` list, with Swift's `\(.applicationName)` read as the app's name. */
function phrases(source: string) {
  return [...source.matchAll(/phrases:\s*\[([^\]]*)\]/g)].flatMap((match) =>
    [...(match[1] ?? "").matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((phrase) => phrase[1] ?? ""),
  );
}
const spoken = (phrase: string) =>
  phrase.replaceAll("\\(.applicationName)", appConfig.expo.name).replace(/\\\(\\\.\$\w+\)/g, "…");

describe("App Shortcuts", () => {
  it("registers exactly two Mail and two Calendar phrases and Today's three, each naming nohmi", () => {
    expect(appConfig.expo.name).toBe("nohmi");
    const all = phrases(provider);
    expect(all.map(spoken)).toEqual([
      "What needs me in nohmi?",
      "Draft a reply to … in nohmi",
      "What's next in nohmi?",
      "When am I free today in nohmi?",
      "What needs me today in nohmi?",
      "Play my nohmi briefing",
      "Add to nohmi",
    ]);
    // Siri matches the app's name only through the applicationName token, never a literal.
    for (const phrase of all) expect(phrase).toContain("\\(.applicationName)");
    expect(all.length).toBeLessThanOrEqual(10);
  });

  it("declares the only AppShortcutsProvider and builds every shortcut source into the app", () => {
    const files = readdirSync(shortcutsDir).filter((file) => file.endsWith(".swift"));
    const providers = files.filter((file) =>
      readFileSync(join(shortcutsDir, file), "utf8").includes(": AppShortcutsProvider"),
    );
    expect(providers).toEqual(["NohmiShortcuts.swift"]);
    expect([...plugin.sources].sort()).toEqual(
      files.map((file) => `native/app-shortcuts/${file}`).sort(),
    );
    for (const file of files)
      expect(phrases(readFileSync(join(shortcutsDir, file), "utf8")).length).toBe(
        file === "NohmiShortcuts.swift" ? 7 : 0,
      );
  });

  it("exposes Today's Shortcuts actions without a voice yes or no", () => {
    const today = readFileSync(join(shortcutsDir, "TodayShortcuts.swift"), "utf8");
    for (const title of [
      "Get Today briefing",
      "Get needs-you count",
      "Start check-in",
      "Play my briefing",
      "What needs me today?",
      "Add to nohmi",
    ])
      expect(today).toContain(`LocalizedStringResource = "${title}"`);
    expect(today).not.toMatch(/decisions\/schedule/);
  });

  it("refreshes schedule buttons without overwriting a newer glance published during the answer", () => {
    const widgets = join(root, "targets/widgets");
    const today = readFileSync(join(widgets, "TodayWidget.swift"), "utf8");
    const actions = readFileSync(join(widgets, "_shared/TodayWidgetSession.swift"), "utf8");
    expect(today).toContain("!stale && entry.generation != nil && glance.isCurrent");
    expect(today).toContain("glance.scheduleDecision(for: item)");
    for (const side of ["true", "false"]) {
      expect(today).toContain(`generation: generation, decision: decision, accept: ${side}`);
    }
    expect(actions).toContain("try session.requireCurrent(current, rendered: rendered)");
    expect(actions).toContain("!decision.isPending(in: glance)");
    const intent = actions.slice(actions.indexOf("struct AnswerTodayDecisionIntent"));
    expect(intent).toContain("self.expectedRevision = decision.expectedRevision");
    expect(intent).toContain("expectedRevision: expectedRevision");
    expect(intent).not.toMatch(/TodayWidgetSettings\.cache|removeAnswered|acted\(on:|cache\.write/);
    expect(intent).toContain("try await decision.answer(");
    expect(intent).toContain("rendered: generation, decision: decision");
    expect(intent).toContain("try session.requireCurrent(NohmiWidgetAPI.current)");
    expect(intent).toContain("WidgetCenter.shared.reloadAllTimelines()");
  });

  it("registers Today's widget in the one shared widget bundle", () => {
    const widgets = join(root, "targets/widgets");
    const bundles = readdirSync(widgets)
      .filter((file) => file.endsWith(".swift"))
      .filter((file) => readFileSync(join(widgets, file), "utf8").includes(": WidgetBundle"));
    expect(bundles).toEqual(["MailNeedsYouWidget.swift"]);
    const bundle = readFileSync(join(widgets, "MailNeedsYouWidget.swift"), "utf8");
    expect(bundle).toMatch(/MailNeedsYouWidget\(\)\s*TodayWidget\(\)/);
    const today = readFileSync(join(widgets, "TodayWidget.swift"), "utf8");
    expect(today).toContain(
      ".supportedFamilies([.systemSmall, .systemMedium, .accessoryInline, .accessoryRectangular])",
    );
  });
});
