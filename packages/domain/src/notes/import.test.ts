import { expect, it } from "vitest";
import {
  createNoteInputSchema,
  type ImportFile,
  markdownToBlocks,
  readCsv,
  readImport,
} from "./index.js";

const hex = (n: number) => String(n).padStart(32, "a");
let made = 0;
const newId = () => {
  made += 1;
  return `00000000-0000-4000-8000-${String(made).padStart(12, "0")}`;
};
const top = { id: "99999999-9999-4999-8999-999999999999", title: "From Notion" };
const read = (files: ImportFile[]) => {
  const { pages, leftOut } = readImport(files, newId, top);
  const names = new Map(pages.map((page) => [page.id, page.title]));
  // Each page can be made as it is, and only after the one it goes in.
  const seen = new Set<string>();
  for (const { pictures: _, ...page } of pages) {
    createNoteInputSchema.parse(page);
    if (page.parentId) expect(seen.has(page.parentId)).toBe(true);
    seen.add(page.id);
  }
  const page = (title: string) => {
    const found = pages.find((one) => one.title === title);
    if (!found) throw new Error(`No page ${title}`);
    return { ...found, in: names.get(found.parentId ?? "") };
  };
  // A field's id ends with one that is only its table's.
  for (const one of pages)
    one.properties = Object.fromEntries(
      Object.entries(one.properties).map(([key, value]) => [key.split("-")[0], value]),
    );
  return { pages, leftOut, page, titles: pages.map(({ title }) => title) };
};

it("reads CSV with quotes, commas and lines in its cells", () => {
  expect(readCsv('\uFEFFa,"b ""c""",d\r\n"one, two","three\nfour",\n\n')).toEqual([
    ["a", 'b "c"', "d"],
    ["one, two", "three\nfour", ""],
  ]);
  expect(readCsv("")).toEqual([]);
});

it("lays out a Notion export as it was: pages in pages, with their links and pictures", () => {
  const trip = `Export-1/Private & Shared/Lisbon trip ${hex(1)}`;
  const { page, titles, leftOut } = read([
    {
      path: `${trip}.md`,
      text: `# Lisbon trip: everything about it\n\nSee [the list](Lisbon%20trip%20${hex(1)}/Packing%20${hex(2)}.md) and [a site](https://example.com).\n\n<aside>\n💡 Book early\n\n</aside>\n\n![The river](Lisbon%20trip%20${hex(1)}/river%20(1).png)\n![river.pdf](Lisbon%20trip%20${hex(1)}/tickets.pdf)\n\n\`\`\`js\n[not](Packing.md)\n\`\`\``,
    },
    {
      path: `${trip}/Packing ${hex(2)}.md`,
      text: `# Packing\n\n- [ ] Coat\n- [x] [Back](../Lisbon%20trip%20${hex(1)}.md)`,
    },
    { path: `${trip}/river (1).png` },
    { path: `${trip}/tickets.pdf` },
    { path: "__MACOSX/x.md", text: "no" },
    { path: "Export-1/.DS_Store" },
  ]);
  expect(titles).toEqual(["From Notion", "Lisbon trip: everything about it", "Packing"]);
  expect(leftOut).toEqual(["tickets.pdf"]);
  const lisbon = page("Lisbon trip: everything about it");
  expect(lisbon.in).toBe("From Notion");
  expect(page("Packing").in).toBe(lisbon.title);
  expect(lisbon.markdown).toContain(`[the list](nohmi:page/${page("Packing").id})`);
  expect(lisbon.markdown).toContain("[a site](https://example.com)");
  expect(lisbon.markdown).toContain("> 💡 Book early");
  expect(lisbon.markdown).toContain("[not](Packing.md)");
  expect(lisbon.pictures).toEqual([
    { path: `${trip}/river (1).png`, address: "nohmi-picture-0", caption: "The river" },
  ]);
  expect(lisbon.markdown).toContain("![The river](nohmi-picture-0)");
  expect(page("Packing").markdown).toContain(`- [x] [Back](nohmi:page/${lisbon.id})`);
});

it("turns a database into a collection, with a kind for each column", () => {
  const books = `Books ${hex(3)}`;
  const { page, titles, pages } = read([
    { path: `${books}.csv`, text: "Name\nshown only" },
    {
      path: `${books}_all.csv`,
      text: [
        "Name,Status,Pages,Read on,Owned,Site,Genres,Notes,Trip,Empty",
        'Dune,Reading,"1,412","December 25, 2026",Yes,https://example.com,"Sci-fi, Classic",Long,Lisbon (https://www.notion.so/x),',
        "Emma,To read,474,2026-12-01,No,,Classic,Slow start,,",
        'Emma,Reading,3.5,"December 2, 2026 9:00 AM → December 3, 2026",No,,"Sci-fi, Classic",,,',
        ",to read,12,,No,,Classic,,,",
      ].join("\r\n"),
    },
    {
      path: `Books/Dune ${hex(4)}.md`,
      text: "# Dune\n\nStatus: Reading\nPages: 1,412\n\nSand: everywhere.",
    },
    { path: `Books/Emma ${hex(5)}.md`, text: "# Emma\n\nStatus: To read" },
  ]);
  expect(titles).toEqual(["From Notion", "Books", "Dune", "Emma", "Emma", ""]);
  const { fields, kind, id } = page("Books");
  expect(kind).toBe("collection");
  expect(fields.map(({ name, type }) => `${name} ${type}`)).toEqual([
    "Status select",
    "Pages number",
    "Read on date",
    "Owned checkbox",
    "Site url",
    "Genres multi_select",
    "Notes text",
    "Trip text",
    "Empty text",
  ]);
  expect(fields[0]?.options?.map(({ name }) => name)).toEqual(["Reading", "to read"]);
  expect(page("Dune")).toMatchObject({
    parentId: id,
    markdown: "Sand: everywhere.",
    properties: {
      f0: "o0",
      f1: 1412,
      f2: "2026-12-25",
      f3: true,
      f4: "https://example.com",
      f5: ["o0", "o1"],
      f6: "Long",
      f7: "Lisbon",
    },
  });
  expect(pages[4]?.properties).toMatchObject({ f1: 3.5, f2: "2026-12-02" });
  expect(pages[5]?.properties).toMatchObject({ f0: "o1" });
});

it("keeps what a field can't hold in the words of the page", () => {
  const wide = Array.from({ length: 52 }, (_, at) => `C${at}`);
  const long = "word ".repeat(500).trim();
  const { page } = read([
    {
      path: `Log ${hex(3)}.csv`,
      text: [
        "Name,Phone,Version,Room,Price,Day,When,Size,Said",
        `One,0151 234,1.10,007,$3.50,2026-02-31,"December 2, 2026 9:00 AM → December 3, 2026",9007199254740993,${long}`,
        "Two,555,2,8,4,2026-02-28,2026-12-01,2,Short",
        ',1,"1,2",3,5%,2026-01-01,2026-12-04,3,',
      ].join("\n"),
    },
    { path: `Wide ${hex(6)}.csv`, text: `Name,${wide.join(",")}\nRow,${wide.join(",")}` },
  ]);
  expect(page("Log").fields.map(({ name, type }) => `${name} ${type}`)).toEqual([
    "Phone text",
    "Version text",
    "Room text",
    "Price text",
    "Day text",
    "When date",
    "Size text",
    "Said text",
  ]);
  expect(page("One").properties).toMatchObject({ f0: "0151 234", f1: "1.10", f5: "2026-12-02" });
  expect(page("One").markdown).toBe(
    `When: December 2, 2026 9:00 AM → December 3, 2026\n\nSaid: ${long}`,
  );
  expect(page("Two").markdown).toBe("");
  expect(Object.keys(page("Row").properties)).toHaveLength(50);
  expect(page("Row").markdown).toBe("C50: C50\n\nC51: C51");
});

it("gives each page its own row, and takes away only what the row says", () => {
  const { pages, page } = read([
    {
      path: "Books.csv",
      text: "Name,Status,Notes\nEmma,Read,\nEmma,Later,\n**Dune**,Read,\nLast,Read,",
    },
    {
      path: `Books/Emma ${hex(4)}.md`,
      text: "# Emma\n\nStatus: Later\nNotes: these are my words\n",
    },
    { path: `Books/Dune ${hex(5)}.md`, text: "# **Dune**\n\nStatus of it: good" },
    { path: `Books/Other ${hex(6)}.md`, text: "# Other\n\nStatus: Read" },
  ]);
  const status = page("Books").fields[0]?.options?.map(({ name }) => name) ?? [];
  const emmas = pages.filter(({ title }) => title === "Emma");
  expect(emmas.map(({ properties }) => status[Number(String(properties.f0).slice(1))])).toEqual([
    "Read",
    "Later",
  ]);
  expect(emmas.map(({ markdown }) => markdown)).toEqual(["", "Notes: these are my words"]);
  // A table's names are plain words, so the stars are part of this one.
  expect(page("**Dune**").markdown).toBe("Status of it: good");
  // No row is named after it, so nothing holds its value but its words.
  expect(page("Other").markdown).toBe("Status: Read");
});

it("goes only so deep into folders", () => {
  const { pages, page } = read([{ path: `${"a/".repeat(5000)}Deep.md`, text: "Down here" }]);
  expect(pages).toHaveLength(22);
  expect(page("Deep").markdown).toBe("Down here");
});

it("reads a folder of Markdown, with links by name and folders as pages", () => {
  const { page, titles } = read([
    {
      path: "Vault/Ideas/Shelf.md",
      text: "Next to [[Lamp|the lamp]], [[lamp#Bulbs]] and [[Nobody]].\n![[photo.jpg]]\n`[[Lamp]]` [bad](100%.md) ![x](https://example.com/a.png)",
    },
    { path: "Vault/Lamp.md", text: "# Not the title\nBright" },
    { path: "Vault/files/photo.jpg" },
  ]);
  expect(titles).toEqual(
    ["From Notion", "Vault", "Lamp", "Ideas", "Shelf"].sort(
      (a, b) => titles.indexOf(a) - titles.indexOf(b),
    ),
  );
  expect(page("Shelf").in).toBe("Ideas");
  expect(page("Ideas").in).toBe("Vault");
  const { id, markdown } = page("Lamp");
  expect(markdown).toBe("# Not the title\nBright");
  const shelf = page("Shelf");
  expect(shelf.markdown).toContain(
    `Next to [the lamp](nohmi:page/${id}), [lamp](nohmi:page/${id}) and Nobody.`,
  );
  expect(shelf.markdown).toContain("`[[Lamp]]` bad [x](https://example.com/a.png)");
  expect(shelf.pictures.map(({ path }) => path)).toEqual(["Vault/files/photo.jpg"]);
  expect(markdownToBlocks(shelf.markdown).length).toBeGreaterThan(1);
});

it("reads one made to be slow as fast as any other", () => {
  const started = Date.now();
  read([
    {
      path: "a.md",
      text: `${"[".repeat(50_000)}${"[[a|".repeat(50_000)}${"![a](".repeat(5_000)}${"<aside>\n".repeat(3_000)}`,
    },
  ]);
  expect(Date.now() - started).toBeLessThan(3000);
});

it("keeps what a table says that a field has no place for", () => {
  const long = `Long ${"title ".repeat(80)}`.trim();
  const table = (name: string) => ({
    path: name,
    text: `Name,Notes,Trip\nDune,Read this (https://example.com/a),Lisbon (Trips/Lisbon.md)\n${long},,`,
  });
  const { pages, leftOut } = read([
    table("One/Books.csv"),
    table("Two/Books.csv"),
    { path: "Two/Books/cover.png" },
  ]);
  const dunes = pages.filter(({ title }) => title === "Dune");
  expect(dunes).toHaveLength(2);
  expect(dunes[0]?.properties).toMatchObject({
    f0: "Read this (https://example.com/a)",
    f1: "Lisbon",
  });
  const cut = pages.find(({ title }) => title.startsWith("Long"));
  expect(cut?.title).toHaveLength(300);
  expect(cut?.markdown).toBe(long);
  expect(leftOut).toEqual(["cover.png"]);
  // Two tables with one name are two collections, each with fields of its own.
  const { pages: raw } = readImport([table("One/Books.csv"), table("Two/Books.csv")], newId, top);
  const ids = raw.flatMap(({ fields }) => fields.map(({ id }) => id));
  expect(new Set(ids).size).toBe(4);
});

it("finds pictures from the top of a vault, written as HTML, and in folders with a dot", () => {
  const { page, leftOut } = read([
    {
      path: "Vault/Days/Monday.md",
      text: 'Here ![Sea](files/sea.png) <img src="files/sun.png" width="200"> [Lamp](.ideas/Lamp.md)',
    },
    { path: "Vault/.ideas/Lamp.md", text: "Bright" },
    { path: "Vault/.obsidian/x.md", text: "no" },
    { path: "Vault/files/sea.png" },
    { path: "Vault/files/sun.png" },
  ]);
  expect(page("Monday").pictures.map(({ path }) => path)).toEqual([
    "Vault/files/sea.png",
    "Vault/files/sun.png",
  ]);
  expect(page("Monday").markdown).toContain(`[Lamp](nohmi:page/${page("Lamp").id})`);
  expect(leftOut).toEqual([]);
});

it("keeps a line that only looks like what the row says", () => {
  const { page } = read([
    { path: "Books.csv", text: "Name,Status\nDune,Read" },
    { path: `Books/Dune ${hex(4)}.md`, text: "# Dune\n\nStatus: Reread it in May\nMore" },
  ]);
  expect(page("Dune").markdown).toBe("Status: Reread it in May\nMore");
});
