import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { build, modes, outputs, readSources, render, resolveTheme } from "../scripts/generate.mjs";
import { colorRoles, radius, size, spacing, taskRowColors } from "./generated/native.js";
import { roleCssVariables, taskRowCssVariables } from "./generated/web.js";

const packageRoot = resolve(import.meta.dirname, "..");
const read = (path: string) => readFileSync(resolve(packageRoot, path), "utf8");

function shuffled(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .reverse()
      .map(([key, child]) => [key, shuffled(child)]),
  );
}

function luminance(hex: string) {
  const [red = 0, green = 0, blue = 0] = (hex.slice(1).match(/../g) ?? []).map((channel) => {
    const value = Number.parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: string, second: string) {
  const [lighter = 0, darker = 0] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("design tokens", () => {
  it("keeps every checked-in output in sync with the DTCG sources", async () => {
    const generated = await build();
    for (const [kind, path] of Object.entries(outputs)) {
      expect([path, read(path)]).toEqual([path, generated[kind as keyof typeof outputs]]);
    }
  });

  it("generates byte-identical output regardless of source key order", async () => {
    const sources = readSources();
    const reordered = Object.fromEntries(
      Object.entries(sources).map(([name, source]) => [name, shuffled(source)]),
    ) as typeof sources;
    expect(await build(reordered)).toEqual(await build(sources));
  });

  it("declares one value per role, with no renderer-specific exceptions", () => {
    const sources = JSON.stringify(readSources());
    expect(sources).not.toContain("com.nohmi.native");
    expect(sources).not.toContain("com.nohmi.web");
    expect(Object.keys(colorRoles.dark)).toEqual(Object.keys(colorRoles.light));
    expect(Object.keys(roleCssVariables)).toEqual(Object.keys(colorRoles.light));
    expect(Object.keys(taskRowCssVariables)).toEqual(Object.keys(taskRowColors.light));
  });

  it("traces one source value through the CSS, TypeScript and Swift outputs", () => {
    const css = read(outputs.css);
    const swift = read(outputs.swift);
    // palette.red.700 → role.destructive → task-row.status.overdue
    expect(css).toMatch(/:root \{[^}]*--role-destructive: #ba2944;/);
    expect(css).toMatch(/\.dark \{[^}]*--role-destructive: #ff8190;/);
    expect(css).toContain("--task-row-status-overdue: var(--role-destructive);");
    expect(colorRoles.light.destructive).toBe("#ba2944");
    expect(taskRowColors.dark.statusOverdue).toBe(colorRoles.dark.destructive);
    expect(swift).toContain(
      "static let destructive = DesignTokens.color(light: 0xba2944, dark: 0xff8190)",
    );
    expect(swift).toContain(
      "static let statusOverdue = DesignTokens.color(light: 0xba2944, dark: 0xff8190)",
    );
    // The Mac widget accent is the tasks workspace identity.
    expect(swift).toContain(
      "static let workspaceTasks = DesignTokens.color(light: 0x7928ff, dark: 0xb69aff)",
    );
  });

  it("keeps the iPhone base values for spacing, radii and touch targets", () => {
    expect(spacing).toEqual({ xs: 4, sm: 8, md: 12, lg: 16, page: 20, xl: 24, xxl: 32 });
    expect(radius).toEqual({ sm: 4, md: 6, control: 8, menu: 12, panel: 16, pill: 999 });
    expect(size).toEqual({ touchTarget: 44 });
  });

  it.each(modes)("meets WCAG AA for text roles on their surfaces in %s", (mode) => {
    const roles = colorRoles[mode];
    const rows = taskRowColors[mode];
    const pairs: [string, string, string, number][] = [];
    for (const background of ["canvas", "surface"] as const) {
      for (const text of [
        "foreground",
        "foregroundSecondary",
        "destructive",
        "warning",
        "success",
        "information",
      ] as const) {
        pairs.push([text, background, roles[text], 4.5]);
      }
      pairs.push(["task-row labelSecondary", background, rows.labelSecondary, 4.5]);
      pairs.push(["task-row statusOverdue", background, rows.statusOverdue, 4.5]);
      // Non-text indicators need 3:1 (WCAG 1.4.11).
      pairs.push(["focusRing", background, roles.focusRing, 3]);
      pairs.push(["task-row statusOpen", background, rows.statusOpen, 3]);
      pairs.push(["task-row statusCompleted", background, rows.statusCompleted, 3]);
      for (const workspace of [
        "Today",
        "Tasks",
        "Mail",
        "Calendar",
        "Finances",
        "Notes",
      ] as const) {
        // Identity tints label navigation on the canvas; on cards they mark icons and edges.
        const minimum = background === "canvas" ? 4.5 : 3;
        pairs.push([`workspace${workspace}`, background, roles[`workspace${workspace}`], minimum]);
      }
    }
    for (const workspace of ["Tasks", "Mail", "Calendar", "Finances", "Notes"] as const) {
      pairs.push([`workspaceFill${workspace}`, "white", roles[`workspaceFill${workspace}`], 4.5]);
    }
    pairs.push(["onPrimary", "primary", roles.onPrimary, 4.5]);
    const surfaces: Record<string, string> = { ...roles, white: "#ffffff" };
    const failures = pairs
      .map(([name, background, color, minimum]) => ({
        name: `${name} on ${background}`,
        ratio: Number(contrast(color, surfaces[background] ?? "").toFixed(2)),
        minimum,
      }))
      .filter(({ ratio, minimum }) => ratio < minimum);
    expect(failures).toEqual([]);
  });

  it("rejects sources that would drift between themes or skip the role layer", async () => {
    const sources = readSources();
    const base = sources.base;
    const component = sources.component;
    const role = (value: string) => ({ role: { $type: "color", canvas: { $value: value } } });
    await expect(resolveTheme([base, role("#faf9f7")])).rejects.toThrow(
      /role.canvas must reference one palette token/,
    );
    await expect(resolveTheme([base, role("{palette.missing}")])).rejects.toThrow(
      /Reference Errors/,
    );
    await expect(resolveTheme([base, sources.light, role("{palette.warm.50}")])).rejects.toThrow(
      /declared by more than one source/,
    );
    await expect(
      resolveTheme([{ palette: { $type: "color", ink: { $value: "#FFF" } } }]),
    ).rejects.toThrow(/lowercase six-digit hex/);
    await expect(
      resolveTheme([{ space: { $type: "dimension", xs: { $value: { value: 1, unit: "rem" } } } }]),
    ).rejects.toThrow(/finite px dimension/);
    await expect(
      resolveTheme([{ shadow: { $type: "color", x: { $value: "#ffffff" } } }]),
    ).rejects.toThrow(/outside the palette and role groups/);
    await expect(
      resolveTheme([{ space: { $type: "duration", xs: { $value: "1ms" } } }]),
    ).rejects.toThrow(/unsupported token type/);
    await expect(
      resolveTheme([
        base,
        sources.light,
        { "task-row": { $type: "color", x: { $value: "{palette.warm.50}" } } },
      ]),
    ).rejects.toThrow(/must reference one role token/);

    const light = await resolveTheme([base, sources.light, component]);
    const dark = await resolveTheme([base, sources.dark, component]);
    expect(() => render({ light, dark: { ...dark, colors: dark.colors.slice(1) } })).toThrow(
      /same roles and dimensions/,
    );
    const rewired = dark.colors.map((token) =>
      token.path[0] === "task-row" ? { ...token, reference: "role.canvas" } : token,
    );
    expect(() => render({ light, dark: { ...dark, colors: rewired } })).toThrow(
      /same roles and dimensions/,
    );
  });
});
