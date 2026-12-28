import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { expect, it } from "vitest";

/**
 * One menu and one arrowhead, in docs/design/system.md "Expo menus and arrowheads".
 * A failure here means a screen drew its own.
 */
const root = join(import.meta.dirname, "..");
const files = readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
  .map((file) => join(root, file));

/** Round header buttons that hold only a Back arrow, drawn as an icon by the button itself. */
const backButtons = new Set([
  "components/workspace-bar.tsx",
  "components/guided-setup-page.tsx",
  "features/auth/setup-page.tsx",
  "features/auth/sign-in-entry.native.tsx",
]);
const arrow = /^[\s⌄⌃⋮⋯▾▸▴▼▲►‹›❯❮˅˄]+$/;
/** Files that may use Apple's own menu. There are none: every menu is `components/dropdown.tsx`. */
const systemMenus = new Set<string>();

function problems(name: string, source: string) {
  const found: string[] = [];
  const tree = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (node: ts.Node) => {
    // Only a mark on its own is a drawn arrow; "Settings › Finances" is a sentence.
    if (
      (ts.isStringLiteralLike(node) || ts.isJsxText(node)) &&
      node.text.trim() &&
      arrow.test(node.text)
    )
      found.push(`${name} types an arrow or dots. Use Chevron, or the "more" icon.`);
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      /^@expo\/ui\/(swift-ui|community\/(menu|picker))|context-menu|^zeego/.test(
        node.moduleSpecifier.text,
      ) &&
      !systemMenus.has(name)
    )
      found.push(`${name} imports a system menu. Use Dropdown, RowActions or EnumChoice.`);
    if (
      ts.isJsxAttribute(node) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer) &&
      node.initializer.text === "chevron" &&
      ((node.name.getText() === "name" && name !== "components/chevron.tsx") ||
        (node.name.getText() === "icon" && !backButtons.has(name)))
    )
      found.push(`${name} draws the chevron itself. Use Chevron.`);
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

it("draws every menu and arrowhead with the shared components", () => {
  expect(files.length).toBeGreaterThan(300);
  expect(
    files.flatMap((file) => problems(relative(root, file), readFileSync(file, "utf8"))),
  ).toEqual([]);
});

it.each([
  "<Text>⌄</Text>",
  '<Text>{open ? "▾" : "▸"}</Text>',
  "<Text> › </Text>",
  '<Icon name="chevron" />',
  '<Row icon="chevron" />',
  'import { Menu } from "@expo/ui/swift-ui";',
])("rejects %s", (source) => {
  expect(problems("features/example.tsx", source).length).toBeGreaterThan(0);
});

it.each([
  "<Text>Settings › Finances</Text>",
  "/* ⌄ */",
  '<Chevron direction="down" />',
  'import DateTimePicker from "@expo/ui/community/datetime-picker";',
])("allows %s", (source) => {
  expect(problems("features/example.tsx", source)).toEqual([]);
});
