import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  type ICloudNames,
  type ICloudOrder,
  type ICloudResult,
  icloudNamesSchema,
  icloudResultSchema,
} from "@personal-os/domain";

/**
 * The reporter's iCloud half, run for real on a folder made here. Only the call to nohmi is
 * a stand-in, but what macOS itself allows still has to be seen on a Mac.
 */
const source = readFileSync(resolve(process.cwd(), "apps/api/reporter/reporter-macos.js"), "utf8");
type Host = ReturnType<typeof host>;
const reporter = new Function(
  "$",
  "ObjC",
  "Application",
  `${source}; return { sendNames, changeICloud };`,
)(undefined, undefined, undefined) as {
  sendNames: (host: Host, list: string, now: number) => string;
  changeICloud: (host: Host, order: ICloudOrder, now: number) => ICloudResult;
};

const now = 1_772_460_000;
const list = "0b0e7a52-6d0c-4c60-9d3e-3f7b7e6a1f10";
const id = "7b0e7a52-6d0c-4c60-9d3e-3f7b7e6a1f10";
let home = "";
let root = "";

function host(status = "204", settings: unknown = {}) {
  const sent: ICloudNames[] = [];
  const sh = (command: string): string => {
    if (command.startsWith("curl")) {
      const file = /--data-binary @'([^']+)'/.exec(command)?.[1] ?? "";
      sent.push(icloudNamesSchema.parse(JSON.parse(readFileSync(file, "utf8"))));
      return status;
    }
    return execFileSync("sh", ["-c", command], { encoding: "utf8" });
  };
  const tried = (command: string) => {
    try {
      return sh(command);
    } catch {
      return "";
    }
  };
  const folder = join(home, "nohmi reporter");
  writeFileSync(join(folder, "settings.json"), JSON.stringify(settings));
  return { sh, tried, home, folder, sent };
}
function put(path: string, text = "text") {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}
const names = (one: Host) => one.sent.flatMap(({ files }) => files);
function order(kind: ICloudOrder["kind"], from: string, to: string | null): ICloudOrder {
  const is = statSync(join(root, from));
  const changed = Math.floor(is.mtimeMs / 1000);
  return { id, kind, from, to, file: String(is.ino), size: is.size, changed, undo: false };
}
const change = (one: Host, asked: ICloudOrder) =>
  icloudResultSchema.parse(reporter.changeICloud(one, asked, now));

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "nohmi-icloud-"));
  root = join(home, "Library/Mobile Documents/com~apple~CloudDocs");
  for (const folder of [
    root,
    join(home, "nohmi reporter"),
    join(home, "Library/Mobile Documents/.Trash"),
  ])
    mkdirSync(folder, { recursive: true });
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("listing iCloud Drive", () => {
  it("sends every name once, a document folder as one file, and nothing hidden or linked", () => {
    put("Taxes/2026/it's w2 é.pdf", "12345");
    put("Song.logicx/Media/drums.wav", "123");
    put("Song.logicx/project", "1234");
    put(".DS_Store");
    put("Taxes/.hidden/secret");
    symlinkSync("/etc", join(root, "link"));
    const one = host();
    expect(reporter.sendNames(one, list, now)).toBe("sent");
    expect(one.sent).toMatchObject([{ list, blocked: false, done: true }]);
    expect(
      names(one)
        .map(({ path, size }) => [path, size])
        .sort(),
    ).toEqual([
      ["/Song.logicx", 7],
      ["/Taxes/2026/it's w2 é.pdf", 5],
    ]);
    expect(names(one)[0]?.changed).toBeGreaterThan(0);
    expect(readdirSync(join(home, "nohmi reporter"))).toEqual(["settings.json"]);
  });

  it("splits a long list, and only the last part says it is whole", () => {
    for (let index = 0; index < 1_001; index += 1) put(`${index}.txt`);
    const one = host();
    reporter.sendNames(one, list, now);
    expect(one.sent.map(({ files, done }) => [files.length, done])).toEqual([
      [1_000, false],
      [1, true],
    ]);
    const refused = host("409");
    expect(reporter.sendNames(refused, list, now)).toBe("failed");
    expect(refused.sent).toHaveLength(1);
  });

  it("says so when iCloud Drive can't be opened", () => {
    rmSync(root, { recursive: true });
    const one = host();
    reporter.sendNames(one, list, now);
    expect(one.sent).toEqual([{ list, blocked: true, files: [], done: false }]);
    expect(reporter.sendNames(one, "$(id)", now)).toBe("no list");
  });
});

describe("changing iCloud files", () => {
  it("says a file moved even when it couldn't keep a note of it", () => {
    put("a.txt");
    const one = host();
    const asked = order("move", "/a.txt", "/b.txt");
    // A folder in the note's place, so writing it fails.
    mkdirSync(join(one.folder, `icloud/${id}.done.json/taken`), { recursive: true });
    expect(change(one, asked)).toEqual({ id, undo: false, ok: true, path: "/b.txt" });
    expect(existsSync(join(root, "b.txt"))).toBe(true);
  });

  it("puts back a file that took the asked one's place at the last moment", () => {
    put("a.txt", "mine");
    put("other.txt", "else");
    const one = host();
    const asked = order("move", "/a.txt", "/Taxes/a.txt");
    // Swaps the two right after the check, where the new folder is about to be made.
    const swap = `rename "$root/a.txt", "$root/kept.txt"; rename "$root/other.txt", "$root/a.txt";`;
    const sh = (command: string) =>
      one.sh(command.replace("my $at = $base;", `${swap} my $at = $base;`));
    expect(change({ ...one, sh }, asked).reason).toBe("The file changed since nohmi last looked.");
    expect(readFileSync(join(root, "a.txt"), "utf8")).toBe("else");
    expect(existsSync(join(root, "Taxes/a.txt"))).toBe(false);
  });

  it("lists and moves a file dated before 1970", () => {
    put("old.txt");
    const long = new Date(-1_000_000);
    utimesSync(join(root, "old.txt"), long, long);
    const one = host();
    reporter.sendNames(one, list, now);
    expect(names(one)).toMatchObject([{ changed: -1000 }]);
    expect(change(one, order("move", "/old.txt", "/Old/old.txt")).ok).toBe(true);
  });

  it("moves a file into a new folder, never over another one", () => {
    put("scan.pdf", "mine");
    put("Taxes/w2.pdf", "theirs");
    const one = host();
    const asked = order("move", "/scan.pdf", "/Taxes/w2.pdf");
    expect(change(one, asked)).toEqual({ id, undo: false, ok: true, path: "/Taxes/w2 2.pdf" });
    expect(readFileSync(join(root, "Taxes/w2.pdf"), "utf8")).toBe("theirs");
    expect(readFileSync(join(root, "Taxes/w2 2.pdf"), "utf8")).toBe("mine");
    // nohmi asks again when it never heard the answer. The file is not looked for twice.
    expect(change(one, asked)).toEqual({ id, undo: false, ok: true, path: "/Taxes/w2 2.pdf" });
    const back = { ...order("move", "/Taxes/w2 2.pdf", "/Old/it's here.pdf"), undo: true };
    expect(change(one, back)).toEqual({ id, undo: true, ok: true, path: "/Old/it's here.pdf" });
  });

  it("leaves a file alone that changed, went away or would leave iCloud Drive", () => {
    put("a.txt");
    put("App.app/inside");
    symlinkSync(home, join(root, "out"));
    const one = host();
    const asked = order("move", "/a.txt", "/b.txt");
    const reason = (over: Partial<ICloudOrder>) => {
      const result = change(one, { ...asked, ...over });
      expect(result.ok).toBe(false);
      return result.reason;
    };
    expect(reason({ size: 9 })).toBe("The file changed since nohmi last looked.");
    expect(reason({ file: "1" })).toBe("The file changed since nohmi last looked.");
    expect(reason({ from: "/gone.txt" })).toBe("The file is no longer there.");
    expect(reason({ to: "/../b.txt" })).toBe("That path can’t be used.");
    expect(reason({ from: "/out/../a.txt" })).toBe("That path can’t be used.");
    for (const to of ["/.Trash/a.txt", "/a.nosync/a.txt", "/a.icloud"])
      expect(reason({ to })).toBe("That path can’t be used.");
    expect(reason({ to: "/out/b.txt" })).toBe("The folder couldn’t be made.");
    expect(reason({ to: "/App.app/b.txt" })).toBe("That folder can’t be used.");
    expect(readFileSync(join(root, "a.txt"), "utf8")).toBe("text");
    // The file itself is outside, behind a link.
    writeFileSync(join(home, "private.txt"), "text");
    const outside = order("trash", "/out/private.txt", null);
    expect(change(one, outside).reason).toBe("The file isn’t in iCloud Drive.");
    expect(change(one, { ...outside, kind: "move", to: "/taken.txt" }).reason).toBe(
      "The file isn’t in iCloud Drive.",
    );
    expect(existsSync(join(home, "private.txt"))).toBe(true);
  });

  it("puts a file in the trash and brings it back", () => {
    put("Old/notes.txt");
    const one = host();
    const asked = order("trash", "/Old/notes.txt", null);
    expect(change(one, asked)).toEqual({ id, undo: false, ok: true, path: null });
    expect(existsSync(join(root, "Old/notes.txt"))).toBe(false);
    const undo: ICloudOrder = { ...asked, kind: "restore", to: "/Old/notes.txt", undo: true };
    expect(change(one, undo)).toEqual({ id, undo: true, ok: true, path: "/Old/notes.txt" });
    expect(change(one, { ...undo, id: list }).reason).toBe(
      "This Mac doesn’t know where it went in the trash.",
    );
    // A name the trash already holds gets a number, so nothing in there is replaced either.
    writeFileSync(join(home, "Library/Mobile Documents/.Trash/notes.txt"), "older");
    const twice = { ...asked, id: "8b0e7a52-6d0c-4c60-9d3e-3f7b7e6a1f10" };
    expect(change(one, twice).ok).toBe(true);
    expect(change(one, { ...undo, id: twice.id })).toMatchObject({ ok: true });
    expect(readFileSync(join(root, "Old/notes.txt"), "utf8")).toBe("text");
    rmSync(join(home, "Library/Mobile Documents/.Trash/notes.txt"));

    const again = { ...asked, id: list };
    change(one, again);
    rmSync(join(home, "Library/Mobile Documents/.Trash/notes.txt"));
    expect(change(one, { ...undo, id: list }).reason).toBe("It is no longer in the trash.");
  });

  it("recognizes what it had already done when it stopped before writing that down", () => {
    put("a.txt");
    put("b.txt");
    const one = host();
    const records = join(home, "nohmi reporter/icloud");
    const moved = order("move", "/a.txt", "/Taxes/a.txt");
    change(one, moved);
    rmSync(records, { recursive: true });
    expect(change(one, moved)).toEqual({ id, undo: false, ok: true, path: "/Taxes/a.txt" });

    const trashed = { ...order("trash", "/b.txt", null), id: list };
    change(one, trashed);
    rmSync(records, { recursive: true });
    expect(change(one, trashed)).toMatchObject({ ok: true, path: null });
    const undo: ICloudOrder = { ...trashed, kind: "restore", to: "/b.txt", undo: true };
    expect(change(one, undo)).toMatchObject({ ok: true, path: "/b.txt" });
  });

  it("does nothing once its settings say no, or can't be read", () => {
    put("a.txt");
    const off = host("204", { icloud: false });
    expect(change(off, order("move", "/a.txt", "/b.txt")).ok).toBe(false);
    expect(reporter.sendNames(off, list, now)).toBe("off");
    const broken = host();
    writeFileSync(join(home, "nohmi reporter/settings.json"), "{");
    expect(change(broken, order("move", "/a.txt", "/b.txt")).ok).toBe(false);
    expect(existsSync(join(root, "a.txt"))).toBe(true);
  });
});
