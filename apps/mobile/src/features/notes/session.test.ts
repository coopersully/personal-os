import { ApiClientError } from "@personal-os/api-client";
import type { Note, NoteBlock } from "@personal-os/domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoteSession, type StoredDraft, saveAfterMs } from "./session";

const text = (id: string, words: string): NoteBlock => ({
  id,
  type: "text",
  indent: 0,
  text: words,
});
const id = "11111111-1111-4111-8111-111111111111";
const page = (more: Partial<Note> = {}) =>
  ({
    id,
    title: "Trip",
    blocks: [text("a", "one")],
    revision: 1,
    trashedAt: null,
    ...more,
  }) as Note;
const fail = (status: number, message = "No") => new ApiClientError({ code: "x", message, status });
const words = (session: NoteSession) =>
  session.read().blocks.map((block) => ("text" in block ? block.text : block.type));

/** A server that keeps one page, as the API does. */
function server(start: Note | null) {
  const state = { page: start, saves: 0, errors: [] as unknown[] };
  const next = () => {
    const error = state.errors.shift();
    if (error) throw error;
  };
  const api = {
    getNote: vi.fn(async () => {
      if (!state.page) throw fail(404);
      return state.page;
    }),
    createNote: vi.fn(async (input: object) => {
      next();
      state.page ??= page({ ...(input as Partial<Note>), revision: 1 });
      return state.page;
    }),
    saveNote: vi.fn(async (_id: string, input: { baseRevision: number }) => {
      next();
      if (!state.page || state.page.trashedAt || input.baseRevision !== state.page.revision)
        throw fail(409);
      const { baseRevision, ...rest } = input;
      state.page = { ...state.page, ...rest, revision: baseRevision + 1 };
      state.saves += 1;
      return state.page;
    }),
  };
  const kept = new Map<string, StoredDraft>();
  const drafts = {
    write: (draft: StoredDraft) => !!kept.set(draft.id, draft),
    forget: (gone: string) => void kept.delete(gone),
  };
  const open = (from: object) => new NoteSession({ id, api: () => api, drafts, ...from } as never);
  return { state, api, kept, open };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const pause = (ms = saveAfterMs) => vi.advanceTimersByTimeAsync(ms);

describe("saving", () => {
  it("keeps the last letters on the device when the window closes mid-word", () => {
    const { state, kept, open } = server(page());
    const session = open({ note: page() });
    session.keepNow();
    expect(kept.size).toBe(0);
    session.change({ blocks: [text("a", "one two")] }, "a");
    session.keepNow();
    expect(JSON.stringify(kept.get(id))).toContain("one two");
    expect(state.saves).toBe(0);
  });

  it("sends a pause in typing once and keeps the words on the device until then", async () => {
    const { state, kept, open } = server(page());
    const session = open({ note: page() });
    session.change({ blocks: [text("a", "one t")] }, "a");
    await pause(300);
    expect(kept.get(id)?.blocks).toHaveLength(1);
    session.change({ blocks: [text("a", "one two")] }, "a");
    await pause();
    expect(state.saves).toBe(1);
    expect(state.page?.blocks[0]).toMatchObject({ text: "one two" });
    expect(session.dirty).toBe(false);
    expect(kept.size).toBe(0);
  });
  it("saves during a long run of typing too", async () => {
    const { state, open } = server(page());
    const session = open({ note: page() });
    for (let index = 0; index < 12; index += 1) {
      session.change({ title: `Trip ${index}` }, "title");
      await pause(500);
    }
    expect(state.saves).toBeGreaterThan(0);
  });
  it("makes a new page only once something is written", async () => {
    const { state, api, open } = server(null);
    const session = open({ start: { parentId: null } });
    expect(await session.save()).toBe(false);
    expect(api.createNote).not.toHaveBeenCalled();
    session.change({ title: "Ideas " }, "title");
    await pause();
    expect(state.page?.title).toBe("Ideas ");
    session.change({ blocks: [text("a", "x")] });
    expect(await session.save()).toBe(true);
    expect(api.createNote).toHaveBeenCalledTimes(1);
    expect(api.saveNote).toHaveBeenCalledTimes(1);
  });
  it("goes on from a page an earlier try already made", async () => {
    const { state, open } = server(page({ title: "Id", blocks: [] }));
    const session = open({ start: {} });
    session.change({ title: "Ideas" }, "title");
    await pause();
    expect(state.page).toMatchObject({ title: "Ideas", revision: 2 });
  });
});

describe("when the page changed elsewhere", () => {
  it("joins both edits and saves again", async () => {
    const { state, open } = server(
      page({ revision: 2, blocks: [text("a", "one"), text("b", "theirs")] }),
    );
    const session = open({ note: page() });
    session.change({ blocks: [text("a", "one mine")] }, "a");
    await pause();
    expect(words(session)).toEqual(["one mine", "theirs"]);
    expect(state.page?.revision).toBe(3);
    expect(session.read().canUndo).toBe(false);
  });
  it("shows a newer page at once when nothing here is unsaved", () => {
    const { open } = server(page());
    const session = open({ note: page() });
    const heard = vi.fn();
    const stop = session.subscribe(heard);
    session.receive(page({ revision: 4, title: "Trip to Rome" }));
    stop();
    expect(session.read().title).toBe("Trip to Rome");
    expect(heard).toHaveBeenCalledTimes(1);
  });
  it("joins a newer page into unsaved words and never goes back to an older one", () => {
    const { open } = server(page());
    const session = open({ note: page() });
    session.change({ title: "Mine" });
    session.receive(page({ revision: 2, blocks: [text("a", "theirs")] }));
    expect(session.read().title).toBe("Mine");
    expect(words(session)).toEqual(["theirs"]);
    session.receive(page());
    expect(words(session)).toEqual(["theirs"]);
  });
  it("doesn't let Undo take away what another device wrote", async () => {
    const { state, open } = server(page());
    const session = open({ note: page() });
    session.change({ blocks: [text("a", "one two")] }, "a");
    await pause();
    session.receive(page({ revision: 3, blocks: [text("a", "one two"), text("b", "theirs")] }));
    expect(session.read().canUndo).toBe(false);
    session.undo();
    await pause();
    expect(words(session)).toEqual(["one two", "theirs"]);
    expect(state.saves).toBe(1);
  });
  it("goes on when a page with unsaved words is put back from Trash", async () => {
    const { state, open } = server(page({ trashedAt: "2026-12-25T00:00:00Z" }));
    const session = open({ note: page() });
    session.change({ title: "Mine" });
    await pause();
    expect(session.read().state).toBe("gone");
    state.page = page();
    session.receive(page());
    expect(session.read()).toMatchObject({ state: "saved", problem: null });
    await pause();
    expect(state.page?.title).toBe("Mine");
  });
  it("tries again when the changed page can't be read", async () => {
    const { state, api, open } = server(page({ revision: 2 }));
    const session = open({ note: page() });
    api.getNote.mockRejectedValueOnce(new TypeError("offline"));
    session.change({ title: "Mine" });
    await pause();
    expect(session.read().state).toBe("waiting");
    await pause(2_000);
    expect(state.page).toMatchObject({ title: "Mine", revision: 3 });
  });
  it("says so when the page is in Trash", async () => {
    const { kept, open } = server(page({ revision: 2, trashedAt: "2026-12-25T00:00:00Z" }));
    const session = open({ note: page() });
    session.change({ title: "Mine" });
    await pause();
    expect(session.read().state).toBe("gone");
    expect(kept.get(id)?.title).toBe("Mine");
  });
});

describe("making a page", () => {
  it("sends a check made while the first try was lost", async () => {
    const todo = (checked: boolean) =>
      ({ ...text("a", "Milk"), type: "todo", checked }) as NoteBlock;
    const { state, open } = server(page({ title: "", blocks: [todo(false)] }));
    const session = open({ start: {} });
    session.change({ blocks: [todo(true)] });
    await pause();
    expect(state.page?.blocks[0]).toMatchObject({ checked: true });
    expect(session.dirty).toBe(false);
  });
  it("keeps the words as a page of their own when the page around it is gone", async () => {
    for (const code of [404, 409]) {
      const { state, api, open } = server(null);
      state.errors = [fail(code)];
      const session = open({ start: { parentId: "p", properties: { a: "b" }, icon: "🌱" } });
      session.change({ title: "Mine" });
      await pause();
      expect(api.createNote).toHaveBeenLastCalledWith({
        id,
        icon: "🌱",
        title: "Mine",
        blocks: [],
      });
      expect(session.read().state).toBe("saved");
    }
  });
  it("sends nothing more once someone else signs in", async () => {
    const { state, api, kept, open } = server(null);
    state.errors = [new TypeError("offline")];
    const onSaved = vi.fn();
    const session = open({ start: {}, onSaved });
    session.change({ title: "Mine" });
    await pause();
    session.stop();
    await pause(60_000);
    expect(api.createNote).toHaveBeenCalledTimes(1);
    expect(kept.get(id)?.title).toBe("Mine");

    // Also when a save is on its way while the person signs out.
    const second = server(page({ revision: 2 }));
    const late = second.open({ note: page(), onSaved });
    late.change({ title: "Mine" });
    const saving = late.save();
    late.stop();
    expect(await saving).toBe(false);
    expect(second.api.saveNote).toHaveBeenCalledTimes(1);
    expect(second.api.getNote).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe("when saving fails", () => {
  it("keeps the words and tries again", async () => {
    const { state, kept, open } = server(page());
    state.errors = [new TypeError("offline"), fail(503)];
    const session = open({ note: page() });
    session.change({ title: "Mine" });
    await pause();
    expect(session.read().state).toBe("waiting");
    expect(kept.size).toBe(1);
    await pause(2_000);
    await pause(5_000);
    expect(session.read().state).toBe("saved");
    expect(state.page?.title).toBe("Mine");
    expect(kept.size).toBe(0);
  });
  it("shows why the server refused, until the words change", async () => {
    const { state, open } = server(page());
    state.errors = [fail(400, "This page is too long.")];
    const session = open({ note: page() });
    session.change({ title: "Mine" });
    await pause();
    expect(session.read()).toMatchObject({ state: "refused", problem: "This page is too long." });
    session.change({ title: "Less" });
    expect(session.read().state).toBe("saved");
    await pause();
    expect(state.page?.title).toBe("Less");
  });
  it("goes on from the words kept on the device", async () => {
    const { state, kept, open } = server(page());
    const first = open({ note: page() });
    state.errors = [new TypeError("offline")];
    first.change({ blocks: [text("a", "one"), text("b", "kept")] });
    first.close();
    await pause(0);
    const draft = kept.get(id);
    const again = open({ draft });
    expect(words(again)).toEqual(["one", "kept"]);
    await again.save();
    expect(state.page?.blocks).toHaveLength(2);
  });
});

describe("undo", () => {
  it("takes back one run of typing at a time, and brings it again", () => {
    const { open } = server(page());
    const session = open({ note: page() });
    session.change({ blocks: [text("a", "one t")] }, "a", { id: "a", at: 3 });
    session.change({ blocks: [text("a", "one two")] }, "a", { id: "a", at: 5 });
    session.change({ blocks: [] });
    session.undo();
    expect(words(session)).toEqual(["one two"]);
    expect(session.undo()).toEqual({ id: "a", at: 3 });
    expect(words(session)).toEqual(["one"]);
    expect(session.undo()).toBeNull();
    session.redo();
    expect(words(session)).toEqual(["one two"]);
    expect(session.read()).toMatchObject({ canUndo: true, canRedo: true });
    session.close();
  });
});

describe("a day's page, which has one id on every device", () => {
  const event = {
    id: "e1",
    type: "record",
    indent: 0,
    record: { kind: "event", id: "22222222-2222-4222-8222-222222222222" },
  } as NoteBlock;
  const start = { day: "2026-12-31", private: true };
  const begin = () => ({ start, title: "Thursday", blocks: [event] });
  const phone = page({ title: "Thursday", blocks: [event, text("p", "Buy milk")] });

  it("is not made by looking at it", async () => {
    const { api, open } = server(null);
    const session = open(begin());
    session.change({ blocks: [text("m", ""), event] });
    await pause();
    session.close();
    expect(session.dirty).toBe(false);
    expect(api.createNote).not.toHaveBeenCalled();
  });
  it("keeps the words of both devices that begin it, and its events once", async () => {
    const { state, open } = server(null);
    const session = open(begin());
    state.page = phone;
    session.change({ blocks: [text("m", "Call mom"), event] });
    await pause();
    await pause();
    expect(words({ read: () => state.page } as never).sort()).toEqual([
      "Buy milk",
      "Call mom",
      "record",
    ]);
    expect(session.dirty).toBe(false);
  });
  it("takes the other device's page when nothing was written here", async () => {
    const { state, open } = server(phone);
    const session = open(begin());
    session.change({ blocks: [text("m", ""), event] });
    session.receive(phone);
    expect(words(session)).toEqual(["record", "Buy milk"]);
    await pause();
    expect(state.saves).toBe(0);
  });
});

describe("a session that has nothing to do", () => {
  it("sends nothing when it is clean, stopped or given the same words", async () => {
    const { state, api, open } = server(page());
    const session = open({ note: page() });
    session.change({ title: "Trip" });
    expect(session.dirty).toBe(false);
    expect(await session.save()).toBe(true);
    expect(session.undo()).toBeNull();
    expect(session.redo()).toBeNull();
    session.change({ title: "Trip to Porto" });
    const [first, second] = [session.save(), session.save()];
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(state.saves).toBe(1);
    session.stop();
    session.change({ title: "Later" });
    expect(await session.save()).toBe(false);
    expect(api.saveNote).toHaveBeenCalledTimes(1);
  });

  it("makes an empty page when a choice has to be kept with it", async () => {
    const { api, open } = server(null);
    const session = open({ start: {} });
    expect(await session.save()).toBe(false);
    expect(api.createNote).not.toHaveBeenCalled();
    expect(await session.ensure()).toBe(true);
    expect(await session.ensure()).toBe(true);
    expect(api.createNote).toHaveBeenCalledTimes(1);
  });

  it("goes on from a draft that never reached the server", async () => {
    const { api, open } = server(null);
    const words = { id, title: "Kept", blocks: [text("a", "one")], base: null };
    expect(await open({ draft: words }).save()).toBe(true);
    expect(api.createNote).toHaveBeenCalledTimes(1);
  });
});
