import {
  blocksToMarkdown,
  escapeInline,
  hasBlockText,
  type NoteBlock,
  type NoteRecord,
  type NoteRecordRef,
  noteRecordHref,
} from "@personal-os/domain";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";
import type { RowAction } from "../../components/row-action-button";
import type { AddChoice } from "./add-menu";
import { findChoices } from "./add-menu";
import type { BlockHost } from "./block-row";
import { copyText } from "./copy-text";
import {
  addLink,
  type BlockShape,
  type Caret,
  type Change,
  indentBlock,
  insertAfter,
  insertObject,
  insertPictures,
  joinBack,
  type LinkQuery,
  linkQuery,
  moveBlocks,
  pastedLines,
  pasteMarkdown,
  removeBlocks,
  reshape,
  type Selection,
  showIn,
  slashQuery,
  sourceOffset,
  split,
  textBlock,
  toggleMark,
  typedPlain,
  typeText,
  withHeld,
} from "./editing";
import { lineActions } from "./line-actions";
import type { LinkChoice } from "./link-list";
import type { Added } from "./pictures";
import { keepPlace, readPlace } from "./places";
import { recordTitle } from "./record-title";
import type { NoteSession } from "./session";

type Slash = { query: string; from: number; to: number; at: number };

export type EditorNeeds = {
  /** What a record on the page is called now, for words that are copied out. */
  records: ReadonlyMap<string, NoteRecord> | undefined;
  /** Asks for a record of this kind, then hands it back. */
  onRecord: (kind: Extract<AddChoice, { record: unknown }>["record"]) => void;
  onNewPage: () => void;
  /** Asks for pictures, or takes the ones that were pasted, and hands them back. */
  onPictures: (files?: readonly Blob[]) => void;
  /** Makes a page with this title for a link to lead to. */
  onLinkedPage: (title: string) => Promise<NoteRecordRef | null>;
  onTask: (title: string) => Promise<string | null>;
};

/**
 * Everything typing, tapping and the keyboard do to a page. The words live in the session; this
 * holds only where the person is: the open line, the caret, what is folded and what is selected.
 */
export function useEditor(session: NoteSession, needs: EditorNeeds) {
  const [active, setActive] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [caret, setCaret] = useState<Caret | null>(null);
  const [slash, setSlash] = useState<Slash | null>(null);
  const [linking, setLinking] = useState<LinkQuery | null>(null);
  /** What the open list of links shows, for the keyboard. */
  const offered = useRef<{ choices: readonly LinkChoice[]; ready: boolean } | null>(null);
  /** Where Escape closed the list, so writing on does not open it again. */
  const dismissed = useRef<string | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(
    () => new Set(readPlace(session.id).folded),
  );
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const latest = useRef(needs);
  latest.current = needs;
  const state = useRef({ active, slash, linking, folded, picked });
  state.current = { active, slash, linking, folded, picked };
  /** The last line and place typed in, kept while a menu or a sheet has the keyboard. */
  const place = useRef<{ id: string | null } & Selection>({ id: null, start: 0, end: 0 });
  const focused = useRef<string | null>(null);
  /** When the caret was last put somewhere. An iPhone first reports the end of the line it enters. */
  const landed = useRef(0);
  const away = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      keepPlace(session.id, {
        folded: [...state.current.folded],
        at: place.current.id ?? readPlace(session.id).at,
      });
    };
  }, [session]);

  const editor = useMemo(() => {
    const blocks = () => session.read().blocks;
    const find = (id: string | null) => blocks().find((block) => block.id === id);
    const goTo = (next: Caret | null) => {
      setSlash(null);
      setLinking(null);
      if (!next) return;
      const now = state.current.active;
      if (now && now !== next.id) setLeaving(now);
      place.current = { id: next.id, start: next.at, end: next.end ?? next.at };
      landed.current = Date.now();
      setActive(next.id);
      setCaret({ ...next });
    };
    const here = (): Caret | null =>
      place.current.id
        ? { id: place.current.id, at: place.current.start, end: place.current.end }
        : null;
    const apply = ({ blocks: next, caret: to }: Change, step: string | null = null) => {
      session.change({ blocks: next }, step, here());
      if (to) goTo(to);
    };
    const words = (
      id: string,
      change: (text: string, at: Selection) => ReturnType<typeof toggleMark>,
    ) => {
      const block = find(id);
      if (!block || !hasBlockText(block) || block.type === "code") return;
      const { text, selection } = change(block.text, place.current);
      session.change(
        { blocks: blocks().map((one) => (one.id === id ? ({ ...one, text } as NoteBlock) : one)) },
        null,
        here(),
      );
      goTo({ id, at: selection.start, end: selection.end });
    };
    const set = (id: string, change: Partial<NoteBlock>) =>
      session.change(
        {
          blocks: blocks().map((one) =>
            one.id === id ? ({ ...one, ...change } as NoteBlock) : one,
          ),
        },
        null,
        here(),
      );
    /** The line a menu acts on, and the words before `/` taken away. */
    const takeSlash = () => {
      const { slash: open } = state.current;
      const { id } = place.current;
      const block = find(id);
      if (!open || !id || !block || !hasBlockText(block)) return id;
      const text = block.text.slice(0, open.from) + block.text.slice(open.to);
      session.change(
        { blocks: blocks().map((one) => (one.id === id ? ({ ...one, text } as NoteBlock) : one)) },
        null,
        here(),
      );
      place.current = { id, start: open.from, end: open.from };
      setSlash(null);
      return id;
    };
    const add = (choice: AddChoice) => {
      const id = takeSlash();
      const block = find(id);
      if ("record" in choice) return latest.current.onRecord(choice.record);
      if ("shape" in choice) {
        if (block && hasBlockText(block)) {
          apply({
            blocks: reshape(blocks(), block.id, choice.shape),
            caret: { id: block.id, at: Math.min(place.current.start, block.text.length) },
          });
          return;
        }
        const line = textBlock();
        const next = insertAfter(blocks(), id, [line]);
        const to = next.caret?.id ?? line.id;
        return apply({ blocks: reshape(next.blocks, to, choice.shape), caret: { id: to, at: 0 } });
      }
      if (choice.object === "newPage") return latest.current.onNewPage();
      if (choice.object === "picture") return latest.current.onPictures();
      apply(
        insertObject(
          blocks(),
          id,
          choice.object === "table"
            ? {
                type: "table",
                rows: [
                  ["", ""],
                  ["", ""],
                ],
              }
            : { type: "divider" },
        ),
      );
    };
    const markdown = (some: readonly NoteBlock[]) =>
      blocksToMarkdown(some, { title: recordTitle(latest.current.records) });
    const move = (ids: ReadonlySet<string>, by: 1 | -1) =>
      session.change({ blocks: moveBlocks(blocks(), ids, by) }, null, here());
    const remove = (ids: ReadonlySet<string>) => apply(removeBlocks(blocks(), ids));
    const only = (id: string) =>
      blocks().filter((one) => withHeld(blocks(), new Set([id])).has(one.id));
    const undo = (by: "undo" | "redo") => {
      const to = session[by]();
      const block = find(to?.id ?? null);
      if (to && block && hasBlockText(block))
        goTo({ id: to.id, at: Math.min(to.at, block.text.length) });
    };
    const stop = () => {
      setActive(null);
      setLeaving(null);
      setCaret(null);
      setSlash(null);
      setLinking(null);
    };

    const menu = (block: NoteBlock): RowAction[] =>
      lineActions(block, {
        blocks,
        change: (next) => session.change({ blocks: next }, null, here()),
        task: (title) => latest.current.onTask(title),
        copy: (id) => copyText(markdown(only(id)).trimEnd()),
        move: (id, by) => move(new Set([id]), by),
        select: (id) => {
          stop();
          setPicked(new Set([id]));
        },
        remove: (id) => {
          stop();
          session.change({ blocks: removeBlocks(blocks(), new Set([id])).blocks }, null, here());
        },
      });

    const lookForSlash = (id: string, at: Selection) => {
      const found = slashQuery(find(id), at);
      setSlash((now) =>
        found && findChoices(found.query).length
          ? { ...found, at: now?.query === found.query ? now.at : 0 }
          : null,
      );
    };

    const lookForLink = (id: string, at: Selection) => {
      const found = linkQuery(find(id), at);
      if (!found) dismissed.current = null;
      setLinking((now) =>
        found && dismissed.current !== `${id}:${found.from}`
          ? { ...found, at: now?.query === found.query ? now.at : 0 }
          : null,
      );
    };
    const linkTo = async (choice: LinkChoice) => {
      const { linking: open } = state.current;
      const { id } = place.current;
      if (!open || !id) return;
      setLinking(null);
      const block = find(id);
      if (!block || !hasBlockText(block)) return;
      const typed = block.text.slice(open.from, open.to);
      // Writing goes on while a page is being made, without asking for another.
      dismissed.current = `${id}:${open.from}`;
      const title = choice.record ? choice.label : open.query.trim();
      const record = choice.record ?? (await latest.current.onLinkedPage(title));
      const now = find(id);
      if (!record || !now || !hasBlockText(now)) return;
      // Words written while the page was being made stay where they are.
      const from = now.text.startsWith(typed, open.from) ? open.from : now.text.indexOf(typed);
      if (from < 0) return;
      let to = from + typed.length;
      if (open.by === "[[" && now.text.startsWith("]]", to)) to += 2;
      const after = now.text.slice(to);
      const link = `[${escapeInline(title)}](${noteRecordHref(record)})${/^\s/.test(after) ? "" : " "}`;
      const text = now.text.slice(0, from) + link + after;
      const back = place.current.id === id && state.current.active === id;
      const written = Math.max(0, place.current.start - to);
      session.change(
        { blocks: blocks().map((one) => (one.id === id ? ({ ...one, text } as NoteBlock) : one)) },
        null,
        here(),
      );
      dismissed.current = null;
      // The caret stays where the person got to meanwhile.
      if (back) goTo({ id, at: from + link.length + written });
    };
    const host: BlockHost = {
      open: (id, shown) => {
        const block = find(id);
        if (!block || !hasBlockText(block)) return;
        const at =
          shown === null
            ? block.text.length
            : block.type === "code"
              ? Math.min(shown, block.text.length)
              : sourceOffset(block.text, shown);
        goTo({ id, at });
      },
      type: (id, typed) => {
        const block = find(id);
        if (!block || !hasBlockText(block) || typed === block.text) return;
        landed.current = 0;
        const text =
          block.type === "code" && Platform.OS === "ios" ? typedPlain(block.text, typed) : typed;
        const lines = block.type === "code" ? null : pastedLines(block.text, text);
        if (lines && lines.text !== "\n")
          return apply(pasteMarkdown(blocks(), id, lines.selection, lines.text));
        const at = Math.max(0, place.current.end + text.length - block.text.length);
        const before = here();
        const next = typeText(blocks(), id, text);
        session.change({ blocks: next.blocks }, next.caret ? null : id, before);
        place.current = { id, start: at, end: at };
        if (next.caret) goTo(next.caret);
        else {
          lookForSlash(id, place.current);
          lookForLink(id, place.current);
        }
      },
      select: (id, { start, end }) => {
        if (focused.current !== id) return;
        if (Platform.OS === "ios" && Date.now() - landed.current < 150) return;
        place.current = { id, start, end };
        if (state.current.slash) lookForSlash(id, { start, end });
        if (state.current.linking) lookForLink(id, { start, end });
      },
      focused: (id) => {
        focused.current = id;
        away.current = false;
        setLeaving(null);
        setActive(id);
      },
      blurred: (id) => {
        if (focused.current === id) focused.current = null;
        // The next line may be taking the keyboard, or a menu has it for a moment.
        setTimeout(() => {
          if (!mounted.current || focused.current || away.current) return;
          stop();
        }, 80);
      },
      enter: (id) => {
        const open = state.current.slash;
        if (open) {
          const [found] = findChoices(open.query);
          if (found) return add(found);
        }
        const link = state.current.linking && offered.current?.choices[0];
        if (link) return void linkTo(link);
        apply(split(blocks(), id, place.current, state.current.folded.has(id)));
      },
      back: (id) => {
        const { start, end } = place.current;
        if (start !== 0 || end !== 0 || place.current.id !== id) return false;
        const change = joinBack(blocks(), id);
        if (change) apply(change);
        return !!change;
      },
      check: (id) => {
        const block = find(id);
        if (block?.type === "todo") set(id, { checked: !block.checked });
      },
      fold: (id) =>
        setFolded((now) => {
          const next = new Set(now);
          if (!next.delete(id)) next.add(id);
          return next;
        }),
      language: (id, language) => set(id, { language }),
      table: (id, rows) =>
        session.change(
          {
            blocks: blocks().map((one) => (one.id === id ? ({ ...one, rows } as NoteBlock) : one)),
          },
          `table:${id}`,
        ),
      caption: (id, caption) =>
        session.change(
          {
            blocks: blocks().map((one) =>
              one.id === id ? ({ ...one, caption } as NoteBlock) : one,
            ),
          },
          `caption:${id}`,
        ),
      show: (id, view) => apply({ blocks: showIn(blocks(), id, view), caret: null }),
      pick: (id) =>
        setPicked((now) => {
          const next = new Set(now);
          if (!next.delete(id)) next.add(id);
          return next;
        }),
      menu,
      save: () => session.save(),
    };

    return {
      host,
      add,
      menu,
      undo,
      stop,
      /** A menu or a sheet is about to take the keyboard; the open line stays open under it. */
      hold: () => {
        away.current = true;
      },
      release: () => {
        away.current = false;
        const to = here();
        // A line that was closed meanwhile stays closed.
        if (to && state.current.active && find(to.id)) goTo(to);
      },
      linkTo,
      offer: (list: { choices: readonly LinkChoice[]; ready: boolean } | null) => {
        offered.current = list;
      },
      record: (record: Extract<NoteBlock, { type: "record" }>["record"]) =>
        apply(insertObject(blocks(), place.current.id, { type: "record", record })),
      pictures: (added: readonly Added[]) =>
        apply(insertPictures(blocks(), place.current.id, added)),
      mark: (mark: "**" | "*") => {
        const { id } = place.current;
        if (id) words(id, (text, at) => toggleMark(text, at, mark));
      },
      link: () => {
        const { id } = place.current;
        if (id) words(id, addLink);
      },
      indent: (by: 1 | -1) => {
        const { id } = place.current;
        if (id) session.change({ blocks: indentBlock(blocks(), id, by) }, null, here());
      },
      todo: () => {
        const block = find(place.current.id);
        if (!block || !hasBlockText(block)) return;
        const shape: BlockShape = block.type === "todo" ? "text" : "todo";
        apply({ blocks: reshape(blocks(), block.id, shape), caret: here() });
      },
      /** A tap in the empty space under the page goes on writing at its end. */
      append: () => {
        const last = blocks().at(-1);
        if (last?.type === "text" && !last.text) return goTo({ id: last.id, at: 0 });
        const line = textBlock();
        // An empty line is not a change worth saving, but it has to exist to be written on.
        apply({ blocks: [...blocks(), line], caret: { id: line.id, at: 0 } });
      },
      /** Return in the title. */
      start: () => {
        const [first] = blocks();
        if (first && hasBlockText(first) && !first.text) return goTo({ id: first.id, at: 0 });
        const line = textBlock();
        apply({ blocks: [line, ...blocks()], caret: { id: line.id, at: 0 } });
      },
      picking: {
        copy: (ids: ReadonlySet<string>) =>
          copyText(markdown(blocks().filter(({ id }) => ids.has(id))).trimEnd()),
        move,
        remove: (ids: ReadonlySet<string>) => {
          remove(ids);
          stop();
          setPicked(null);
        },
        done: () => setPicked(null),
      },
      markdown: () => markdown(blocks()),
    };
  }, [session]);
  return { ...editor, active, leaving, caret, slash, linking, folded, picked };
}
export type Editor = ReturnType<typeof useEditor>;
