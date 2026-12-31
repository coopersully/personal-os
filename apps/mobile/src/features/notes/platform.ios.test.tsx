// @vitest-environment jsdom
import { cleanup, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as webFlags from "../shell/flag-store";
import * as iosFlags from "../shell/flag-store.ios";
import * as web from "./drafts";
import * as ios from "./drafts.ios";
import { useFieldKeys } from "./field-keys";
import { line } from "./notes.test-support";
import * as webPlaces from "./places";
import * as iosPlaces from "./places.ios";
import { Runner } from "./runner";
import type { StoredDraft } from "./session";
import { tappedCharacter } from "./tap";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  files: new Map<string, string>(),
  broken: false,
  view: {} as {
    onMessage: (event: object) => void;
    onShouldStartLoadWithRequest: (request: { url: string }) => boolean;
    incognito: boolean;
  },
}));
vi.mock("react-native-webview", () => ({
  WebView: (props: typeof h.view) => {
    h.view = props;
    return null;
  },
}));
vi.mock("expo-file-system", () => {
  const path = (parts: unknown[]) =>
    parts.map((part) => (part as { path?: string }).path ?? part).join("/");
  class File {
    path: string;
    constructor(...parts: unknown[]) {
      this.path = path(parts);
    }
    get exists() {
      return h.files.has(this.path);
    }
    create() {
      h.files.set(this.path, "");
    }
    write(words: string) {
      if (h.broken) throw new Error("disk full");
      h.files.set(this.path, words);
    }
    textSync() {
      return h.files.get(this.path);
    }
    delete() {
      h.files.delete(this.path);
    }
  }
  class Directory {
    path: string;
    constructor(...parts: unknown[]) {
      this.path = path(parts);
    }
    get exists() {
      if (h.broken) throw new Error("no disk");
      return h.files.has(this.path);
    }
    create() {
      h.files.set(this.path, "folder");
    }
    list() {
      return [...h.files.keys()]
        .filter((one) => one.startsWith(`${this.path}/`))
        .map((one) => new File(one));
    }
  }
  return { File, Directory, Paths: { document: "documents" } };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe.each([
  [
    "an iPhone",
    ios,
    () => {
      h.broken = true;
    },
  ],
  [
    "a browser",
    web,
    () =>
      vi.stubGlobal("localStorage", {
        getItem: () => {
          throw new Error("blocked");
        },
      }),
  ],
] as const)("unsaved words on %s", (_where, drafts, breakIt) => {
  beforeEach(() => {
    h.files.clear();
    h.broken = false;
    localStorage.clear();
  });
  const draft: StoredDraft = { id: "one", title: "Trip", blocks: [line("a", "x")], base: null };

  it("are kept for each person until they are sent", () => {
    expect(drafts.readDrafts("ana")).toEqual([]);
    expect(drafts.readDraft("ana", "one")).toBeNull();
    expect(drafts.writeDraft("ana", draft)).toBe(true);
    expect(drafts.writeDraft("ana", { ...draft, title: "Trip 2" })).toBe(true);
    expect(drafts.readDraft("ana", "one")).toEqual({ ...draft, title: "Trip 2" });
    expect(drafts.readDrafts("ana")).toHaveLength(1);
    expect(drafts.readDrafts("ben")).toEqual([]);
    drafts.forgetDraft("ana", "one");
    drafts.forgetDraft("ana", "one");
    expect(drafts.readDrafts("ana")).toEqual([]);
  });

  it("never stop the page when the device can't keep them", () => {
    breakIt();
    expect(drafts.writeDraft("ana", draft)).toBe(false);
    expect(drafts.readDrafts("ana")).toEqual([]);
    expect(() => drafts.forgetDraft("ana", "one")).not.toThrow();
  });
});

it("skips a draft that was cut off while it was written", () => {
  h.broken = false;
  h.files.clear();
  ios.writeDraft("ana", { id: "one", title: "", blocks: [], base: null });
  h.files.set("documents/note-drafts/ana/one.json", '{"id":');
  expect(ios.readDrafts("ana")).toEqual([]);
  expect(ios.readDraft("ana", "one")).toBeNull();
});

it("makes a line with Return, and joins two with Backspace", () => {
  const host = { enter: vi.fn(), back: vi.fn(), key: vi.fn(), pasted: vi.fn() };
  const field = { current: null };
  const { result, rerender } = renderHook(
    ({ code }) => useFieldKeys(field, { id: "a", text: "", code, host }),
    { initialProps: { code: false } },
  );
  result.current.onSubmitEditing?.({} as never);
  expect(host.enter).toHaveBeenCalledWith("a");
  result.current.onKeyPress?.({ nativeEvent: { key: "Backspace" } } as never);
  result.current.onKeyPress?.({ nativeEvent: { key: "x" } } as never);
  expect(host.back).toHaveBeenCalledTimes(1);
  rerender({ code: true });
  expect(result.current).toMatchObject({ submitBehavior: "newline" });
  expect(result.current.onSubmitEditing).toBeUndefined();
});

it("runs code in a view that keeps nothing and can't go anywhere else", () => {
  const hear = vi.fn();
  render(<Runner html="<p>Hi</p>" height={90} onMessage={hear} />);
  expect(h.view.incognito).toBe(true);
  expect(h.view.onShouldStartLoadWithRequest({ url: "about:blank" })).toBe(true);
  expect(h.view.onShouldStartLoadWithRequest({ url: "https://example.com" })).toBe(false);
  h.view.onMessage({ nativeEvent: { data: "junk" } });
  expect(hear).not.toHaveBeenCalled();
});

it("puts the caret near the letter that was tapped", () => {
  const lines = [
    { text: "one two ", x: 0, y: 0, width: 80, height: 20 },
    { text: "three", x: 0, y: 20, width: 50, height: 20 },
  ] as never;
  const tap = (locationX: number, locationY: number, on = lines) =>
    tappedCharacter({ nativeEvent: { locationX, locationY } } as never, on);
  expect(tap(0, 5)).toBe(0);
  expect(tap(400, 5)).toBe(7);
  expect(tap(0, 30)).toBe(8);
  expect(tap(500, 300)).toBe(13);
  expect(tap(5, 5, null as never)).toBeNull();
  expect(tap(5, 5, [{ text: "", x: 0, y: 0, width: 0, height: 20 }] as never)).toBe(0);
});

describe.each([
  ["a browser", webPlaces, webFlags],
  ["an iPhone", iosPlaces, iosFlags],
])("what %s remembers on its own", (_, places, flags) => {
  it("keeps where the person was on a page, until there is nothing to keep", () => {
    expect(places.readPlace("a")).toEqual({ folded: [], at: null });
    places.keepPlace("a", { folded: ["s"], at: "b" });
    expect(places.readPlace("a")).toEqual({ folded: ["s"], at: "b" });
    places.keepPlace("a", places.nowhere);
    expect(places.readPlace("a")).toEqual(places.nowhere);
  });

  it("keeps which pages are open in the tree", () => {
    expect(flags.readFlag("tree.a")).toBe(false);
    flags.saveFlag("tree.a", true);
    expect(flags.readFlag("tree.a")).toBe(true);
    flags.saveFlag("tree.a", false);
    expect(flags.readFlag("tree.a")).toBe(false);
  });
});
