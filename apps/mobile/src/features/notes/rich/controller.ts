import {
  blockEnd,
  blocksToHtml,
  blocksToMarkdown,
  hasBlockText,
  htmlToBlocks,
  isSafeNoteHref,
  markdownToBlocks,
  mergeBlocks,
  type NoteBlock,
  type NoteRecord,
  type NoteRecordRef,
  newBlockId,
  normalizeBlocks,
  noteBlocksSchema,
  noteRecordHref,
  sameBlocks,
  shifted,
  writeInline,
} from "@personal-os/domain";
import { toggleMark } from "prosemirror-commands";
import { Fragment, type MarkType, type Node, Slice } from "prosemirror-model";
import {
  EditorState,
  NodeSelection,
  Plugin,
  PluginKey,
  Selection,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import { Decoration, DecorationSet, EditorView } from "prosemirror-view";
import { createListeners } from "../../../lib/listeners";
import { type AddChoice, findChoices } from "../add-menu";
import { indentWidth } from "../block-look";
import { copyText } from "../copy-text";
import {
  type BlockShape,
  type Change,
  duplicateBlocks,
  foldedBlocks,
  indentBlock,
  insertAfter,
  insertObject,
  insertPictures,
  joinBack,
  type LinkQuery,
  linkQuery,
  moveBlocks,
  placeBlocks,
  removeBlocks,
  reshape,
  type Selection as Span,
  shapeOf,
  showIn,
  slashQuery,
  split,
  textBlock,
  topmost,
  withHeld,
} from "../editing";
import { openLink } from "../inline-text";
import { lineActions, taskFrom } from "../line-actions";
import type { LinkChoice } from "../link-list";
import type { Added } from "../pictures";
import { keepPlace, readPlace } from "../places";
import { recordTitle } from "../record-title";
import type { NoteSession } from "../session";
import { isApple } from "../shortcuts";
import type { EditorNeeds } from "../use-editor";
import { formatTyped } from "./as-you-type";
import { blockFrom, blocksFrom, docOf, inlineContent, nodeIs, nodeOf } from "./convert";
import { lookKey, looks } from "./look";
import { isCode, isLine, isObject, schema } from "./schema";
import {
  bringTo,
  drawnOffset,
  fromPage,
  lineAt,
  lineOf,
  type Place,
  placeOf,
  selectionAt,
} from "./sync";
import { type Island, nodeViews } from "./views";

type Slash = { query: string; from: number; to: number; at: number };
/** An address being written for some words, or for the link the caret is in. */
export type Address = { from: number; to: number; href: string };
export type RichState = {
  active: string | null;
  slash: Slash | null;
  linking: LinkQuery | null;
  folded: ReadonlySet<string>;
  picked: ReadonlySet<string> | null;
  address: Address | null;
};

/** Blocks copied from one page to another, just as they are stored. */
const ownFormat = "application/x-nohmi-notes";
/** HTML worth turning into blocks. Code copied from an editor is only colored lines. */
const structured = /<(?:p|h[1-6]|ul|ol|li|table|blockquote|pre|a|b|i|strong|em)\b/i;
const hintKey = new PluginKey("hint");
const { marks } = schema;
const hints: Record<string, string> = {
  heading: "Heading",
  todo: "To-do",
  bullet: "List",
  number: "List",
  toggle: "Section",
  quote: "Quote",
};
export const firstHint = "Start writing, or type / to add something";
/** ⌘⌥ and a number turn a line into this. */
const numbered: readonly BlockShape[] = [
  "text",
  "heading1",
  "heading2",
  "heading3",
  "todo",
  "bullet",
  "number",
  "toggle",
  "code",
  "quote",
];

/**
 * The browser's editor for one page. The session holds the words; this draws them as they read,
 * turns typing into changes of the lines it touched, and does everything the keyboard asks.
 * Where the caret is, what is folded and what is selected live here.
 */
export class RichPage {
  view: EditorView | null = null;
  state: EditorState;
  needs: EditorNeeds;
  readonly islands = new Map<string, Island>();
  private islandList: readonly Island[] = [];
  private readonly islandListeners = createListeners();
  private readonly listeners = createListeners();
  private readonly mentions = new Set<() => void>();
  private shown: RichState;
  private readOnly = false;
  /** A menu or a sheet has the keyboard for a moment, so the open line stays open. */
  private away = false;
  private last: string | null = null;
  /** Where Escape closed the list of links, so writing on does not open it again. */
  private dismissed: string | null = null;
  private offered: { choices: readonly LinkChoice[]; ready: boolean } | null = null;
  /** Where a selection of whole lines began, and the end that moves. */
  private span: { anchor: string; head: string } | null = null;
  private records: ReadonlyMap<string, NoteRecord> | undefined;
  /** The page as it is drawn. The session may be ahead of it, while a word is being composed. */
  private written: readonly NoteBlock[] | null = null;

  constructor(
    readonly session: NoteSession,
    needs: EditorNeeds,
  ) {
    this.needs = needs;
    const folded = new Set(readPlace(session.id).folded);
    this.shown = {
      active: null,
      slash: null,
      linking: null,
      folded,
      picked: null,
      address: null,
    };
    this.state = EditorState.create({
      doc: docOf(session.read().blocks),
      plugins: [looks(folded), this.hints()],
    });
  }

  subscribe = this.listeners.subscribe;
  read = () => this.shown;
  subscribeIslands = this.islandListeners.subscribe;
  readIslands = () => this.islandList;
  private show(next: Partial<RichState>) {
    const keys = Object.keys(next) as (keyof RichState)[];
    if (keys.every((key) => next[key] === this.shown[key])) return;
    const { folded, picked } = this.shown;
    this.shown = { ...this.shown, ...next };
    if (folded !== this.shown.folded || picked !== this.shown.picked)
      this.dispatch(this.state.tr.setMeta(lookKey, this.shown.folded));
    this.listeners.notify();
  }

  // The page's words

  private stored = () => this.session.read().blocks;
  /** An empty page has the one empty line that is drawn. */
  private blocks = () => {
    const stored = this.stored();
    return stored.length ? stored : blocksFrom(this.state.doc);
  };
  private find = (id: string | null | undefined) => this.blocks().find((one) => one.id === id);
  private hidden = () => foldedBlocks(this.blocks(), this.shown.folded);
  private here = (): Place | null => placeOf(this.state.selection);
  private get line() {
    return lineOf(this.state.selection.$head);
  }
  /** The selected lines themselves, without what comes along inside them. */
  chosen(): string[] {
    if (!this.span) return this.touched();
    const { anchor, head } = this.span;
    const hidden = this.hidden();
    const ids = this.blocks().map(({ id }) => id);
    const [from, to] = [ids.indexOf(anchor), ids.indexOf(head)].sort((a, b) => a - b);
    return ids.slice(from, (to as number) + 1).filter((id) => !hidden.has(id));
  }
  /** The lines the selection touches, or the ones that are selected whole. */
  private touched(): string[] {
    if (this.shown.picked) return [...this.shown.picked];
    const { from, to } = this.state.selection;
    const ids: string[] = [];
    this.state.doc.forEach((node, pos) => {
      if (pos < to && pos + node.nodeSize > from) ids.push(node.attrs.id);
    });
    return ids;
  }

  /** Every change of the drawn page passes here, from typing and from the page itself. */
  dispatch = (tr: Transaction) => {
    const before = this.state;
    this.state = before.apply(tr);
    this.view?.updateState(this.state);
    if (tr.docChanged && this.shown.address) this.show({ address: this.follow(tr) });
    if (tr.docChanged && !tr.getMeta(fromPage)) this.wrote(before, tr.getMeta("step") === true);
    if (tr.docChanged || tr.selectionSet) this.moved();
  };
  /** Where the words being linked are now, or null when they are gone. */
  private follow({ mapping, doc }: Transaction): Address | null {
    const { address } = this.shown;
    if (!address) return null;
    const [start, end] = [mapping.mapResult(address.from, 1), mapping.mapResult(address.to, -1)];
    const [from, to] = [start.pos, Math.max(start.pos, end.pos)];
    const gone = address.from < address.to ? start.pos >= end.pos : start.deleted;
    if (
      gone ||
      !isLine(doc.resolve(from).parent) ||
      !doc.resolve(from).sameParent(doc.resolve(to))
    ) {
      this.away = false;
      return null;
    }
    return { ...address, from, to };
  }
  /** Sends what was typed to the session. A run of typing in one line is undone as one. */
  private wrote(before: EditorState, own: boolean) {
    const { doc } = this.state;
    const blocks = blocksFrom(doc);
    const fixed = normalizeBlocks(blocks);
    let step: string | null = null;
    if (!own && doc.childCount === before.doc.childCount) {
      const changed: number[] = [];
      for (let at = 0; at < doc.childCount; at += 1)
        if (doc.child(at) !== before.doc.child(at)) changed.push(at);
      const [only] = changed;
      if (
        changed.length === 1 &&
        doc.child(only as number).sameMarkup(before.doc.child(only as number))
      )
        step = blocks[only as number]?.id ?? null;
    }
    const tr = this.state.tr.setMeta(fromPage, true);
    let pos = 0;
    fixed.forEach((block, index) => {
      const node = doc.child(index);
      if (block !== blocks[index]) {
        tr.setNodeMarkup(pos, null, nodeOf(block).attrs);
        nodeIs(tr.doc.nodeAt(pos) as never, block);
      }
      pos += node.nodeSize;
    });
    const drawn = this.written;
    const stored = this.stored();
    this.written = fixed;
    // What came from elsewhere and is not drawn yet is kept beside what was typed.
    const all = drawn && drawn !== stored ? mergeBlocks(drawn, fixed, stored) : fixed;
    this.session.change({ blocks: all }, step, placeOf(before.selection));
    if (tr.docChanged) this.dispatch(tr);
  }
  /** Draws what the session holds now, and puts the caret at `to` when there is one. */
  private sync(to: Place | null = null) {
    const was = this.here();
    const tr = bringTo(this.state, this.stored()) ?? this.state.tr.setMeta(fromPage, true);
    const at = to ?? was;
    const selection = at && (to || tr.docChanged) && selectionAt(tr.doc, at);
    if (selection) tr.setSelection(selection);
    if (to) {
      this.open(to.id);
      tr.setStoredMarks(null).scrollIntoView();
    }
    this.dispatch(tr);
    if (to) this.focus();
  }
  private focus() {
    if (this.view && !this.view.hasFocus()) this.view.focus();
  }
  /** Opens the folded sections around a line the caret goes to. */
  private open(id: string) {
    if (!this.hidden().has(id)) return;
    const blocks = this.blocks();
    const at = blocks.findIndex((one) => one.id === id);
    const folded = new Set(
      [...this.shown.folded].filter((one) => {
        const holder = blocks.findIndex((block) => block.id === one);
        return !(holder < at && blockEnd(blocks, holder) > at);
      }),
    );
    this.show({ folded });
  }
  private onSession = () => {
    if (this.stored() === this.written) return;
    // A word being composed is finished first. What changed elsewhere is drawn right after.
    if (this.view?.composing) return;
    this.written = this.stored();
    this.sync();
  };
  /** A change of whole lines. `to` is where the caret goes, among the words as drawn. */
  private commit(blocks: NoteBlock[], to: Place | null, step: string | null = null) {
    const old = this.blocks();
    const changed =
      old.length !== blocks.length ||
      blocks.some((one, at) => one !== old[at] && !sameBlocks([one], [old[at] as NoteBlock]));
    if (changed) {
      this.written = blocks;
      this.session.change({ blocks }, step, this.here());
    }
    this.sync(to);
  }
  /** A change made by the shared editing rules, whose caret counts in Markdown. */
  private apply({ blocks, caret }: Change) {
    const block = blocks.find(({ id }) => id === caret?.id);
    this.commit(blocks, caret && { id: caret.id, at: drawnOffset(block, caret.at) });
  }

  // Where the person is

  private moved() {
    const { selection } = this.state;
    const focused = !!this.view?.hasFocus() || this.away;
    const line = this.line;
    if (focused && line) this.last = line.attrs.id;
    this.show({
      active: focused && !this.shown.picked && !this.readOnly ? (line?.attrs.id ?? null) : null,
    });
    if (!focused || !line || !isLine(line) || !selection.empty) {
      if (this.shown.slash || this.shown.linking) this.show({ slash: null, linking: null });
      return;
    }
    const at = selection.$head.parentOffset;
    const block = { ...textBlock(this.textOf(line)), id: line.attrs.id };
    const caret: Span = { start: at, end: at };
    const slash = this.typing ? slashQuery(block, caret) : null;
    const link = this.typing ? linkQuery(block, caret) : null;
    if (!link) this.dismissed = null;
    const { slash: oldSlash, linking: oldLink } = this.shown;
    this.show({
      slash:
        slash && findChoices(slash.query).length
          ? { ...slash, at: oldSlash?.query === slash.query ? oldSlash.at : 0 }
          : null,
      linking:
        link && this.dismissed !== `${block.id}:${link.from}`
          ? { ...link, at: oldLink?.query === link.query ? oldLink.at : 0 }
          : null,
    });
  }
  /** Lists open while something is typed, not when the caret only passes by a `/`. */
  private typing = false;
  /** The words of a line, with what each record in it is called. */
  private readonly saidIn = (node: Node, from = 0, to = node.content.size) =>
    node.textBetween(from, to, "\n", ({ type, attrs }) => {
      if (type !== schema.nodes.mention) return "";
      const record = this.records?.get(attrs.href);
      return (record?.state === "ok" && record.title.trim()) || attrs.href;
    });
  private readonly textOf = (line: NonNullable<ReturnType<typeof lineOf>>) =>
    line.textBetween(0, line.content.size, undefined, "\ufffc");

  private hints() {
    return new Plugin({
      key: hintKey,
      props: {
        decorations: (state) => {
          const { picked } = this.shown;
          const found: Decoration[] = [];
          const { doc, selection } = state;
          const only = doc.childCount === 1;
          const current = lineOf(selection.$head);
          doc.forEach((node, pos) => {
            if (picked?.has(node.attrs.id))
              found.push(Decoration.node(pos, pos + node.nodeSize, { "data-picked": "" }));
            if (node.content.size || !isLine(node) || this.readOnly) return;
            const hint =
              only && node.attrs.kind === "text"
                ? firstHint
                : node === current && this.shown.active === node.attrs.id
                  ? hints[node.attrs.kind]
                  : undefined;
            if (hint) found.push(Decoration.node(pos, pos + node.nodeSize, { "data-hint": hint }));
          });
          return DecorationSet.create(doc, found);
        },
      },
    });
  }

  // Life

  mount(place: HTMLElement) {
    const view = new EditorView(place, {
      state: this.state,
      dispatchTransaction: this.dispatch,
      editable: () => !this.readOnly,
      attributes: () => ({
        role: this.readOnly ? "document" : "textbox",
        "aria-multiline": "true",
        "aria-label": "Page",
        class: this.shown.picked ? "note-page note-picking" : "note-page",
        style: "white-space:pre-wrap",
      }),
      nodeViews: nodeViews({
        check: this.check,
        fold: this.fold,
        readOnly: () => this.readOnly,
        title: (href) => {
          const record = this.records?.get(href);
          return record?.state === "ok" ? record.title.trim() || "Untitled" : undefined;
        },
        islands: {
          add: (island) => {
            const old = this.islands.get(island.key);
            if (old?.block === island.block) return;
            this.islands.set(island.key, island);
            this.islandsChanged();
          },
          drop: (key) => {
            this.islands.delete(key);
            this.islandsChanged();
          },
        },
        mentions: this.mentions,
      }),
      // Clear of the header, and of the bar at the end of the window.
      scrollMargin: { top: 90, bottom: 110, left: 0, right: 0 },
      scrollThreshold: { top: 90, bottom: 110, left: 0, right: 0 },
      handleKeyDown: (_view, event) => this.key(event),
      handleTextInput: (_view, from, to, text) => this.typed(from, to, text),
      handlePaste: (_view, event) => this.pasted(event.clipboardData),
      handleDrop: (view, event, _slice, moved) => {
        if (moved) return false;
        const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (at)
          this.dispatch(this.state.tr.setSelection(Selection.near(this.state.doc.resolve(at.pos))));
        return this.pasted(event.dataTransfer);
      },
      handleDOMEvents: {
        focus: () => {
          this.away = false;
          this.typing = false;
          setTimeout(() => this.moved());
          return false;
        },
        blur: () => {
          // A menu may have the keyboard for a moment.
          setTimeout(() => {
            if (!this.view || this.away || this.view.hasFocus()) return;
            this.show({ active: null, slash: null, linking: null });
          }, 80);
          return false;
        },
        mousedown: (_view, event) => this.pressed(event),
        click: (_view, event) => this.clicked(event),
        copy: (_view, event) => this.copied(event, false),
        cut: (_view, event) => this.copied(event, true),
        compositionend: () => {
          setTimeout(this.onSession);
          return false;
        },
        // The Edit menu of a browser or of the Mac app.
        beforeinput: (_view, event) => {
          const { inputType } = event as InputEvent;
          const run = {
            historyUndo: () => this.undo("undo"),
            historyRedo: () => this.undo("redo"),
            formatBold: () => this.toggle(marks.bold),
            formatItalic: () => this.toggle(marks.italic),
            formatUnderline: () => this.toggle(marks.u),
          }[inputType];
          if (!run) return false;
          event.preventDefault();
          run();
          return true;
        },
      },
    });
    this.view = view;
    const leave = this.session.subscribe(this.onSession);
    this.onSession();
    // Asked for before there was a page to write on.
    if (this.wanted) this.sync(this.wanted);
    this.wanted = null;
    return () => {
      leave();
      this.view = null;
      view.destroy();
      keepPlace(this.session.id, {
        folded: [...this.shown.folded],
        at: this.last ?? readPlace(this.session.id).at,
      });
    };
  }
  private wanted: Place | null = null;
  private islandsChanged() {
    this.islandList = [...this.islands.values()];
    this.islandListeners.notify();
  }
  setReadOnly(readOnly: boolean) {
    if (readOnly === this.readOnly) return;
    this.readOnly = readOnly;
    this.view?.setProps({});
    for (const box of this.view?.dom.querySelectorAll("[role=checkbox]") ?? [])
      box.setAttribute("aria-disabled", String(readOnly));
  }
  setRecords(records: ReadonlyMap<string, NoteRecord> | undefined) {
    if (records === this.records) return;
    this.records = records;
    for (const draw of this.mentions) draw();
  }

  // Typing

  private typed(from: number, to: number, text: string) {
    if (this.shown.picked || this.state.selection instanceof NodeSelection) return true;
    this.typing = true;
    this.dispatch(this.state.tr.insertText(text, from, to).scrollIntoView());
    const format = formatTyped(this.state);
    if (format) this.dispatch(format.setMeta("step", true));
    return true;
  }
  private toggle(type: MarkType) {
    const { selection } = this.state;
    if (this.shown.picked) return;
    // Marks touch words, never the space beside them.
    if (!selection.empty && selection.$from.sameParent(selection.$to)) {
      const text = this.state.doc.textBetween(selection.from, selection.to, undefined, "\ufffc");
      const from = selection.from + (text.length - text.trimStart().length);
      const to = selection.to - (text.length - text.trimEnd().length);
      if (from < to && (from !== selection.from || to !== selection.to))
        this.dispatch(this.state.tr.setSelection(TextSelection.create(this.state.doc, from, to)));
    }
    toggleMark(type)(this.state, (tr) => this.dispatch(tr.setMeta("step", true)));
  }
  /** Takes the selected words out, across lines too, or the record, table or divider selected. */
  private clear() {
    const { selection } = this.state;
    if (selection instanceof NodeSelection) this.remove(new Set([selection.node.attrs.id]));
    else if (!selection.empty)
      this.dispatch(this.state.tr.deleteSelection().setMeta("step", true).scrollIntoView());
  }
  private enter() {
    const { selection } = this.state;
    if (selection instanceof NodeSelection)
      return this.apply(insertAfter(this.blocks(), selection.node.attrs.id, [textBlock()]));
    this.clear();
    const { $head } = this.state.selection;
    const line = $head.parent;
    if (isCode(line)) return this.dispatch(this.state.tr.insertText("\n").scrollIntoView());
    const at = $head.parentOffset;
    const source = (from: number, to: number) =>
      (blockFrom(line.copy(line.content.cut(from, to))) as { text: string }).text;
    const before = source(0, at);
    const { id } = line.attrs;
    const text = before + source(at, line.content.size);
    // Both halves are written on their own, so a mark that was cut in two is closed in each.
    const blocks = this.blocks().map((one) =>
      one.id === id ? ({ ...one, text } as NoteBlock) : one,
    );
    const span = { start: before.length, end: before.length };
    const folded = this.shown.folded.has(id);
    this.apply(split(blocks, id, span, folded));
  }
  private backspace() {
    const { selection } = this.state;
    if (selection.$head.parentOffset || !selection.$head.depth) return false;
    const line = selection.$head.parent;
    const { id } = line.attrs;
    const index = selection.$head.index(0);
    const above = index ? this.state.doc.child(index - 1) : null;
    if (isCode(line)) {
      if (!line.content.size) this.turn([id], "text");
      return true;
    }
    const change = joinBack(this.blocks(), id);
    if (!change) {
      // What is above holds no words. It is selected, and goes with the next press.
      if (above && isObject(above) && line.attrs.kind === "text")
        this.dispatch(
          this.state.tr.setSelection(
            NodeSelection.create(this.state.doc, selection.$head.before() - above.nodeSize),
          ),
        );
      return true;
    }
    const joins =
      above &&
      isLine(above) &&
      line.content.size > 0 &&
      change.blocks.length < this.blocks().length;
    if (!joins) this.apply(change);
    else {
      this.open(above.attrs.id);
      this.dispatch(
        this.state.tr.join(selection.$head.before()).setMeta("step", true).scrollIntoView(),
      );
    }
    return true;
  }
  private forward() {
    const { selection, doc } = this.state;
    const { $head } = selection;
    if (!$head.depth || $head.parentOffset < $head.parent.content.size) return false;
    const index = $head.index(0);
    const below = index + 1 < doc.childCount ? doc.child(index + 1) : null;
    if (!below || isCode($head.parent) || this.hidden().has(below.attrs.id)) return true;
    const at = $head.after();
    if (isLine(below)) this.dispatch(this.state.tr.join(at).setMeta("step", true));
    else if (blockFrom(below).type === "divider")
      this.dispatch(this.state.tr.delete(at, at + below.nodeSize).setMeta("step", true));
    else if (isObject(below))
      this.dispatch(this.state.tr.setSelection(NodeSelection.create(doc, at)));
    return true;
  }

  // Lines

  check = (id: string) => {
    if (this.readOnly) return;
    this.commit(
      this.blocks().map((one) =>
        one.id === id && one.type === "todo" ? { ...one, checked: !one.checked } : one,
      ),
      null,
    );
  };
  fold = (id: string) => {
    const folded = new Set(this.shown.folded);
    if (!folded.delete(id)) folded.add(id);
    this.show({ folded });
    // The caret can't stay in a line that is not drawn.
    const { $head } = this.state.selection;
    if ($head.depth && this.hidden().has($head.parent.attrs.id)) {
      const line = lineAt(this.state.doc, id);
      if (line)
        this.dispatch(
          this.state.tr.setSelection(Selection.near(this.state.doc.resolve(line.pos + 1), 1)),
        );
    }
  };
  /** Turns lines into another kind. Code shows every character, so its words are written plain. */
  turn(ids: readonly string[], shape: BlockShape) {
    const all = new Set(ids);
    let blocks = this.blocks().map((one) => {
      if (!all.has(one.id) || !hasBlockText(one) || (one.type === "code") === (shape === "code"))
        return one;
      const text =
        one.type === "code"
          ? writeInline(one.text ? [{ text: one.text }] : [])
          : this.saidIn(nodeOf(one));
      return { ...one, text };
    });
    for (const id of ids) blocks = reshape(blocks, id, shape);
    this.commit(blocks, this.shown.picked ? null : this.here());
  }
  private indent(ids: readonly string[], by: 1 | -1) {
    let blocks = this.blocks();
    for (const id of topmost(blocks, new Set(ids))) blocks = indentBlock(blocks, id, by);
    this.commit(blocks, null);
  }
  private move(ids: ReadonlySet<string>, by: 1 | -1) {
    this.commit(moveBlocks(this.blocks(), ids, by), null);
    this.view?.dispatch(this.state.tr.scrollIntoView());
  }
  /** Drops lines in front of another one, or at the end of the page. */
  place(ids: ReadonlySet<string>, before: string | null) {
    this.commit(placeBlocks(this.blocks(), ids, before), null);
  }
  duplicate(ids: ReadonlySet<string>) {
    const was = this.here();
    const all = [...withHeld(this.blocks(), ids)];
    const { blocks, made } = duplicateBlocks(this.blocks(), ids);
    const at = was ? all.indexOf(was.id) : -1;
    const to = this.blocks()
      .filter(({ id }) => all.includes(id))
      .findIndex(({ id }) => id === was?.id);
    this.commit(
      blocks,
      at >= 0 && was && !this.shown.picked ? { ...was, id: made[to] as string } : null,
    );
    if (this.shown.picked) this.pickAll(made);
  }
  remove(ids: ReadonlySet<string>) {
    const focused = !!this.view?.hasFocus() || this.away;
    const change = removeBlocks(this.blocks(), ids);
    this.span = null;
    this.show({ picked: null });
    if (focused && change.caret) this.apply(change);
    else this.commit(change.blocks, null);
  }

  // Whole lines selected

  pick(anchor: string, head = anchor) {
    const blocks = this.blocks();
    const [from, to] = [anchor, head]
      .map((id) => blocks.findIndex((one) => one.id === id))
      .sort((a, b) => a - b) as [number, number];
    if (from < 0) return;
    this.span = { anchor, head };
    const ids = blocks.slice(from, to + 1).map(({ id }) => id);
    this.show({
      picked: withHeld(blocks, new Set(ids)),
      active: null,
      slash: null,
      linking: null,
      address: null,
    });
    this.focus();
  }
  private pickAll(ids: readonly string[]) {
    if (ids.length) this.pick(ids[0] as string, ids.at(-1));
  }
  private unpick(to: string | null = null) {
    const id = to ?? this.span?.head ?? null;
    this.span = null;
    this.show({ picked: null });
    const block = this.find(id);
    if (id && block)
      this.sync({ id, at: hasBlockText(block) ? drawnOffset(block, block.text.length) : 0 });
  }
  /** The next line that is drawn, for the arrow keys. */
  private next(id: string, by: 1 | -1) {
    const hidden = this.hidden();
    const blocks = this.blocks();
    for (let at = blocks.findIndex((one) => one.id === id) + by; blocks[at]; at += by) {
      const block = blocks[at] as NoteBlock;
      if (!hidden.has(block.id)) return block.id;
    }
    return id;
  }
  private pickedKey(picked: ReadonlySet<string>, event: KeyboardEvent, command: boolean) {
    const { key, shiftKey, altKey } = event;
    const { anchor, head } = this.span ?? { anchor: "", head: "" };
    const by = key === "ArrowUp" ? -1 : key === "ArrowDown" ? 1 : 0;
    if (command) {
      if (key.toLowerCase() === "a") this.pickAll(this.blocks().map(({ id }) => id));
      else if (key === "Backspace" || key === "Delete") this.remove(picked);
      else if (key !== "Enter") return this.shared(event);
      return true;
    }
    if (by && altKey) this.move(picked, by);
    else if (by && shiftKey) this.pick(anchor, this.next(head, by));
    else if (by) {
      const ids = this.blocks().flatMap(({ id }) => (picked.has(id) ? [id] : []));
      this.pick(this.next((by < 0 ? ids[0] : ids.at(-1)) as string, by));
    } else if (key === "Tab") this.indent([...picked], shiftKey ? -1 : 1);
    else if (key === "Backspace" || key === "Delete") this.remove(picked);
    else if (key === "Enter") this.unpick();
    else if (key === "Escape") this.stop();
    else return key.length === 1;
    if (by) this.scrollTo(this.span?.head);
    return true;
  }
  private scrollTo(id: string | undefined) {
    const line = lineAt(this.state.doc, id);
    const dom = line && this.view?.nodeDOM(line.pos);
    (dom as HTMLElement | null)?.scrollIntoView?.({ block: "nearest" });
  }

  // Keys

  private key(event: KeyboardEvent): boolean {
    // While an input method is choosing a character, its keys are its own.
    if (event.isComposing || event.keyCode === 229) return false;
    const { key, shiftKey: shift } = event;
    // On many keyboards AltGr writes brackets, and Windows says it is Ctrl and Alt.
    const writes = event.getModifierState("AltGraph");
    const alt = event.altKey && !writes;
    const command = !writes && (isApple() ? event.metaKey : event.ctrlKey);
    const { picked, slash, linking } = this.shown;
    if (this.readOnly) return false;
    if (picked) return this.pickedKey(picked, event, command);
    if (slash && this.slashKey(slash, key)) return true;
    if (linking && !command && this.linkKey(linking, key)) return true;
    const { selection } = this.state;
    if ((key === "Backspace" || key === "Delete") && !selection.empty) {
      this.clear();
      return true;
    }
    if (command) return this.commandKey(event) || this.shared(event);
    if (alt && key === "Enter" && this.openHere()) return true;
    if (alt && (key === "ArrowUp" || key === "ArrowDown")) {
      this.move(new Set(this.touched()), key === "ArrowUp" ? -1 : 1);
      return true;
    }
    if (key === "Tab") {
      if (this.line && isCode(this.line) && selection.$from.sameParent(selection.$to))
        this.codeTab(shift);
      else this.indent(this.touched(), shift ? -1 : 1);
      return true;
    }
    if (key === "Enter") {
      if (shift && this.line && !isObject(this.line))
        this.dispatch(this.state.tr.insertText("\n").scrollIntoView());
      else this.enter();
      return true;
    }
    if (key === "Backspace") return this.backspace();
    if (key === "Delete") return this.forward();
    if (key === "Escape") {
      const ids = this.touched();
      this.pickAll(ids);
      return true;
    }
    if (key === "ArrowRight" && !shift && !alt) return this.leaveCode();
    if (key === "ArrowDown" && !shift && this.line && isCode(this.line)) {
      const { $head } = selection;
      const end = $head.index(0) === this.state.doc.childCount - 1;
      // Below the last code there has to be somewhere to go on writing.
      if (!end || $head.parentOffset < $head.parent.content.size) return false;
      this.apply(insertAfter(this.blocks(), $head.parent.attrs.id, [textBlock()]));
      return true;
    }
    return false;
  }
  /** Moves the selected lines of code in or out. With only a caret, two spaces go where it is. */
  private codeTab(out: boolean) {
    const { selection, tr } = this.state;
    const { $from, $to, empty } = selection;
    if (empty && !out) return this.dispatch(tr.insertText("  "));
    const text = $from.parent.textContent;
    const start = $from.start();
    const first = text.lastIndexOf("\n", $from.parentOffset - 1) + 1;
    // A selection that ends at the start of a line leaves that line alone.
    const last = empty ? $to.parentOffset : $to.parentOffset - 1;
    for (let at = first; at <= Math.max(first, last); ) {
      const pos = tr.mapping.map(start + at);
      const spaces = /^(?: {1,2}|\t)/.exec(text.slice(at))?.[0].length ?? 0;
      if (!out) tr.insertText("  ", pos);
      else if (spaces) tr.delete(pos, pos + spaces);
      const next = text.indexOf("\n", at);
      if (next < 0) break;
      at = next + 1;
    }
    if (tr.docChanged) this.dispatch(tr.setMeta("step", true));
  }
  /** Opens the link the caret is in, as a click does. */
  private openHere() {
    const { $head } = this.state.selection;
    const near = [$head.nodeAfter, $head.nodeBefore];
    const href = near
      .map((node) =>
        node?.type === schema.nodes.mention
          ? node.attrs.href
          : node && marks.link.isInSet(node.marks)?.attrs.href,
      )
      .find(Boolean);
    if (href) openLink(href);
    return !!href;
  }
  /** At the end of a line that ends in code, Right goes on in plain words. */
  private leaveCode() {
    const { selection, storedMarks } = this.state;
    const { $head } = selection;
    if (!selection.empty || $head.parentOffset < $head.parent.content.size) return false;
    const code = marks.code.isInSet(storedMarks ?? $head.marks());
    if (!code) return false;
    this.dispatch(this.state.tr.setStoredMarks(code.removeFromSet($head.marks())));
    return true;
  }
  private commandKey(event: KeyboardEvent) {
    const { shiftKey: shift, altKey: alt } = event;
    const key = event.key.toLowerCase();
    if (alt) return false;
    const mark = shift
      ? { s: marks.strike, h: marks.mark }[key]
      : { b: marks.bold, i: marks.italic, e: marks.code, u: marks.u }[key];
    if (mark) this.toggle(mark);
    else if (key === "k" && !shift) {
      // With nothing selected it goes to a page instead.
      if (this.state.selection.empty) return false;
      this.askAddress();
    } else if (key === "a" && !shift) {
      const { $from, $to, from, to } = this.state.selection;
      const line = $from.depth ? $from.parent : null;
      if (line?.content.size && $from.sameParent($to) && to - from < line.content.size)
        this.dispatch(
          this.state.tr.setSelection(
            TextSelection.create(this.state.doc, $from.start(), $from.end()),
          ),
        );
      else this.pickAll(this.blocks().map(({ id }) => id));
    } else if (key === "enter") {
      const block = this.find(this.line?.attrs.id);
      if (block?.type === "todo") this.check(block.id);
      else if (block)
        this.apply(insertAfter(this.blocks(), block.id, [textBlock("", block.indent)]));
    } else return false;
    return true;
  }
  /** What works on the line with the caret and on selected lines alike. */
  private shared(event: KeyboardEvent) {
    const { shiftKey: shift, altKey: alt, code } = event;
    const key = event.key.toLowerCase();
    const digit = /^Digit(\d)$/.exec(code)?.[1];
    if (alt && digit) this.turn(this.chosen(), numbered[Number(digit)] as BlockShape);
    else if (alt) return false;
    else if (key === "z") this.undo(shift ? "redo" : "undo");
    else if (key === "y" && !shift) this.undo("redo");
    else if (key === "d" && shift) this.duplicate(new Set(this.touched()));
    else return false;
    return true;
  }
  undo = (by: "undo" | "redo") => {
    const to = this.session[by]() as Place | null;
    this.written = this.stored();
    this.sync(to && this.find(to.id) ? to : null);
  };

  // The mouse

  private pressed(event: MouseEvent) {
    this.typing = false;
    this.show({ slash: null, linking: null, address: null });
    const { picked } = this.shown;
    const over = event.target as HTMLElement;
    // This asks for the link beside this page, so the line it is on stays as it is.
    if ((event.metaKey || event.ctrlKey) && over.closest?.("a")) {
      event.preventDefault();
      return true;
    }
    const id = over.closest?.<HTMLElement>("[data-block]")?.dataset.block;
    if (!picked) return false;
    if (event.shiftKey && id && this.span) {
      event.preventDefault();
      this.pick(this.span.anchor, id);
      return true;
    }
    this.span = null;
    this.show({ picked: null });
    return false;
  }
  private clicked(event: MouseEvent) {
    const link = (event.target as HTMLElement).closest?.("a");
    if (!link || !this.view?.dom.contains(link) || link.closest(".note-object")) return false;
    event.preventDefault();
    // Dragging over a link selects its words.
    const beside = event.metaKey || event.ctrlKey;
    const { selection } = this.state;
    if (beside || selection.empty || selection instanceof NodeSelection)
      openLink(link.getAttribute("href") ?? "", beside);
    return true;
  }

  // Copy and paste

  private markdown = (blocks: readonly NoteBlock[]) =>
    blocksToMarkdown(blocks, { title: recordTitle(this.records) });
  private copied(event: ClipboardEvent, cut: boolean) {
    const { clipboardData } = event;
    const { picked } = this.shown;
    const { selection, doc } = this.state;
    if ((event.target as HTMLElement).closest?.("input, textarea")) return false;
    if (!clipboardData || (!picked && selection.empty)) return false;
    const whole = !!picked || !selection.$from.sameParent(selection.$to) || !selection.$from.depth;
    let blocks = picked
      ? this.blocks().filter(({ id }) => picked.has(id))
      : blocksFrom(doc.cut(selection.from, selection.to));
    const [first] = blocks;
    // Part of a line is only its words, also when the line is code.
    if (!whole && first && hasBlockText(first)) {
      const { text } = first;
      if (first.type !== "code") blocks = [textBlock(text)];
      else if (text.length < selection.$from.parent.content.size)
        blocks = [textBlock(writeInline([{ text }]))];
    }
    event.preventDefault();
    clipboardData.setData(ownFormat, JSON.stringify(blocks));
    clipboardData.setData("text/html", blocksToHtml(blocks, { title: recordTitle(this.records) }));
    clipboardData.setData(
      "text/plain",
      whole ? this.markdown(blocks).trimEnd() : this.saidIn(doc, selection.from, selection.to),
    );
    if (!cut || this.readOnly) return true;
    if (picked) this.remove(picked);
    else this.dispatch(this.state.tr.deleteSelection().setMeta("step", true).scrollIntoView());
    return true;
  }
  private pasted(copied: DataTransfer | null) {
    if (!copied || this.readOnly) return false;
    const text = copied.getData("text/plain").replace(/\r\n?/g, "\n");
    const { selection } = this.state;
    const picked = this.shown.picked;
    const inOne = !picked && !!selection.$from.depth && selection.$from.sameParent(selection.$to);
    if (inOne && isCode(selection.$from.parent)) {
      this.dispatch(this.state.tr.insertText(text).setMeta("step", true).scrollIntoView());
      return true;
    }
    const address = text.trim();
    if (inOne && !selection.empty && !/\s/.test(address) && isSafeNoteHref(address)) {
      this.link(selection.from, selection.to, address);
      return true;
    }
    // Words copied from another app can bring a picture of themselves. The words are what is meant.
    const pictures = text.trim()
      ? []
      : [...copied.files].filter(({ type }) => type.startsWith("image/"));
    if (pictures.length) {
      this.needs.onPictures(pictures);
      return true;
    }
    const found = this.blocksIn(copied, text);
    if (!found.length) return true;
    if (picked) {
      const last = this.blocks().findLast(({ id }) => picked.has(id));
      this.span = null;
      this.show({ picked: null });
      this.apply(insertAfter(this.blocks(), last?.id ?? null, found));
    } else this.insert(found);
    return true;
  }
  private blocksIn(copied: DataTransfer, text: string): NoteBlock[] {
    const fresh = (blocks: readonly NoteBlock[]) =>
      blocks.map((block) => ({ ...block, id: newBlockId() }));
    try {
      const own = noteBlocksSchema.safeParse(JSON.parse(copied.getData(ownFormat)));
      if (own.success) return fresh(own.data);
    } catch {
      // Copied from somewhere else.
    }
    const html = copied.getData("text/html");
    const read = structured.test(html) ? htmlToBlocks(html) : [];
    return read.length
      ? read
      : text.trim()
        ? markdownToBlocks(text)
        : text
          ? [textBlock(text)]
          : [];
  }
  /** Puts blocks where the caret is. One line joins the words around it; more become lines. */
  private insert(added: readonly NoteBlock[]) {
    if (this.state.selection instanceof NodeSelection)
      return this.apply(insertAfter(this.blocks(), this.state.selection.node.attrs.id, added));
    const { tr } = this.state;
    if (!tr.selection.empty) tr.deleteSelection();
    const { $head } = tr.selection;
    const line = $head.parent;
    const [first] = added;
    tr.setMeta("step", true);
    if (added.length === 1 && first?.type === "text") {
      const content = inlineContent(first.text);
      tr.replaceSelection(new Slice(content, 0, 0)).scrollIntoView();
      tr.setSelection(TextSelection.create(tr.doc, $head.pos + content.size));
      return this.dispatch(tr);
    }
    const before = line.content.cut(0, $head.parentOffset);
    const after = line.content.cut($head.parentOffset);
    const lines = shifted(added, line.attrs.indent).map(nodeOf);
    // The words before the caret keep their line, and a pasted first line continues them.
    if (before.size) {
      const joins = first?.type === "text" && lines.shift();
      lines.unshift(line.copy(joins ? before.append(joins.content) : before));
    } else if (lines[0]) {
      const [top] = lines;
      lines[0] = top.type.create({ ...top.attrs, id: line.attrs.id }, top.content);
    }
    const last = lines.at(-1);
    let ends = last?.content.size ?? 0;
    if (after.size && last && isLine(last))
      lines[lines.length - 1] = last.copy(last.content.append(after));
    else if (after.size) {
      ends = 0;
      lines.push(nodeOf(textBlock("", line.attrs.indent)).copy(after));
    }
    const from = $head.before();
    tr.replaceWith(from, $head.after(), Fragment.fromArray(lines));
    const end = lines.at(-1);
    const start = from + lines.slice(0, -1).reduce((size, one) => size + one.nodeSize, 0);
    tr.setSelection(
      end && isObject(end)
        ? NodeSelection.create(tr.doc, start)
        : TextSelection.create(tr.doc, start + 1 + ends),
    );
    this.dispatch(tr.scrollIntoView());
  }

  // Places on screen, counted from the corner of `root`

  placeAt(pos: number, root: HTMLElement) {
    if (!this.view) return null;
    const at = this.view.coordsAtPos(pos);
    const corner = (root.offsetParent ?? root).getBoundingClientRect();
    // Kept inside the page's column.
    const left = Math.max(0, Math.min(at.left - corner.left, corner.width - 320));
    return { left, top: at.bottom - corner.top + 6 };
  }
  placeUnder = (offset: number, root: HTMLElement) =>
    this.placeAt(this.state.selection.$head.start() + offset, root);
  private *drawn() {
    if (!this.view) return;
    for (const dom of this.view.dom.children) {
      const { block } = (dom as HTMLElement).dataset;
      if (block && !(dom as HTMLElement).hasAttribute("data-hidden"))
        yield { id: block, dom: dom as HTMLElement, rect: dom.getBoundingClientRect() };
    }
  }
  /** The line at this height, and where its grip goes. */
  lineUnder(y: number, root: HTMLElement) {
    const corner = root.getBoundingClientRect();
    for (const { id, dom, rect } of this.drawn()) {
      if (y < rect.top || y > rect.bottom) continue;
      const style = getComputedStyle(dom);
      const above = Number.parseFloat(style.paddingTop) || 0;
      const text = dom.querySelector(".note-words");
      const height = dom.classList.contains("note-object")
        ? 44
        : Number.parseFloat(text ? getComputedStyle(text).lineHeight : "") || 27;
      return {
        id,
        top: rect.top - corner.top + above,
        left: rect.left - corner.left - 2,
        height: Math.min(height, rect.height),
      };
    }
    return null;
  }
  /** The gap between two lines nearest this height, where dragged lines would go. */
  gapAt(y: number, root: HTMLElement, ids: ReadonlySet<string>) {
    const corner = root.getBoundingClientRect();
    const moving = withHeld(this.blocks(), ids);
    let last: { bottom: number } | null = null;
    for (const { id, rect } of this.drawn()) {
      if (!moving.has(id) && y < rect.top + rect.height / 2)
        return {
          before: id as string | null,
          top: rect.top - corner.top,
          left: (this.find(id)?.indent ?? 0) * indentWidth,
        };
      last = rect;
    }
    return last && { before: null, top: last.bottom - corner.top, left: 0 };
  }
  scrollBy(by: number) {
    let one = this.view?.dom.parentElement;
    while (one && one.scrollHeight <= one.clientHeight + 1) one = one.parentElement;
    one?.scrollBy(0, by);
  }

  // Links

  private askAddress() {
    const { selection } = this.state;
    const { $from } = selection;
    if (!$from.depth || !isLine($from.parent) || !$from.sameParent(selection.$to)) return;
    let { from, to } = selection;
    let href = "";
    // Anywhere in a link, the whole link is meant.
    $from.parent.forEach((node, offset) => {
      const start = $from.start() + offset;
      const link = marks.link.isInSet(node.marks);
      if (link && start <= from && start + node.nodeSize >= to && !href) {
        href = link.attrs.href;
        from = start;
        to = start + node.nodeSize;
      }
    });
    this.away = true;
    this.show({ address: { from, to, href } });
  }
  /**
   * The address that was written, or null when it was left as it was. Empty takes a link off. False
   * when it is not an address nohmi opens, and then the field stays.
   */
  setAddress = (written: string | null): boolean => {
    const { address } = this.shown;
    if (!address) return true;
    const typed = written?.trim() ?? "";
    // `localhost:3000` has a port, not a scheme.
    const href = !typed || /^[a-z][a-z+.-]*:(?!\d)/i.test(typed) ? typed : `https://${typed}`;
    if (href && !isSafeNoteHref(href)) return false;
    this.show({ address: null });
    if (written !== null) this.link(address.from, address.to, href);
    this.away = false;
    this.focus();
    return true;
  };
  private link(from: number, to: number, address: string) {
    // A bracket in the address would end the link early.
    const href = address.replaceAll("(", "%28").replaceAll(")", "%29");
    const { tr } = this.state;
    const mark = marks.link.create({ href });
    if (from === to && href) tr.insertText(href, from).addMark(from, from + href.length, mark);
    else {
      tr.removeMark(from, to, marks.link);
      if (href) tr.addMark(from, to, mark);
      tr.setSelection(TextSelection.create(tr.doc, to));
    }
    this.dispatch(tr.setMeta("step", true));
  }
  private slashKey(open: Slash, key: string) {
    const found = findChoices(open.query);
    const by = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
    if (key === "Escape") this.show({ slash: null });
    else if (!found.length) return false;
    else if (by)
      this.show({ slash: { ...open, at: (open.at + by + found.length) % found.length } });
    else if (key === "Enter" || key === "Tab") this.add(found[open.at] ?? (found[0] as AddChoice));
    else return false;
    return true;
  }
  private linkKey(open: LinkQuery, key: string) {
    const { choices = [], ready = false } = this.offered ?? {};
    const by = key === "ArrowDown" ? 1 : key === "ArrowUp" ? -1 : 0;
    if (key === "Escape") {
      this.dismissed = `${this.line?.attrs.id}:${open.from}`;
      this.show({ linking: null });
    } else if (by && choices.length)
      this.show({ linking: { ...open, at: (open.at + by + choices.length) % choices.length } });
    else if (key === "Enter" || key === "Tab") {
      const choice = choices[open.at % Math.max(1, choices.length)];
      if (choice) void this.linkTo(choice);
      // The page being asked for may still be on its way.
      else return open.by === "[[" && !!open.query.trim() && !ready;
    } else return false;
    return true;
  }
  linkTo = async (choice: LinkChoice) => {
    const { linking: open } = this.shown;
    const line = this.line;
    if (!open || !line) return;
    const { id } = line.attrs;
    const typed = this.textOf(line).slice(open.from, open.to);
    // Writing goes on while a page is being made, without asking for another.
    this.dismissed = `${id}:${open.from}`;
    this.show({ linking: null });
    const title = choice.record ? choice.label : open.query.trim();
    const record = choice.record ?? (await this.needs.onLinkedPage(title));
    const now = lineAt(this.state.doc, id);
    if (!record || !now || !isLine(now.node)) return;
    // Words written while the page was being made stay where they are.
    const text = this.textOf(now.node);
    const from = text.startsWith(typed, open.from) ? open.from : text.indexOf(typed);
    if (from < 0) return;
    let to = from + typed.length;
    if (open.by === "[[" && text.startsWith("]]", to)) to += 2;
    const start = now.pos + 1;
    const { tr } = this.state;
    tr.replaceWith(start + from, start + to, [
      schema.text(title, [marks.link.create({ href: noteRecordHref(record) })]),
      ...(/^\s/.test(text.slice(to)) ? [] : [schema.text(" ")]),
    ]);
    this.dismissed = null;
    this.typing = false;
    this.dispatch(tr.setMeta("step", true).setStoredMarks(null));
  };

  // What the page's bars, lists and menus ask for

  add = (choice: AddChoice) => {
    const { slash } = this.shown;
    const line = this.line;
    const id: string | null = line?.attrs.id ?? null;
    if (slash && line) {
      const start = this.state.selection.$head.start();
      this.typing = false;
      this.dispatch(
        this.state.tr.delete(start + slash.from, start + slash.to).setMeta("step", true),
      );
      this.show({ slash: null });
    }
    const block = this.find(id);
    if ("record" in choice) return this.needs.onRecord(choice.record);
    if ("shape" in choice) {
      if (block && hasBlockText(block)) {
        this.turn(this.chosen(), choice.shape);
        return this.focus();
      }
      const next = insertAfter(this.blocks(), id, [textBlock()]);
      const to = next.caret?.id as string;
      return this.apply({
        blocks: reshape(next.blocks, to, choice.shape),
        caret: { id: to, at: 0 },
      });
    }
    if (choice.object === "newPage") return this.needs.onNewPage();
    if (choice.object === "picture") return this.needs.onPictures();
    const rows = [
      ["", ""],
      ["", ""],
    ];
    this.apply(
      insertObject(
        this.blocks(),
        id,
        choice.object === "table" ? { type: "table", rows } : { type: "divider" },
      ),
    );
  };
  menu = (block: NoteBlock) =>
    lineActions(block, {
      blocks: this.blocks,
      change: (blocks) => this.commit(blocks, null),
      task: (title) => this.needs.onTask(title),
      copy: (id) => {
        const ids = withHeld(this.blocks(), new Set([id]));
        copyText(this.markdown(this.blocks().filter((one) => ids.has(one.id))).trimEnd());
      },
      move: (id, by) => this.move(new Set([id]), by),
      select: (id) => this.pick(id),
      remove: (id) => this.remove(new Set([id])),
    });
  task = (id: string) =>
    taskFrom(
      {
        blocks: this.blocks,
        change: (blocks) => this.commit(blocks, null),
        task: (title) => this.needs.onTask(title),
      },
      id,
    );
  stop = () => {
    this.away = false;
    this.span = null;
    this.show({ active: null, slash: null, linking: null, picked: null, address: null });
    this.view?.dom.blur();
  };
  hold = () => {
    this.away = true;
  };
  release = () => {
    this.away = false;
    // A line that was closed meanwhile stays closed.
    if (this.shown.active || this.shown.picked) this.focus();
  };
  offer = (list: { choices: readonly LinkChoice[]; ready: boolean } | null) => {
    this.offered = list;
  };
  record = (record: NoteRecordRef) =>
    this.apply(insertObject(this.blocks(), this.last, { type: "record", record }));
  pictures = (added: readonly Added[]) =>
    this.apply(insertPictures(this.blocks(), this.last, added));
  mark = (mark: "**" | "*") => {
    this.toggle(mark === "**" ? marks.bold : marks.italic);
    this.focus();
  };
  address = () => this.askAddress();
  shift = (by: 1 | -1) => this.indent(this.touched(), by);
  todo = () => {
    const block = this.find(this.line?.attrs.id);
    if (!block || !hasBlockText(block)) return;
    this.turn(this.chosen(), shapeOf(block) === "todo" ? "text" : "todo");
  };
  private go(to: Place) {
    if (this.view) this.sync(to);
    else this.wanted = to;
  }
  /** A tap in the empty space under the page goes on writing at its end. */
  append = () => {
    this.span = null;
    this.show({ picked: null });
    const last = this.blocks().at(-1);
    if (last?.type === "text" && !last.text) return this.go({ id: last.id, at: 0 });
    const line = textBlock();
    // An empty line is not a change worth saving, but it has to exist to be written on.
    this.session.change({ blocks: normalizeBlocks([...this.blocks(), line]) }, null, this.here());
    this.go({ id: line.id, at: 0 });
  };
  /** Return in the title. */
  start = () => {
    const [first] = this.blocks();
    if (first && hasBlockText(first) && !first.text) return this.go({ id: first.id, at: 0 });
    const line = textBlock();
    this.session.change({ blocks: normalizeBlocks([line, ...this.blocks()]) }, null, this.here());
    this.go({ id: line.id, at: 0 });
  };
  setLanguage = (id: string, language: string) =>
    this.commit(
      this.blocks().map((one) =>
        one.id === id && one.type === "code" ? { ...one, language } : one,
      ),
      null,
    );
  setRows = (id: string, rows: string[][]) =>
    this.commit(
      this.blocks().map((one) => (one.id === id && one.type === "table" ? { ...one, rows } : one)),
      null,
      `table:${id}`,
    );
  setCaption = (id: string, caption: string) =>
    this.commit(
      this.blocks().map((one) =>
        one.id === id && one.type === "image" ? { ...one, caption } : one,
      ),
      null,
      `caption:${id}`,
    );
  /** Shows a collection's pages here, in one of its views, or null for one row. */
  setShow = (id: string, view: string | null) => this.commit(showIn(this.blocks(), id, view), null);
  picking = {
    copy: (ids: ReadonlySet<string>) =>
      copyText(this.markdown(this.blocks().filter(({ id }) => ids.has(id))).trimEnd()),
    move: (ids: ReadonlySet<string>, by: 1 | -1) => this.move(ids, by),
    remove: (ids: ReadonlySet<string>) => this.remove(ids),
    done: () => this.stop(),
  };
  wholeMarkdown = () => this.markdown(this.blocks());
}
