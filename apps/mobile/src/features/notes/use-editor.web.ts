import type { NoteBlock } from "@personal-os/domain";
import { useEffect, useState, useSyncExternalStore } from "react";
import type { BlockHost } from "./block-row";
import { type Address, RichPage } from "./rich/controller";
import type { NoteSession } from "./session";
import type { EditorNeeds, Editor as SharedEditor } from "./use-editor";

export type { EditorNeeds } from "./use-editor";
export type Editor = SharedEditor & { page: RichPage; address: Address | null };

/** What a record or a table asks of the page. Nothing else on it is drawn as a block of its own. */
const objectHost = (page: RichPage) =>
  ({
    table: page.setRows,
    show: page.setShow,
    caption: page.setCaption,
    language: page.setLanguage,
    menu: page.menu,
    save: () => page.session.save(),
  }) as unknown as BlockHost;

/**
 * The editor of a browser and of the Mac app: one page to write on, with a selection that crosses
 * lines and words that look the way they read. It offers what the iPhone's editor does, so the
 * bars, lists and menus around it are the same.
 */
export function useEditor(session: NoteSession, needs: EditorNeeds): Editor {
  const [page] = useState(() => new RichPage(session, needs));
  const [host] = useState(() => objectHost(page));
  const state = useSyncExternalStore(page.subscribe, page.read, page.read);
  useEffect(() => {
    page.needs = needs;
    page.setRecords(needs.records);
  });
  return {
    ...state,
    page,
    host,
    // The browser keeps the caret itself.
    leaving: null,
    caret: null,
    add: page.add,
    menu: page.menu as (block: NoteBlock) => ReturnType<SharedEditor["menu"]>,
    undo: page.undo,
    stop: page.stop,
    hold: page.hold,
    release: page.release,
    linkTo: page.linkTo,
    offer: page.offer,
    record: page.record,
    pictures: page.pictures,
    mark: page.mark,
    link: page.address,
    indent: page.shift,
    todo: page.todo,
    append: page.append,
    start: page.start,
    picking: page.picking,
    markdown: page.wholeMarkdown,
  };
}
