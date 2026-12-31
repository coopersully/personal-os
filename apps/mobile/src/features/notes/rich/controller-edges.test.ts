// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  at,
  Clip,
  clip,
  command,
  js,
  leave,
  line,
  needs,
  now,
  open,
  page,
  pageId,
  press,
  record,
  type,
} from "./page.test-support";

vi.mock("../copy-text", () => ({ copyText: vi.fn() }));
const followed = vi.hoisted(() => vi.fn());
vi.mock("../inline-text", () => ({ openLink: followed }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => {
  leave();
  document.body.replaceChildren();
  localStorage.clear();
  vi.useRealTimers();
});
const ids = () => page.session.read().blocks.map(({ id }) => id);
const divider = { id: "d", indent: 0, type: "divider" } as never;
const three = () => ["a", "b", "c"].map((id) => line(id, id));
const mouse = (kind: string, on: Element | null | undefined, held: MouseEventInit = {}) => {
  const event = new MouseEvent(kind, { bubbles: true, cancelable: true, ...held });
  on?.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("the lists, from the keyboard", () => {
  it("walks the / list, takes the lit choice and closes with Escape", () => {
    open([line("a", "")]);
    type("/");
    const lit = () => page.read().slash?.at;
    expect(lit()).toBe(0);
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowUp");
    expect(lit()).toBe(1);
    press("ArrowUp");
    press("ArrowUp");
    expect(lit()).toBeGreaterThan(5);
    press("Escape");
    expect(page.read().slash).toBeNull();
    expect(now()).toEqual(["text:/"]);
    press("Backspace");
    at("a", 0, "a", 1);
    type("/quote");
    press("Tab");
    expect(now()).toEqual(["quote:"]);
  });

  it("walks the link list, waits for pages that are on their way, and stays closed after Escape", async () => {
    open([line("a", "")]);
    type("[[Trip");
    // Return waits while the pages are being read, rather than cutting the line.
    expect(press("Enter")).toBe(true);
    expect(now()).toEqual(["text:[[Trip"]);
    const choices = ["Trip", "Trips"].map((label, index) => ({
      id: `${index}`,
      label,
      record: { kind: "page" as const, id: pageId },
    }));
    page.offer({ choices: choices as never, ready: true });
    press("ArrowDown");
    expect(page.read().linking?.at).toBe(1);
    press("ArrowDown");
    expect(page.read().linking?.at).toBe(0);
    press("ArrowUp");
    press("Enter");
    await vi.advanceTimersByTimeAsync(0);
    expect(now()).toEqual([`text:[Trips](${record}) `]);
    type("[[No");
    press("Escape");
    expect(page.read().linking).toBeNull();
    type("pe");
    expect(page.read().linking).toBeNull();
  });

  it("leaves the words when the page could not be made or the line is gone", async () => {
    open([line("a", ""), line("b", "Two")]);
    vi.mocked(needs.onLinkedPage).mockResolvedValueOnce(null);
    const make = { id: "new", label: "New page", record: null } as never;
    type("[[Trip");
    await page.linkTo(make);
    expect(now()[0]).toBe("text:[[Trip");
    at("a", 0, "a", 6);
    type("[[Trip");
    vi.mocked(needs.onLinkedPage).mockImplementationOnce(async () => {
      page.session.change({ blocks: [line("b", "Two")] });
      return { kind: "page", id: pageId };
    });
    await page.linkTo(make);
    expect(now()).toEqual(["text:Two"]);
    // With no list open there is nothing to link.
    await page.linkTo(make);
    expect(now()).toEqual(["text:Two"]);
  });
});

describe("the mouse", () => {
  it("follows a link, and extends selected lines with ⇧", () => {
    open([line("a", "[site](https://a.example) x"), line("b", "Two"), line("c", "Three")]);
    const link = page.view?.dom.querySelector("a");
    expect(mouse("mousedown", link, command)).toBe(true);
    mouse("click", link, command);
    expect(followed).toHaveBeenLastCalledWith("https://a.example", true);
    at("a", 6);
    mouse("click", link);
    expect(followed).toHaveBeenLastCalledWith("https://a.example", false);
    expect(followed).toHaveBeenCalledTimes(2);
    // Words of the link that were just selected are not a click on it.
    at("a", 0, "a", 3);
    mouse("click", link);
    expect(followed).toHaveBeenCalledTimes(2);
    page.pick("a");
    const lines = page.view?.dom.querySelectorAll("[data-block]") ?? [];
    expect(mouse("mousedown", lines[2], { shiftKey: true })).toBe(true);
    expect(page.read().picked?.size).toBe(3);
  });
});

describe("whole lines", () => {
  it("copies selected lines in place, and one line with the caret in the copy", () => {
    open(three());
    at("b", 1);
    press("d", { ...command, shiftKey: true });
    expect(now()).toEqual(["text:a", "text:b", "text:b", "text:c"]);
    expect(page.read().active).toBe(ids()[2]);
    page.pick("a", "b");
    press("d", { ...command, shiftKey: true });
    expect(page.read().picked?.size).toBe(2);
    expect(now()).toHaveLength(6);
    // A line that is not on the page selects nothing.
    page.stop();
    page.pick("gone");
    expect(page.read().picked).toBeNull();
    press("y", command);
    press("z", command);
    press("z", { ...command, shiftKey: true });
    expect(now()).toHaveLength(6);
  });

  it("cuts lines and pastes them after others, and leaves the page alone when nothing is there", () => {
    open(three());
    page.pick("a", "b");
    const kept = clip("cut", new Clip());
    expect(now()).toEqual(["text:c"]);
    page.pick("c");
    clip("paste", kept);
    expect(now()).toEqual(["text:c", "text:a", "text:b"]);
    clip("paste", "");
    page.stop();
    at("c", 0);
    clip("copy", new Clip());
    expect(now()).toHaveLength(3);
  });

  it("pastes several lines in the middle of one, and before a rule", () => {
    open([line("a", "OneTwo"), divider]);
    at("a", 3);
    const shot = new Clip();
    shot.files = [new Blob(["x"], { type: "image/png" })];
    clip("paste", shot);
    expect(needs.onPictures).toHaveBeenCalledExactlyOnceWith(shot.files);
    // A spreadsheet copies its cells and a picture of them. The cells are meant.
    shot.setData("text/plain", "cells");
    clip("paste", shot);
    page.undo("undo");
    expect(needs.onPictures).toHaveBeenCalledOnce();
    clip("paste", "# Head\n\n- item\n\n---");
    expect(now()[0]).toBe("text:One");
    expect(now().at(-2)).toBe("text:Two");
    open([line("a", "")]);
    clip("paste", "- one\n- two");
    expect(now()).toEqual(["bullet:one", "bullet:two"]);
    expect(ids()[0]).toBe("a");
  });

  it("goes to the end of the page, on the empty line that is there or on a new one", () => {
    open([line("a", "One")]);
    page.append();
    type("x");
    expect(now()).toEqual(["text:One", "text:x"]);
    page.session.change({ blocks: [line("a", "One"), line("b", "")] });
    page.append();
    expect(page.read().active).toBe("b");
    expect(now()).toHaveLength(2);
  });
});

describe("folding and checks", () => {
  it("opens the section the caret goes into, and does nothing with a line that has no check", () => {
    open([
      line("h", "Head", { type: "toggle" }),
      line("a", "in", { indent: 1 }),
      line("b", "Out", { type: "bullet" }),
      line("c", "code", js),
    ]);
    page.fold("h");
    page.pick("b");
    press("ArrowUp");
    expect([...(page.read().picked ?? [])]).toContain("h");
    page.stop();
    page.check("b");
    page.fold("h");
    page.fold("gone");
    expect(now()[2]).toBe("bullet:Out");
    at("b", 3);
    // Words never run into code.
    press("Delete");
    expect(now().at(-1)).toBe("code:code");
    at("c", 4);
    press("Delete");
    page.setLanguage("gone", "js");
    expect(now()).toHaveLength(4);
  });

  it("keeps a line with spaces only around its marks, and what has no words", () => {
    open([line("a", "one two "), divider]);
    at("a", 3, "a", 8);
    press("b", command);
    expect(now()[0]).toBe("text:one **two** ");
    at("a", 7, "a", 8);
    press("b", command);
    expect(now()[0]).toBe("text:one **two** ");
    page.pick("d");
    page.mark("**");
    page.todo();
    press("Enter");
    expect(now()[1]).toBe("divider");
  });
});

describe("what the letters typed finish", () => {
  const typed = (text: string, more = {}) => {
    leave();
    open([line("a", "", more)]);
    type(text);
    return now()[0];
  };
  it("marks words, and leaves marks inside code and half marks as they are", () => {
    expect(typed("a __bold__ b")).toBe("text:a **bold** b");
    expect(typed("a ~~gone~~ b")).toBe("text:a ~~gone~~ b");
    expect(typed("a _it_ b")).toBe("text:a *it* b");
    expect(typed("snake_case_name")).toBe("text:snake_case_name");
    expect(typed("`x` and `y`")).toBe("text:`x` and `y`");
    expect(typed("** no **")).not.toContain("[");
  });
  it("makes links of Markdown and of addresses, once each and never from code", () => {
    expect(typed("see [site](https://a.example) x")).toBe("text:see [site](https://a.example) x");
    typed("[site](javascript:x) ");
    expect(page.view?.dom.querySelector("a")).toBeNull();
    expect(typed("go https://a.example, now")).toContain("https://a.example");
    expect(page.view?.dom.querySelectorAll("a")).toHaveLength(1);
    expect(typed("(https://a.example/x) y ")).toContain("a.example/x");
  });
  it("turns a new line into the kind its mark asks for, also inside a list", () => {
    expect(typed("# Head")).toBe("heading:Head");
    expect(typed("> Said")).toBe("quote:Said");
    expect(typed("1. One")).toBe("number:One");
    expect(typed("[] Do", { type: "bullet" })).toBe("todo:Do");
    expect(typed("# no", { type: "quote" })).toMatch(/^quote:/);
  });
});
