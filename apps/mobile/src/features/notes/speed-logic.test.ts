import { describe, expect, it, vi } from "vitest";
import { dayAfter, dayWord } from "./days";
import { findIn } from "./find";
import { type Command, findCommands, goToGroups } from "./go-to-logic";
import { notePage } from "./notes.test-support";
import { drawnKeys, keyCommand, shortcutGroups } from "./shortcuts";

vi.mock("expo-router", () => ({ router: {} }));
vi.mock("../auth/context", () => ({ useAuth: vi.fn() }));
vi.mock("../../lib/use-date-in", () => ({ useDateIn: vi.fn() }));
vi.mock("../shell/leave-page", () => ({ leavePage: vi.fn() }));

const command = (id: string, label: string, words = ""): Command => ({
  id,
  label,
  words,
  icon: "note",
  run: () => {},
});
const commands = [
  command("new", "New page"),
  command("today", "Today’s page", "daily journal"),
  command("trash", "Trash"),
];

describe("go to", () => {
  it("shows recent pages and everything that can be done before a word is typed", () => {
    const groups = goToGroups("", [notePage(1)], commands);
    expect(groups.map(({ title, rows }) => [title, rows.length])).toEqual([
      ["Recent", 1],
      ["Do", 3],
    ]);
  });
  it("offers to begin a page only when none has that name", () => {
    expect(goToGroups("page 1", [notePage(1)], []).map(({ id }) => id)).toEqual(["pages"]);
    expect(goToGroups(" Lisbon ", [], [])).toEqual([
      { id: "new", title: "Not here yet", rows: [{ id: "new", title: "Lisbon" }] },
    ]);
  });
  it("shows commands alone after >", () => {
    const [only, ...rest] = goToGroups("> tra", [notePage(1)], commands);
    expect(only?.rows).toMatchObject([{ id: "command:trash" }]);
    expect(rest).toEqual([]);
  });
  it("finds a command by its other words, its own name first", () => {
    expect(findCommands("journal", commands).map(({ id }) => id)).toEqual(["today"]);
    expect(findCommands("page", commands).map(({ id }) => id)).toEqual(["new", "today"]);
    expect(findCommands("t", commands).map(({ id }) => id)).toEqual(["today", "trash"]);
  });
});

describe("keys", () => {
  const press = (key: string, more = {}) => ({
    key,
    metaKey: true,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...more,
  });
  it("uses Command on a Mac and Control elsewhere", () => {
    expect(keyCommand(press("k"), true)).toBe("goTo");
    expect(keyCommand(press("k"), false)).toBeNull();
    expect(keyCommand(press("k", { metaKey: false, ctrlKey: true }), false)).toBe("goTo");
    // Control and K cuts to the end of the line on a Mac.
    expect(keyCommand(press("k", { metaKey: false, ctrlKey: true }), true)).toBeNull();
  });
  it("leaves every other combination alone", () => {
    expect(keyCommand(press("P", { shiftKey: true }), true)).toBe("move");
    expect(keyCommand(press("p"), true)).toBeNull();
    expect(keyCommand(press("N", { shiftKey: true }), true)).toBeNull();
    expect(keyCommand(press("d", { altKey: true }), true)).toBeNull();
    expect(keyCommand(press("?", { shiftKey: true }), true)).toBe("shortcuts");
  });
  it("draws them for the keyboard in use", () => {
    expect(drawnKeys("⇧⌘P", true)).toBe("⇧⌘P");
    expect(drawnKeys("⇧⌘P", false)).toBe("Ctrl+Shift+P");
    const all = shortcutGroups.flatMap(({ rows }) =>
      rows.map(({ keys }) => drawnKeys(keys, false)),
    );
    expect(all.join(" ")).not.toMatch(/[⌘⌥⇧⇥↩]/u);
  });
});

describe("days", () => {
  it("counts days across months and names the ones near today", () => {
    expect(dayAfter("2026-12-31", 1)).toBe("2027-01-01");
    expect(dayAfter("2026-03-01", -1)).toBe("2026-02-28");
    expect(
      ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"].map((day) =>
        dayWord(day, "2026-12-31"),
      ),
    ).toEqual(["Yesterday", "Today", "Tomorrow", null]);
  });
});

it("finds words whatever their case, one after another", () => {
  expect(findIn("Aa aa", "aa")).toEqual([
    { start: 0, end: 2 },
    { start: 3, end: 5 },
  ]);
  expect(findIn("anything", "  ")).toEqual([]);
});
