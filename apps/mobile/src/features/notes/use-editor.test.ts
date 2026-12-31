// @vitest-environment jsdom
import type { NoteBlock, NoteRecordRef } from "@personal-os/domain";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as native from "../../../test/native";
import { line, notePage, record, uuid } from "./notes.test-support";
import { NoteSession } from "./session";
import { type EditorNeeds, useEditor } from "./use-editor";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
const copied = vi.hoisted(() => vi.fn());
vi.mock("./copy-text", () => ({ copyText: copied }));
const followed = vi.hoisted(() => vi.fn());
vi.mock("./inline-text", () => ({ openLink: followed }));

const block = (id: string, type: string, text: string, more: object = {}) =>
  line(id, text, { type, ...more });
const rule = (id: string) => ({ id, type: "divider", indent: 0 }) as NoteBlock;
function open(blocks: NoteBlock[]) {
  const session = new NoteSession({
    id: uuid(1),
    api: () => ({}) as never,
    drafts: { write: () => true, forget: () => {} },
    note: notePage(1, { blocks }),
  });
  const needs = {
    records: new Map([[`nohmi:task/${uuid(7)}`, record("task", uuid(7), "Buy milk")]]),
    onRecord: vi.fn(),
    onNewPage: vi.fn(),
    onPictures: vi.fn(),
    onLinkedPage: vi.fn(async (): Promise<NoteRecordRef | null> => ({ kind: "page", id: uuid(8) })),
    onTask: vi.fn(async (): Promise<string | null> => uuid(7)),
  } satisfies EditorNeeds;
  const { result, unmount } = renderHook(() => useEditor(session, needs));
  const read = () => session.read().blocks;
  const at = (id: string, start: number, end = start) => {
    act(() => {
      result.current.host.open(id, start);
      result.current.host.focused(id);
      result.current.host.select(id, { start, end });
    });
  };
  const type = (id: string, text: string) => act(() => result.current.host.type(id, text));
  const doIt = (id: string, label: string) => {
    const actions = result.current.menu(read().find((one) => one.id === id) as NoteBlock);
    const found = actions.find((action) => action.label === label);
    if (!found) throw new Error(`No ${label} in ${actions.map((one) => one.label).join(", ")}`);
    return act(async () => void (await found.onPress()));
  };
  const words = () => read().map((one) => ("text" in one ? `${one.type}:${one.text}` : one.type));
  return { session, needs, result, unmount, read, at, type, doIt, words };
}
beforeEach(() => {
  vi.useFakeTimers();
  copied.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("the / list", () => {
  it("asks for a record or a new page, and turns a line into another kind", () => {
    const page = open([line("a", "")]);
    page.at("a", 0);
    page.type("a", "/event");
    act(() => page.result.current.host.enter("a"));
    expect(page.needs.onRecord).toHaveBeenCalledWith("event");
    expect(page.words()).toEqual(["text:"]);
    act(() => page.result.current.record({ kind: "event", id: uuid(5) }));
    expect(page.words()).toContain("record");

    page.type("a", "/new page");
    const last = page.read().find((one) => one.type === "text") as NoteBlock;
    page.at(last.id, 0);
    page.type(last.id, "/new");
    act(() => page.result.current.host.enter(last.id));
    expect(page.needs.onNewPage).toHaveBeenCalled();
    page.type(last.id, "/quote");
    act(() => page.result.current.host.enter(last.id));
    expect(page.words()).toContain("quote:");
  });

  it("closes when the words match nothing or the caret moves away", () => {
    const page = open([line("a", "")]);
    page.at("a", 0);
    page.type("a", "/ta");
    act(() => page.result.current.host.select("a", { start: 0, end: 0 }));
    expect(page.result.current.slash).toBeNull();
    page.at("a", 3);
    page.type("a", "/taz");
    expect(page.result.current.slash).toBeNull();
  });
});

describe("keys", () => {
  it("marks and links words from the bar, and undoes each step", () => {
    const page = open([line("a", "one two")]);
    const { mark, link, undo } = page.result.current;
    page.at("a", 0, 3);
    act(() => mark("**"));
    expect(page.words()).toEqual(["text:**one** two"]);
    act(() => undo("undo"));
    expect(page.words()).toEqual(["text:one two"]);
    act(() => undo("redo"));
    expect(page.words()).toEqual(["text:**one** two"]);
    act(() => undo("undo"));
    page.at("a", 0, 3);
    act(() => link());
    expect(page.words()[0]).toContain("[one](");
  });
  it("copies, moves and deletes the lines that are ticked", async () => {
    const page = open([line("a", "one"), line("b", "two"), line("c", "three")]);
    await page.doIt("b", "Select");
    expect(page.result.current.picked?.size).toBe(1);
    act(() => page.result.current.host.pick("a"));
    act(() => page.result.current.host.pick("a"));
    const { picking } = page.result.current;
    const picked = new Set(["b"]);
    act(() => picking.copy(picked));
    expect(copied).toHaveBeenCalledWith("two");
    act(() => picking.move(picked, -1));
    expect(page.words()).toEqual(["text:two", "text:one", "text:three"]);
    act(() => picking.remove(picked));
    expect(page.words()).toEqual(["text:one", "text:three"]);
    expect(page.result.current.picked).toBeNull();
    act(() => page.result.current.host.pick("a"));
    act(() => picking.done());
    expect(page.result.current.picked).toBeNull();
  });
});

describe("typing and pasting", () => {
  it("splits a line with Return and joins it with Backspace", () => {
    const page = open([line("a", "onetwo")]);
    page.at("a", 3);
    act(() => page.result.current.host.enter("a"));
    expect(page.words()).toEqual(["text:one", "text:two"]);
    const second = page.read()[1]?.id as string;
    page.at(second, 0);
    act(() => void page.result.current.host.back(second));
    expect(page.words()).toEqual(["text:onetwo"]);
    page.at("a", 2);
    expect(page.result.current.host.back("a")).toBe(false);
  });

  it("makes blocks of lines an iPhone field pasted by itself", () => {
    const page = open([line("a", "")]);
    page.at("a", 0);
    page.type("a", "# Plan\n- one\n- two");
    expect(page.words()).toEqual(["heading:Plan", "bullet:one", "bullet:two"]);
  });

  it("closes the line once the keyboard has gone, but not while a sheet has it", () => {
    const page = open([line("a", "one")]);
    page.at("a", 1);
    act(() => page.result.current.hold());
    act(() => {
      page.result.current.host.blurred("a");
      vi.advanceTimersByTime(100);
    });
    expect(page.result.current.active).toBe("a");
    act(() => page.result.current.release());
    act(() => page.result.current.host.focused("a"));
    act(() => {
      page.result.current.host.blurred("a");
      vi.advanceTimersByTime(100);
    });
    expect(page.result.current.active).toBeNull();
    page.at("a", 1);
    act(() => page.result.current.host.blurred("a"));
    page.unmount();
    expect(() => vi.advanceTimersByTime(100)).not.toThrow();
  });
});

describe("the bar and the menus", () => {
  it("changes the open line", () => {
    const page = open([block("a", "bullet", "one"), block("b", "bullet", "two")]);
    const { mark, link, indent, todo } = page.result.current;
    act(() => {
      mark("**");
      link();
      indent(1);
      todo();
    });
    expect(page.words()).toEqual(["bullet:one", "bullet:two"]);
    page.at("b", 0, 3);
    act(() => mark("**"));
    expect(page.words()[1]).toBe("bullet:**two**");
    act(() => indent(1));
    expect(page.read()[1]?.indent).toBe(1);
    act(() => todo());
    expect(page.read()[1]?.type).toBe("todo");
    act(() => page.result.current.host.check("b"));
    expect(page.read()[1]).toMatchObject({ checked: true });
    act(() => todo());
    expect(page.read()[1]?.type).toBe("text");
    act(() => link());
    expect(page.words()[1]).toContain("](");
  });

  it("writes at the start and the end of the page", () => {
    const page = open([line("a", "one")]);
    act(() => page.result.current.append());
    act(() => page.result.current.append());
    expect(page.words()).toEqual(["text:one", "text:"]);
    act(() => page.result.current.start());
    act(() => page.result.current.start());
    expect(page.words()).toEqual(["text:", "text:one", "text:"]);
  });

  it("adds a line under a block that has no words", () => {
    const page = open([rule("a")]);
    const [text] = [{ id: "text", label: "Text", icon: "text", words: "", shape: "text" }] as const;
    act(() => page.result.current.add(text));
    expect(page.words()).toEqual(["divider", "text:"]);
    act(() =>
      page.result.current.add({
        id: "divider",
        label: "Divider",
        icon: "divider",
        words: "",
        object: "divider",
      }),
    );
    expect(page.words().filter((one) => one === "divider")).toHaveLength(2);
  });

  it("folds a section and changes a table", () => {
    const page = open([
      block("a", "toggle", "Section"),
      line("b", "in", { indent: 1 }),
      { id: "t", type: "table", indent: 0, rows: [["x"]] } as NoteBlock,
    ]);
    act(() => page.result.current.host.fold("a"));
    expect(page.result.current.folded.has("a")).toBe(true);
    act(() => page.result.current.host.fold("a"));
    expect(page.result.current.folded.has("a")).toBe(false);
    act(() => page.result.current.host.table("t", [["y"]]));
    expect(page.read()[2]).toMatchObject({ rows: [["y"]] });
  });
});

describe("a line's own menu", () => {
  it("makes a task of the line's words, without their marks", async () => {
    const page = open([line("a", "Buy **milk**"), line("b", "two")]);
    await page.doIt("a", "Make a task");
    await act(async () => {});
    expect(page.needs.onTask).toHaveBeenCalledWith("Buy milk");
    expect(page.read()[0]).toMatchObject({ type: "record", record: { kind: "task", id: uuid(7) } });
    page.needs.onTask.mockResolvedValueOnce(null);
    await page.doIt("b", "Make a task");
    await act(async () => {});
    expect(page.words()).toEqual(["record", "text:two"]);
  });

  it("keeps words written while the task is being made", async () => {
    const page = open([line("a", "one")]);
    page.at("a", 3);
    let made = (_id: string) => {};
    page.needs.onTask.mockReturnValueOnce(new Promise((done) => (made = done)));
    await page.doIt("a", "Make a task");
    page.type("a", "one more");
    await act(async () => made(uuid(7)));
    expect(page.words()).toEqual(["text:one more", "record"]);
  });

  it("copies, moves, selects and deletes", async () => {
    const page = open([line("a", "one"), line("b", "**two**"), rule("c")]);
    expect(page.result.current.menu(page.read()[2] as NoteBlock)[0]?.label).toBe("Copy");
    await page.doIt("b", "Copy");
    expect(copied).toHaveBeenCalledWith("**two**");
    await page.doIt("b", "Move up");
    await page.doIt("a", "Move down");
    expect(page.words()).toEqual(["text:**two**", "divider", "text:one"]);
    await page.doIt("a", "Delete");
    expect(page.words()).toEqual(["text:**two**", "divider"]);
    await page.doIt("b", "Select");
    expect([...(page.result.current.picked ?? [])]).toEqual(["b"]);
    expect(page.result.current.markdown()).toBe("**two**\n\n---\n");
  });

  it("offers the link in a line, for someone who can't tap inside it", async () => {
    const page = open([
      block("a", "text", "See [it](https://example.com)"),
      block("b", "text", "x"),
    ]);
    await page.doIt("a", "Open link");
    expect(followed).toHaveBeenCalledWith("https://example.com");
    await expect(async () => page.doIt("b", "Open link")).rejects.toThrow("No Open link");
  });

  it("keeps the caret and the quotes as they were meant on an iPhone", () => {
    const { Platform } = native;
    const os = Platform.OS;
    Object.assign(Platform, { OS: "ios" });
    try {
      const page = open([block("a", "text", "one two"), block("b", "code", "")]);
      page.at("a", 3);
      act(() => page.result.current.host.enter("a"));
      const made = page.result.current.active as string;
      // The new line first reports its end, though the caret was put at its start.
      act(() => {
        page.result.current.host.focused(made);
        page.result.current.host.select(made, { start: 4, end: 4 });
        page.result.current.host.back(made);
      });
      expect(page.words()[0]).toBe("text:one two");
      page.type("b", "“");
      page.type("b", '"-');
      page.type("b", '"—');
      expect(page.words().at(-1)).toBe('code:"--');
    } finally {
      Object.assign(Platform, { OS: os });
    }
  });
});

describe("linking", () => {
  const books = {
    id: "page:9",
    label: "Books [2026]",
    icon: "note" as const,
    record: { kind: "page" as const, id: uuid(9) },
  };
  const open2 = (text: string) => {
    const page = open([line("a", "See ")]);
    page.at("a", 4);
    page.type("a", text);
    return page;
  };

  it("offers pages after [[ and puts the chosen one in the line as a link", async () => {
    const page = open2("See [[Boo");
    expect(page.result.current.linking).toMatchObject({ by: "[[", query: "Boo", from: 4 });
    page.result.current.offer({ choices: [books], ready: true });
    await act(async () => page.result.current.host.enter("a"));
    expect(page.words()).toEqual([`text:See [Books \\[2026\\]](nohmi:page/${uuid(9)}) `]);
    expect(page.result.current.linking).toBeNull();
  });
  it("makes the page when there is none, and leaves the words when that fails", async () => {
    const page = open2("See [[Lisbon");
    const choice = { id: "new", label: "New page", icon: "add" as const };
    await act(async () => page.result.current.linkTo(choice));
    expect(page.needs.onLinkedPage).toHaveBeenCalledWith("Lisbon");
    expect(page.words()).toEqual([`text:See [Lisbon](nohmi:page/${uuid(8)}) `]);
    page.type("a", "[[Porto");
    page.needs.onLinkedPage.mockResolvedValueOnce(null);
    await act(async () => page.result.current.linkTo(choice));
    expect(page.words()).toEqual(["text:[[Porto"]);
  });
  it("keeps the caret where writing went on while the page was being made", async () => {
    const page = open2("[[Alfama");
    let made: (page: NoteRecordRef) => void = () => {};
    page.needs.onLinkedPage.mockImplementationOnce(
      () =>
        new Promise((done) => {
          made = done;
        }),
    );
    const choice = { id: "new", label: "New page", icon: "add" as const };
    act(() => void page.result.current.linkTo(choice));
    page.type("a", "[[Alfama and then");
    expect(page.result.current.linking).toBeNull();
    await act(async () => made({ kind: "page", id: uuid(8) }));
    const link = `[Alfama](nohmi:page/${uuid(8)}) and then`.replace(") and", ") and");
    expect(page.words()).toEqual([`text:${link}`]);
    expect(page.result.current.caret?.at).toBe(link.length);
  });
  it("does not take an address or a price for a link", () => {
    for (const text of ["me@example.com", "a[[b]] c", "@ home"])
      expect(open2(text).result.current.linking).toBeNull();
  });
});

describe("what is not there", () => {
  it("does nothing with a line that is gone or has no words", async () => {
    const page = open([rule("d"), block("c", "code", "a\nb", { language: "" })]);
    const { host } = page.result.current;
    act(() => {
      host.open("gone", 0);
      host.open("d", 0);
      host.type("gone", "x");
      host.type("d", "x");
      host.check("d");
      host.back("c");
      page.result.current.mark("**");
      page.result.current.undo("undo");
      page.result.current.undo("redo");
    });
    await act(() =>
      page.result.current.linkTo({ id: "new", label: "New page", record: null } as never),
    );
    page.at("c", 1);
    act(() => page.result.current.mark("**"));
    page.type("c", "a\nbc");
    act(() => page.result.current.add({ object: "divider" } as never));
    expect(page.words()).toContain("code:a\nbc");
    act(() => {
      host.pick("c");
      host.pick("c");
      host.fold("c");
      host.fold("c");
      host.save();
    });
    expect(page.result.current.picked?.size ?? 0).toBe(0);
  });

  it("adds a heading, a table and a new page from the menu, also with no line open", () => {
    const page = open([line("a", "Trip")]);
    act(() => page.result.current.add({ shape: "heading2" } as never));
    page.at("a", 2);
    act(() => page.result.current.add({ shape: "quote" } as never));
    act(() => page.result.current.add({ object: "table" } as never));
    act(() => page.result.current.add({ object: "newPage" } as never));
    expect(page.words()).toContain("quote:Trip");
    expect(page.words()).toContain("table");
    expect(page.needs.onNewPage).toHaveBeenCalled();
  });
});
