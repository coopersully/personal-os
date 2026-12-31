import { noteLimits } from "./blocks.js";
import { escapeInline, isSafeNoteHref, plainInline } from "./inline.js";
import {
  type NoteField,
  type NoteFieldType,
  type NoteProperties,
  type NoteValue,
  noteChoiceKey,
  noteValueProblem,
  noteValueSchema,
} from "./pages.js";

/** A file from an export: its path as the export wrote it, and its words when it has any. */
export type ImportFile = { path: string; text?: string };
export type ImportedPage = {
  id: string;
  parentId: string | null;
  title: string;
  kind: "page" | "collection";
  fields: NoteField[];
  properties: NoteProperties;
  /** Markdown whose links between pages already lead to the new ones. */
  markdown: string;
  /** The pictures in it, by the address that stands for each in the Markdown. */
  pictures: { path: string; address: string; caption: string }[];
};
export type NoteImport = {
  /** Every page after the one it goes in. */
  pages: ImportedPage[];
  /** Files that are neither pages nor pictures. Notes has no place for them. */
  leftOut: string[];
};

const pictureFile = /\.(?:png|jpe?g|gif|webp|bmp|svg|heic|avif)$/i;
export const isImportPicture = (path: string) => pictureFile.test(path);
/** Notion ends every name with the 32 letters and digits of its id. */
const withoutId = (name: string) => name.replace(/[ -]?[0-9a-f]{32}$/i, "").trim();
const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const stemOf = (path: string) => path.replace(/\.[^./]+$/, "");
const plainTitle = (title: string) => plainInline(title).trim();
const deepest = 20;
/** Folders a whole export comes in. They are nobody's page. */
const wrapper = /^(?:Export-|ExportBlock-|Private & Shared$|Teamspace Home$)/i;
const hidden = (path: string) =>
  path
    .split("/")
    .some((part) =>
      /^(?:__MACOSX|\._.*|\.(?:DS_Store|obsidian|trash|git|vscode|logseq|stfolder))$/.test(part),
    );

/** Reads CSV with quotes, commas and line breaks inside them. */
export function readCsv(source: string): string[][] {
  const text = source.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.length > 1 || cell) rows.push(row);
    row = [];
    cell = "";
  };
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at] as string;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[at + 1] === '"') {
        cell += '"';
        at += 1;
      } else quoted = false;
    } else if (char === '"' && !cell) quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") endRow();
    else if (char !== "\r") cell += char;
  }
  endRow();
  return rows;
}

/** The day itself when the calendar has it. There is no February 31. */
const realDay = (day: string) => {
  const at = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(day) ? day : null;
};
const months =
  "january february march april may june july august september october november december".split(
    " ",
  );
/** `December 25, 2026`, with or without a time or an end, and `2026-12-25`. */
function readDay(value: string): string | null {
  if (/^\d{4}-\d\d-\d\d(?:$|[T ])/.test(value)) return realDay(value.slice(0, 10));
  const [, name = "", day = "", year = ""] =
    /^@?([A-Z][a-z]+) (\d{1,2}), (\d{4})\b/.exec(value) ?? [];
  const month = months.indexOf(name.toLowerCase());
  return realDay(`${year}-${String(month + 1).padStart(2, "0")}-${day.padStart(2, "0")}`);
}
/** Only what is written back the same. A phone number, a version or a price stays words. */
const readNumber = (value: string) => {
  const grouped = /^-?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/.test(value);
  const plain = grouped ? value.replaceAll(",", "") : value;
  return /^-?\d+(?:\.\d+)?$/.test(plain) && String(Number(plain)) === plain ? Number(plain) : null;
};
/** A relation is written as a name and an address in brackets. The name is what is meant. */
const withoutAddresses = (value: string) =>
  value
    .replace(
      / \((?:https?:\/\/(?:[\w-]+\.)*notion\.(?:so|site)\/|\.{0,2}\/?[^()]*\.md)[^()]*\)/g,
      "",
    )
    .trim();
const pieces = (value: string) =>
  value
    .split(", ")
    .map((part) => part.trim())
    .filter(Boolean);

type Column = {
  field: NoteField;
  read: (cell: string) => NoteValue | null;
  /** Whether the field holds everything a cell said. */
  whole?: (cell: string) => boolean;
};
/** What kind of field a column is, from everything in it. */
function readColumn(id: string, name: string, cells: readonly string[]): Column {
  const filled = cells.map(withoutAddresses).filter(Boolean);
  const field = (type: NoteFieldType, options?: string[]): NoteField => ({
    id,
    name: name.trim().slice(0, 60) || "Field",
    type,
    ...(options && { options: options.map((label, at) => ({ id: `o${at}`, name: label })) }),
  });
  const every = (test: (cell: string) => boolean) => filled.length > 0 && filled.every(test);
  if (every((cell) => cell === "Yes" || cell === "No"))
    return { field: field("checkbox"), read: (cell: string) => cell === "Yes" };
  if (every((cell) => readNumber(cell) !== null))
    return { field: field("number"), read: readNumber };
  if (every((cell) => readDay(cell) !== null))
    // A field holds one day. A time or an end stays in the words of the page.
    return {
      field: field("date"),
      read: readDay,
      whole: (cell) => /^@?(?:[-\d]{10}|[A-Z][a-z]+ \d{1,2}, \d{4})$/.test(cell),
    };
  if (every((cell) => /^(?:https?:\/\/|mailto:)\S+$/i.test(cell)))
    return { field: field("url"), read: (cell: string) => cell };
  // Words that come back are choices. Words that never do are only words.
  const choices = (split: (cell: string) => string[]) => {
    const all = filled.flatMap(split);
    const labels = [...new Map(all.map((label) => [noteChoiceKey(label), label])).values()];
    const few = labels.length > 0 && labels.length <= 40 && labels.length * 2 <= all.length;
    return few && labels.every((label) => noteChoiceKey(label) && label.length <= 60)
      ? labels
      : null;
  };
  const one = choices((cell) => [cell]);
  const several = filled.some((cell) => cell.includes(", ")) ? choices(pieces) : null;
  const optionOf = (labels: string[], label: string) =>
    `o${labels.findIndex((known) => noteChoiceKey(known) === noteChoiceKey(label))}`;
  if (several)
    return {
      field: field("multi_select", several),
      read: (cell: string) => [...new Set(pieces(cell).map((label) => optionOf(several, label)))],
    };
  if (one) return { field: field("select", one), read: (cell: string) => optionOf(one, cell) };
  return {
    field: field("text"),
    read: (cell: string) => cell.slice(0, 2000),
    whole: (cell: string) => cell.length <= 2000,
  };
}

/** Links and pictures in Markdown whose address is a file. Code is left as it is. */
const linked =
  /(!?)\[((?:\\.|[^\]\\]){0,500})\]\(<?((?:[^()\s<>]|\([^()\s]*\))+(?: (?!")[^()<>]*)?)>?(?: "[^"]*")?\)/g;
const wiki = /(!?)\[\[([^\]|#\n]{1,500})(?:#[^\]|\n]{0,500})?(?:\|([^\]\n]{0,500}))?\]\]/g;
const outsideCode = (source: string, change: (part: string) => string) =>
  source
    .split(/(^(?:```|~~~)[\s\S]*?^(?:```|~~~)[ \t]*$|`[^`\n]+`)/m)
    .map((part, at) => (at % 2 ? part : change(part)))
    .join("");
const resolve = (from: string, address: string) => {
  let path = address.split("#")[0] as string;
  try {
    path = decodeURIComponent(path);
  } catch {
    // A name with a lone percent sign is written as it is.
  }
  const parts = from ? from.split("/") : [];
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
};
/** Notion's callout, which is a quote here. */
const callouts = (source: string) =>
  source.replace(/^<aside>\n+([\s\S]*?)\n*<\/aside>$/gm, (_all, words: string) =>
    words
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => `> ${line}`)
      .join("\n"),
  );

/**
 * Lays out an export from Notion, or a folder of Markdown such as an Obsidian vault, as pages for
 * nohmi. A page goes in the page its folder is named after, a database becomes a collection, and a
 * folder that belongs to no page becomes one.
 */
export function readImport(
  given: readonly ImportFile[],
  newId: () => string,
  top: { id: string; title: string },
): NoteImport {
  const files = given.filter(({ path }) => !hidden(path));
  const documents = files.filter(({ path }) => /\.(?:md|markdown)$/i.test(path));
  // Notion writes a database twice: as its view shows it, and with every row as `_all`.
  const tables = files.filter(
    ({ path }) =>
      /\.csv$/i.test(path) &&
      !files.some((other) => other.path === path.replace(/\.csv$/i, "_all.csv")),
  );
  const pages: ImportedPage[] = [];
  const leftOut = files
    .filter(({ path }) => !/\.(?:md|markdown|csv)$/i.test(path) && !isImportPicture(path))
    .map(({ path }) => nameOf(path));
  const known = new Set(files.map(({ path }) => path));
  /** The page each file became, by its path and by its name alone. */
  const byPath = new Map<string, ImportedPage>();
  const byName = new Map<string, ImportedPage>();
  /** The page whose pages are in a folder. */
  const owners = new Map<string, ImportedPage>();
  /** Titles that are too long. The whole of one goes at the top of its page. */
  const cut = new Map<ImportedPage, string>();
  const make = (title: string, more: Partial<ImportedPage> = {}): ImportedPage => {
    const page: ImportedPage = {
      id: newId(),
      parentId: top.id,
      title: title.slice(0, noteLimits.title),
      kind: "page",
      fields: [],
      properties: {},
      markdown: "",
      pictures: [],
      ...more,
    };
    if (title.length > noteLimits.title) cut.set(page, title);
    return page;
  };
  const own = (path: string, page: ImportedPage) => {
    const stem = stemOf(path).replace(/_all$/, "");
    const folder = parentOf(stem);
    for (const name of [nameOf(stem), withoutId(nameOf(stem))]) {
      const at = folder ? `${folder}/${name}` : name;
      if (!owners.has(at)) owners.set(at, page);
    }
  };

  type Row = {
    title: string;
    properties: NoteProperties;
    /** What each column says, by its name. */
    cells: Map<string, string>;
    /** What no field could hold. It goes at the top of the page's words. */
    rest: string;
    page?: ImportedPage;
  };
  const rows = new Map<ImportedPage, Row[]>();
  for (const { path, text = "" } of tables) {
    const [head = [], ...body] = readCsv(text);
    // A field's id is its own, so a page moved to another table doesn't fill a field there.
    const mark = newId().replaceAll("-", "").slice(-12);
    const read = head.slice(1, noteLimits.fields + 1).map((name, at) =>
      readColumn(
        `f${at}-${mark}`,
        name,
        body.map((row) => row[at + 1] ?? ""),
      ),
    );
    const page = make(withoutId(nameOf(stemOf(path)).replace(/_all$/, "")), {
      kind: "collection",
      fields: read.map(({ field }) => field),
    });
    byPath.set(path, page);
    byPath.set(path.replace(/_all\.csv$/i, ".csv"), page);
    own(path, page);
    rows.set(
      page,
      body.map((row) => {
        const properties: NoteProperties = {};
        const cells = new Map<string, string>();
        const rest: string[] = [];
        head.slice(1).forEach((name, at) => {
          const cell = withoutAddresses(row[at + 1] ?? "");
          if (!cell) return;
          cells.set(name.trim(), cell);
          const column = read[at];
          const value = column?.read(cell) ?? null;
          const fits =
            column &&
            value !== null &&
            noteValueSchema.safeParse(value).success &&
            !noteValueProblem(column.field, value);
          if (fits) properties[column.field.id] = value;
          if (!fits || column.whole?.(cell) === false)
            rest.push(escapeInline(`${name.trim()}: ${cell}`));
        });
        return { title: (row[0] ?? "").trim(), properties, cells, rest: rest.join("\n\n") };
      }),
    );
  }
  const sources = new Map<ImportedPage, { path: string; words: string }>();
  for (const { path, text = "" } of documents) {
    const words = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const [, heading, rest] = /^\s*# +([^\n]+)(?:\n([\s\S]*))?$/.exec(words) ?? [];
    const name = withoutId(nameOf(stemOf(path)));
    // A name is cut short in a file. The page's own first heading is whole.
    const titled = heading !== undefined && /[ -][0-9a-f]{32}$/i.test(stemOf(path));
    const page = make(titled ? plainTitle(heading as string) : name);
    sources.set(page, { path, words: titled ? (rest ?? "") : words });
    byPath.set(path, page);
    for (const key of [name.toLowerCase(), stemOf(path).toLowerCase()])
      if (!byName.has(key)) byName.set(key, page);
    own(path, page);
  }

  /** The page a file goes in. A folder no page is named after becomes a page itself. */
  const holder = (whole: string): ImportedPage | null => {
    // Folders go only so deep. What is deeper goes in the last one.
    const folder = whole.split("/").slice(0, deepest).join("/");
    if (!folder) return null;
    const found = owners.get(folder);
    if (found) return found;
    const above = holder(parentOf(folder));
    if (wrapper.test(nameOf(folder))) return above;
    const page = make(withoutId(nameOf(folder)), { parentId: above?.id ?? top.id });
    owners.set(folder, page);
    return page;
  };
  for (const [path, page] of byPath) page.parentId = holder(parentOf(path))?.id ?? top.id;

  for (const [page, { path, words }] of sources) {
    const table = [...rows].find(([collection]) => collection.id === page.parentId);
    let body = words;
    if (table) {
      const lines = body.replace(/^\n+/, "").split("\n");
      const says = (line: string, name: string, cell: string) =>
        line.startsWith(`${name}: `) &&
        [line, plainInline(line)].some(
          (one) => withoutAddresses(one.slice(name.length + 2)) === cell,
        );
      /** Under its title a page repeats what its row says. Its words without those lines. */
      const unrepeated = ({ cells }: Row) => {
        const end = lines.findIndex(
          (line) => ![...cells.keys()].some((name) => line.startsWith(`${name}: `)),
        );
        const head = end < 0 ? lines : lines.slice(0, end);
        const own = head.filter(
          (line) => ![...cells].some(([name, cell]) => says(line, name, cell)),
        );
        return [...own, ...lines.slice(head.length)].join("\n");
      };
      const same = ({ cells }: Row) =>
        [...cells].filter(([name, cell]) => lines.some((line) => says(line, name, cell))).length;
      const called = (one: Row) =>
        [one.title, plainTitle(one.title)].some(
          (title) => title.slice(0, noteLimits.title) === page.title,
        );
      // Two rows can have one name. The page says which of them it is.
      const [row] = table[1]
        .filter((one) => !one.page && called(one))
        .sort((a, b) => same(b) - same(a));
      if (row) {
        row.page = page;
        page.properties = row.properties;
        page.title = row.title.slice(0, noteLimits.title);
        body = [row.rest, unrepeated(row)].filter(Boolean).join("\n\n");
      }
    }
    const here = parentOf(path);
    const picture = (at: string, caption: string) => {
      const address = `nohmi-picture-${page.pictures.length}`;
      page.pictures.push({ path: at, address, caption });
      return `\n\n![${caption}](${address})\n\n`;
    };
    /** Where an address leads: from this page's folder, or from one above it, as Obsidian writes. */
    const find = (address: string) => {
      for (let from = here; ; from = parentOf(from)) {
        const at = resolve(from, address);
        if (byPath.has(at) || byPath.has(`${at}.md`) || known.has(at)) return at;
        if (!from) return resolve(here, address);
      }
    };
    page.markdown = outsideCode(callouts(body), (part) =>
      part
        .replace(/<img\b[^<>]{0,500}?\bsrc="([^"<>]{1,500})"[^<>]{0,500}>/gi, "![](<$1>)")
        .replace(linked, (all, shows: string, label: string, address: string) => {
          if (/^(?:[a-z][\w+.-]*:|#|\/\/)/i.test(address))
            return shows && isSafeNoteHref(address) ? all.slice(1) : all;
          const at = find(address);
          if (isImportPicture(at) && known.has(at))
            return picture(at, label === nameOf(at) ? "" : label);
          const to = byPath.get(at) ?? byPath.get(`${at}.md`);
          return to ? `[${label}](nohmi:page/${to.id})` : label;
        })
        .replace(wiki, (_all, shows: string, name: string, alias?: string) => {
          const wanted = name.trim();
          if (shows && isImportPicture(wanted)) {
            const at = [...known].find((one) => one === wanted || nameOf(one) === nameOf(wanted));
            return at ? picture(at, "") : wanted;
          }
          const to = byName.get(wanted.toLowerCase()) ?? byName.get(nameOf(wanted).toLowerCase());
          const label = (alias || nameOf(wanted)).trim();
          return to ? `[${label}](nohmi:page/${to.id})` : label;
        }),
    )
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  for (const [collection, all] of rows)
    for (const row of all) {
      if (row.page) continue;
      const { title, properties, rest: markdown } = row;
      row.page = make(title, { parentId: collection.id, properties, markdown });
    }

  // Every page after the one it goes in, and a table's rows in the table's own order.
  const inside = new Map<string, ImportedPage[]>();
  const placed = new Set<ImportedPage>();
  const place = (page: ImportedPage) => {
    if (placed.has(page)) return;
    placed.add(page);
    const parent = page.parentId as string;
    inside.set(parent, [...(inside.get(parent) ?? []), page]);
  };
  for (const all of rows.values()) for (const { page } of all) if (page) place(page);
  for (const page of [...owners.values(), ...rows.keys(), ...sources.keys()]) place(page);
  const add = (id: string) => {
    for (const page of inside.get(id) ?? []) {
      pages.push(page);
      add(page.id);
    }
  };
  pages.push({ ...make(top.title), id: top.id, parentId: null });
  add(top.id);
  for (const [page, title] of cut)
    page.markdown = [escapeInline(title), page.markdown].filter(Boolean).join("\n\n");
  // One no page shows, such as a file in a table's column, has no place either.
  const shown = new Set(pages.flatMap(({ pictures }) => pictures.map(({ path }) => path)));
  for (const { path } of files)
    if (isImportPicture(path) && !shown.has(path)) leftOut.push(nameOf(path));
  return { pages, leftOut };
}
