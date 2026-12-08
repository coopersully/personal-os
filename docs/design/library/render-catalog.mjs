// Keep the offline page and the story runner in sync with the usage catalog.
import { readFile, writeFile } from "node:fs/promises";

const entries = JSON.parse(await readFile(new URL("catalog.json", import.meta.url), "utf8"));
const page = new URL("../design-kit.html", import.meta.url);
let html = await readFile(page, "utf8");
const escapeHtml = (s) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const ids = new Set();
for (const entry of entries) {
  if (ids.has(entry.id)) throw Error("Duplicate component " + entry.id);
  ids.add(entry.id);
  const start = '<details class="component" id="' + entry.id + '"';
  const i = html.indexOf(start),
    end = html.indexOf("</dl>", html.indexOf('<dl class="criteria">', i));
  if (i < 0 || end < 0) throw Error("Missing component " + entry.id);
  const summary =
    start +
    "><summary><strong>" +
    escapeHtml(entry.name) +
    "</strong><span>" +
    escapeHtml(entry.definition) +
    "</span></summary>";
  const rules = [
    ["How to use it", entry.how],
    ...(entry.examples ? [["Use when", entry.useWhen]] : []),
    ["When to choose another component", entry.chooseInstead],
  ];
  const dl =
    '<dl class="criteria">' +
    rules
      .map(([name, value]) => "<dt>" + name + "</dt><dd>" + escapeHtml(value) + "</dd>")
      .join("") +
    "</dl>";
  const examples = entry.examples ?? [{ label: "", useWhen: entry.useWhen }];
  const rows = examples.map((example, index) => {
    const label = example.label ? "<strong>" + escapeHtml(example.label) + "</strong>" : "";
    return (
      '<div class="example-row"><div class="example-caption">' +
      label +
      "<p>" +
      escapeHtml(example.useWhen) +
      '</p></div><div data-live-preview data-example="' +
      index +
      '" data-story="' +
      escapeHtml(example.story ?? "") +
      '"></div></div>'
    );
  });
  const next =
    summary +
    '<div class="component-body"><div class="example-list">' +
    rows.join("") +
    "</div>" +
    dl;
  html = html.slice(0, i) + next + html.slice(end + 5);
  if (entry.storyFile) {
    const a = html.indexOf('<details class="anatomy">', i),
      boundary = html.indexOf("</summary>", a) + 10;
    const afterSummary = html.slice(boundary).replace(/^<p class="story-source">.*?<\/p>/, "");
    const anatomy = afterSummary.slice(0, afterSummary.indexOf("</details>"));
    const path = "../../" + escapeHtml(entry.sources[0].path);
    const primary = anatomy.includes('href="' + path + '"')
      ? ""
      : '<a href="' + path + '">' + escapeHtml(entry.sources[0].label) + "</a> · ";
    const links =
      '<p class="story-source">' +
      primary +
      '<a href="../../' +
      escapeHtml(entry.storyFile) +
      '">Preview story</a></p>';
    html = html.slice(0, boundary) + links + afterSummary;
  }
}
if ((html.match(/<details class="component" id=/g) || []).length !== ids.size)
  throw Error("A component is missing from catalog.json");
await writeFile(page, html);
