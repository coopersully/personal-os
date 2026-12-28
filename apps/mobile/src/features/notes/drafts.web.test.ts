// @vitest-environment jsdom
import type { NoteBlock } from "@personal-os/domain";
import { beforeEach, expect, it, vi } from "vitest";

const text = (id: string, words: string): NoteBlock => ({
  id,
  type: "text",
  indent: 0,
  text: words,
});
const id = "11111111-1111-4111-8111-111111111111";
const base = { title: "Trip", blocks: [text("a", "one")], revision: 1 };
/** Another window has its own copy of the module, over the same storage. */
const newWindow = async () => {
  vi.resetModules();
  return import("./drafts");
};
beforeEach(() => localStorage.clear());

it("joins what two windows kept, and clears both once it is saved", async () => {
  const one = await newWindow();
  const two = await newWindow();
  one.writeDraft("me", { id, base, title: "Trip", blocks: [text("a", "one more")] });
  two.writeDraft("me", { id, base, title: "Rome", blocks: [text("a", "one"), text("b", "two")] });
  // One window's save leaves the other's words alone.
  one.forgetDraft("me", id);
  expect(two.readDraft("me", id)?.blocks).toHaveLength(2);
  one.writeDraft("me", { id, base, title: "Trip", blocks: [text("a", "one more")] });

  const later = await newWindow();
  expect(later.readDraft("other", id)).toBeNull();
  const [draft] = later.readDrafts("me");
  expect(draft).toMatchObject({
    title: "Rome",
    blocks: [{ text: "one more" }, { text: "two" }],
  });
  later.forgetDraft("me", id);
  expect(localStorage).toHaveLength(0);
});

it("leaves words from another version of the page for the next visit", async () => {
  const one = await newWindow();
  const two = await newWindow();
  one.writeDraft("me", { id, base, title: "A", blocks: [] });
  two.writeDraft("me", { id, base: { ...base, revision: 2 }, title: "B", blocks: [] });
  localStorage.setItem(`nohmi.note-draft.v1.me.${id}.zz`, "{broken");
  const later = await newWindow();
  const first = later.readDraft("me", id)?.title;
  later.forgetDraft("me", id);
  const second = later.readDraft("me", id)?.title;
  expect([first, second].sort()).toEqual(["A", "B"]);
});
