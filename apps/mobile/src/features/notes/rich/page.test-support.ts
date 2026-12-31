import type { NoteBlock } from "@personal-os/domain";
import { TextSelection } from "prosemirror-state";
import { vi } from "vitest";
import { NoteSession } from "../session";
import type { EditorNeeds } from "../use-editor";
import { RichPage } from "./controller";
import { lineAt } from "./sync";

export const line = (id: string, text: string, more: object = {}): NoteBlock =>
  ({ id, indent: 0, type: "text", text, ...more }) as NoteBlock;
export const pageId = "11111111-1111-4111-8111-111111111111";
export let leave = () => {};
export let page: RichPage;
export let needs: EditorNeeds;

export function open(blocks: NoteBlock[]) {
  const session = new NoteSession({
    id: pageId,
    api: () => ({}) as never,
    drafts: { write: () => true, forget: () => {} },
    start: {},
    blocks,
  });
  needs = {
    records: undefined,
    onRecord: vi.fn(),
    onNewPage: vi.fn(),
    onPictures: vi.fn(),
    onLinkedPage: vi.fn(async () => ({ kind: "page" as const, id: pageId })),
    onTask: vi.fn(async () => pageId),
  };
  page = new RichPage(session, needs);
  // jsdom lays nothing out, so it can't say what is under the pointer.
  document.elementFromPoint ??= () => null;
  const place = document.createElement("div");
  document.body.append(place);
  leave = page.mount(place);
  page.view?.focus();
}
export const now = () =>
  page.session
    .read()
    .blocks.map((block) => ("text" in block ? `${block.type}:${block.text}` : block.type));
/** Puts the caret in a line, or selects from there to another place. */
export function at(id: string, offset: number, to = id, end = offset) {
  const place = (one: string, by: number) => (lineAt(page.state.doc, one)?.pos ?? 0) + 1 + by;
  page.view?.dispatch(
    page.state.tr.setSelection(
      TextSelection.create(page.state.doc, place(id, offset), place(to, end)),
    ),
  );
}
export function type(text: string) {
  for (const letter of text) {
    const { from, to } = page.state.selection;
    page.view?.someProp("handleTextInput", (run) =>
      run(page.view as never, from, to, letter, () => page.state.tr),
    );
  }
}
export function press(key: string, held: KeyboardEventInit = {}) {
  // ProseMirror looks at the number of a key too, and has a say in what these do.
  const keyCode = { Backspace: 8, Enter: 13, Escape: 27, Delete: 46 }[key] ?? 0;
  const event = new KeyboardEvent("keydown", {
    key,
    keyCode,
    cancelable: true,
    bubbles: true,
    ...held,
  });
  page.view?.dom.dispatchEvent(event);
  return event.defaultPrevented;
}
export const command = { ctrlKey: true };
/** The clipboard, which jsdom does not have. */
export class Clip {
  kept = new Map<string, string>();
  files: Blob[] = [];
  getData = (kind: string) => this.kept.get(kind) ?? "";
  setData = (kind: string, text: string) => void this.kept.set(kind, text);
}
export function clip(kind: "copy" | "cut" | "paste", clipboardData: Clip | string) {
  const data = typeof clipboardData === "string" ? new Clip() : clipboardData;
  if (typeof clipboardData === "string") data.setData("text/plain", clipboardData);
  const event = Object.assign(new Event(kind, { bubbles: true, cancelable: true }), {
    clipboardData: data,
  });
  page.view?.dom.dispatchEvent(event);
  return data;
}
export const record = `nohmi:page/${pageId}`;
export const js = { type: "code", language: "js" };

// jsdom lays nothing out, and the editor asks where the caret is to scroll to it.
Object.assign(Range.prototype, {
  getClientRects: () => [new DOMRect()],
  getBoundingClientRect: () => new DOMRect(),
});
