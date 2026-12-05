import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { flatten, generate, modes, outputs, readSources, render } from "../scripts/generate.mjs";
import { taskRowColors, taskRowCssVariables } from "./generated/task-row.js";

const packageRoot = resolve(import.meta.dirname, "..");
const stylesheet = readFileSync(resolve(packageRoot, "../../apps/web/src/styles.css"), "utf8");

function themeBlock(selector: string) {
  const start = new RegExp(`^${selector.replace(".", "\\.")}\\s*\\{`, "m").exec(stylesheet);
  if (!start) throw new Error(`Missing ${selector} theme block.`);
  const end = stylesheet.indexOf("\n}", start.index);
  return Object.fromEntries(
    [...stylesheet.slice(start.index, end).matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map(
      ([, name, value]) => [name, value?.trim()],
    ),
  );
}

const themes = { light: themeBlock(":root") } as Record<string, Record<string, string>>;
themes.dark = { ...themes.light, ...themeBlock(".dark") };

function resolveWeb(theme: Record<string, string>, variable: string): string {
  const value = theme[variable];
  const reference = value?.match(/^var\((--[\w-]+)\)$/)?.[1];
  if (reference) return resolveWeb(theme, reference);
  if (!value) throw new Error(`styles.css does not define ${variable}.`);
  return value.toLowerCase();
}

function shuffled(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, child]) => [key, shuffled(child)]),
  );
}

describe("task-row design tokens", () => {
  it("keeps the checked-in outputs in sync with the DTCG sources", () => {
    const generated = generate();
    expect(readFileSync(resolve(packageRoot, outputs.css), "utf8")).toBe(generated.css);
    expect(readFileSync(resolve(packageRoot, outputs.ts), "utf8")).toBe(generated.ts);
  });

  it("generates byte-identical output regardless of source key order", () => {
    const sources = readSources();
    const reordered = {
      light: shuffled(sources.light),
      dark: shuffled(sources.dark),
    } as typeof sources;
    expect(render(reordered)).toEqual(render(sources));
    expect(render(sources)).toEqual(generate());
  });

  it("maps every role onto the current web theme value in both modes", () => {
    const sources = readSources();
    for (const mode of modes) {
      for (const token of flatten(sources[mode])) {
        expect([mode, token.path.join("."), resolveWeb(themes[mode] ?? {}, token.alias)]).toEqual([
          mode,
          token.path.join("."),
          token.value,
        ]);
      }
    }
  });

  it("exposes the generated roles to both renderers", () => {
    expect(taskRowCssVariables).toEqual({
      labelSecondary: "--task-row-label-secondary",
      statusCompleted: "--task-row-status-completed",
      statusOpen: "--task-row-status-open",
      statusOverdue: "--task-row-status-overdue",
    });
    expect(Object.keys(taskRowColors.light)).toEqual(Object.keys(taskRowCssVariables));
    expect(Object.keys(taskRowColors.dark)).toEqual(Object.keys(taskRowCssVariables));
    const css = readFileSync(resolve(packageRoot, outputs.css), "utf8");
    for (const variable of Object.values(taskRowCssVariables)) expect(css).toContain(variable);
    expect(css).not.toMatch(/#[\da-f]{3,8}\b/i);
  });

  it("rejects sources that would drift between themes or renderers", () => {
    const sources = readSources();
    const token = (value: string, alias = "--muted-foreground", native = value) => ({
      "task-row": {
        $type: "color",
        label: {
          secondary: {
            $value: value,
            $extensions: {
              "com.nohmi.web": { alias },
              "com.nohmi.native": { value: native },
            },
          },
        },
      },
    });
    expect(() => render({ ...sources, dark: token("#ffffff", "--foreground") })).toThrow(
      /same roles and web aliases/,
    );
    expect(() => flatten(token("red"))).toThrow(/hex color/);
    expect(() => flatten(token("#ffffff", "--x", "#FFF"))).toThrow(/native value/);
    expect(() => flatten(token("#ffffff", "muted"))).toThrow(/existing web CSS variable/);
    expect(() => flatten({ a: { $type: "dimension", $value: "1px" } })).toThrow(/color token/);
  });
});
