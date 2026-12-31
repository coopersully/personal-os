import { ApiClientError, type PersonalOsApiClient } from "@personal-os/api-client";
import {
  type CreateNoteInput,
  hasBlockText,
  mergeBlocks,
  mergeTitle,
  type Note,
  type NoteBlock,
  sameBlocks,
} from "@personal-os/domain";
import type { Caret, Change } from "./editing";

type Words = { title: string; blocks: NoteBlock[] };
/** The page both this device and the server last agreed on. */
type Base = Words & { revision: number };
/** How a page that is not on the server yet will be made. */
export type NewPage = Pick<
  CreateNoteInput,
  "parentId" | "kind" | "properties" | "icon" | "color" | "day" | "private"
>;
export type StoredDraft = Words & { id: string; base: Base | null; start?: NewPage };

export type SaveState =
  /** Everything is on the server, or on its way within a moment. */
  | "saved"
  /** The server could not be reached. The words are on this device and are sent again. */
  | "waiting"
  /** The page is in Trash or deleted somewhere else. */
  | "gone"
  /** The server refused the words themselves. `problem` says why. */
  | "refused";

export type SessionSnapshot = Words & {
  /** The page as the server last sent it, or null before it exists there. */
  note: Note | null;
  state: SaveState;
  problem: string | null;
  canUndo: boolean;
  canRedo: boolean;
};

type Step = Words & { caret: Caret | null };
type Api = Pick<PersonalOsApiClient, "createNote" | "getNote" | "saveNote">;
export type DraftStore = {
  write: (draft: StoredDraft) => boolean;
  forget: (id: string) => void;
};

/** How long typing pauses before it is saved, and the longest it goes on without. */
export const saveAfterMs = 700;
const saveWithinMs = 4_000;
const keepAfterMs = 250;
const retryMs = [2_000, 5_000, 15_000, 60_000];
/** Typing in one block within this long is undone together. */
const stepMs = 1_200;
const stepsKept = 200;

/** An empty line says nothing. A page of them is not worth making. */
export const isBlank = (blocks: readonly NoteBlock[]) =>
  blocks.every((block) => hasBlockText(block) && !block.text.trim());
const sameWords = (a: Words, b: Words) => a.title === b.title && a.blocks === b.blocks;
/** Whether a saved page holds exactly these words. */
const sameText = (words: Words, note: Note) =>
  words.title.trim() === note.title && sameBlocks(words.blocks, note.blocks);
const status = (error: unknown) => (error instanceof ApiClientError ? error.status : 0);

/**
 * One open page: what the person sees, what the server has, and the way between them. Every change
 * lands here first and is sent a moment later. When another device or an agent changed the page
 * meanwhile, both edits are joined, so nobody's words are lost.
 */
export class NoteSession {
  readonly id: string;
  private readonly listeners = new Set<() => void>();
  private words: Words;
  private base: Base | null;
  private start: NewPage | null;
  /**
   * What a new page opened with, such as the event it is about or a day’s date. Alone it is not
   * worth making, and it is what both sides started from when another device made the page first.
   */
  private readonly given: Base;
  private note: Note | null = null;
  private state: SaveState = "saved";
  private problem: string | null = null;
  private undone: Step[] = [];
  private done: Step[] = [];
  private lastStep: { key: string; at: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private keeper: ReturnType<typeof setTimeout> | null = null;
  private dirtySince: number | null = null;
  private failures = 0;
  private stopped = false;
  private sending: Promise<boolean> | null = null;
  private snapshot: SessionSnapshot;

  constructor(
    private readonly options: {
      id: string;
      api: () => Api;
      drafts: DraftStore;
      /** Tells the rest of the app what the server now has. */
      onSaved?: (note: Note) => void;
    } & (
      | { note: Note }
      | { start: NewPage; title?: string; blocks?: NoteBlock[] }
      | { draft: StoredDraft }
    ),
  ) {
    this.id = options.id;
    const begun = "start" in options ? options : null;
    this.given = {
      title: begun?.start.day ? (begun.title ?? "") : "",
      blocks: begun?.blocks ?? [],
      revision: 0,
    };
    if ("note" in options) {
      const { title, blocks, revision } = options.note;
      this.note = options.note;
      this.words = { title, blocks };
      this.base = { title, blocks, revision };
      this.start = null;
    } else if ("draft" in options) {
      const { title, blocks, base, start } = options.draft;
      this.words = { title, blocks };
      this.base = base;
      this.start = start ?? (base ? null : {});
    } else {
      this.words = { title: options.title ?? "", blocks: options.blocks ?? [] };
      this.base = null;
      this.start = options.start;
    }
    this.snapshot = this.look();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  read = () => this.snapshot;
  get dirty() {
    return this.base ? !sameWords(this.words, this.base) : this.hasWords();
  }
  private hasWords() {
    const { title, blocks } = this.words;
    return (
      (!!title.trim() && title !== this.given.title) ||
      !isBlank(blocks.filter((block) => !this.given.blocks.includes(block)))
    );
  }
  private look(): SessionSnapshot {
    return {
      ...this.words,
      note: this.note,
      state: this.state,
      problem: this.problem,
      canUndo: this.done.length > 0,
      canRedo: this.undone.length > 0,
    };
  }
  private tell() {
    this.snapshot = this.look();
    for (const listener of this.listeners) listener();
  }

  /** `step` names what is being typed in, so one run of typing is undone as one. */
  change(next: Partial<Words>, step: string | null = null, caret: Caret | null = null) {
    const words = { ...this.words, ...next };
    if (sameWords(words, this.words)) return;
    const now = Date.now();
    const goesOn = step !== null && this.lastStep?.key === step && now - this.lastStep.at < stepMs;
    if (!goesOn) {
      this.done = [...this.done.slice(-stepsKept + 1), { ...this.words, caret }];
    }
    this.lastStep = step === null ? null : { key: step, at: now };
    this.undone = [];
    this.words = words;
    this.touched();
  }
  private touched() {
    this.dirtySince ??= Date.now();
    if (this.state === "refused") this.state = "saved";
    this.keepSoon();
    this.saveSoon();
    this.tell();
  }
  undo = () => this.travel(this.done, this.undone);
  redo = () => this.travel(this.undone, this.done);
  private travel(from: Step[], to: Step[]): Caret | null {
    const step = from.pop();
    if (!step) return null;
    to.push({ ...this.words, caret: step.caret });
    this.words = { title: step.title, blocks: step.blocks };
    this.lastStep = null;
    this.touched();
    return step.caret;
  }

  /** The page as the server has it now, from a read or from another change to the page. */
  receive(note: Note) {
    this.note = note;
    if (!this.base) {
      // Another device made it. What nobody wrote here gives way to what is there.
      if (!this.hasWords()) this.words = { title: this.given.title, blocks: this.given.blocks };
      this.start = null;
      this.base = this.given;
    }
    if (note.revision > this.base.revision) this.join(note);
    if (this.state === "gone" && !note.trashedAt) {
      // It was put back, so it can be written on again and what was unsaved is sent.
      this.state = "saved";
      this.problem = null;
      if (this.dirty) this.saveSoon();
    }
    this.tell();
  }
  /** Joins what the server has into what is on screen. */
  private join(note: Note) {
    const base = this.base ?? this.given;
    const theirs = { title: note.title, blocks: note.blocks, revision: note.revision };
    if (this.dirty)
      this.words = {
        title: mergeTitle(base.title, this.words.title, note.title),
        blocks: mergeBlocks(base.blocks, this.words.blocks, note.blocks),
      };
    else this.words = { title: theirs.title, blocks: theirs.blocks };
    // Older steps would put back the page from before the other edit, and lose it.
    this.done = [];
    this.undone = [];
    this.lastStep = null;
    this.base = theirs;
    this.note = note;
  }

  private keepSoon() {
    if (this.keeper) return;
    this.keeper = setTimeout(() => {
      this.keeper = null;
      this.keep();
    }, keepAfterMs);
  }
  /** Writes unsaved words to the device, or clears them once the server has them. */
  private keep() {
    if (this.keeper) clearTimeout(this.keeper);
    this.keeper = null;
    if (!this.dirty) return this.options.drafts.forget(this.id);
    this.options.drafts.write({
      ...this.words,
      id: this.id,
      base: this.base,
      ...(this.start ? { start: this.start } : {}),
    });
  }
  private saveSoon(wait = saveAfterMs) {
    if (this.timer) clearTimeout(this.timer);
    if (this.stopped) return;
    const left = saveWithinMs - (Date.now() - (this.dirtySince ?? Date.now()));
    this.timer = setTimeout(
      () => void this.save(),
      wait === saveAfterMs ? Math.max(0, Math.min(wait, left)) : wait,
    );
  }

  /** Sends what is unsaved now. Resolves to whether the server has everything. */
  save = () => this.put(false);
  /** Makes the page even with nothing written on it, for a choice that has to be kept with it. */
  ensure = () => this.put(true);
  private async put(even: boolean): Promise<boolean> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.stopped) return false;
    // One save at a time; what was typed meanwhile goes in the next.
    while (this.sending) await this.sending;
    const make = even && !this.base;
    if (!this.dirty && !make) return this.base !== null;
    this.sending = this.send(make).finally(() => {
      this.sending = null;
    });
    return this.sending;
  }
  private async send(make: boolean): Promise<boolean> {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      if (this.stopped) return false;
      if (!this.dirty && (this.base || !make)) return true;
      const sent = this.words;
      const { title, blocks } = sent;
      try {
        const note = this.base
          ? await this.options
              .api()
              .saveNote(this.id, { baseRevision: this.base.revision, title, blocks })
          : await this.options.api().createNote({ ...this.start, id: this.id, title, blocks });
        this.settle(sent, note);
        if (!this.dirty) return true;
      } catch (error) {
        if (this.stopped) return false;
        const refused = status(error) === 409 || (status(error) === 404 && !this.base);
        const next = refused ? await this.rejoin(error) : { error };
        if (next === "again") continue;
        return this.failed(next.error);
      }
    }
    this.saveSoon();
    return false;
  }
  private settle(sent: Words, note: Note) {
    if (!this.base && !sameText(sent, note)) {
      // An earlier try already made this page, with fewer words or with an edit made since.
      // A day’s page has the same id everywhere, so there it can be another device’s.
      const own = note.revision === 1 && !this.start?.day;
      this.start = null;
      if (own) this.base = { title: note.title, blocks: note.blocks, revision: note.revision };
      this.receive(note);
      return;
    }
    // The server drops spaces around a title. The field keeps them while the person is typing.
    if (this.words === sent && this.words.title.trim() !== note.title)
      this.words = { ...this.words, title: note.title };
    this.base = { title: sent.title, blocks: sent.blocks, revision: note.revision };
    this.start = null;
    this.note = note;
    this.state = "saved";
    this.problem = null;
    this.failures = 0;
    this.dirtySince = this.dirty ? Date.now() : null;
    this.keep();
    if (!this.stopped) this.options.onSaved?.(note);
    this.tell();
  }
  /** Reads the page that moved on and joins it, or says why it can't be saved. */
  private async rejoin(error: unknown): Promise<"again" | { error: unknown }> {
    try {
      const note = await this.options.api().getNote(this.id);
      if (note.trashedAt) return { error };
      if (!this.base) this.start = null;
      this.join(note);
      this.tell();
      return "again";
    } catch (unread) {
      if (status(unread) !== 404 || this.base || !this.start?.parentId) return { error: unread };
      // The page it was begun in is gone. Its words are kept as a page of their own.
      const { parentId: _parent, properties: _values, ...start } = this.start;
      this.start = start;
      return "again";
    }
  }
  private failed(error: unknown): boolean {
    const code = status(error);
    if (code === 404 || code === 409) {
      this.state = "gone";
      this.problem = "This page is in Trash or was deleted on another device.";
    } else if (code === 400 || code === 413 || code === 422) {
      this.state = "refused";
      this.problem = (error as Error).message;
    } else {
      this.state = "waiting";
      this.problem = null;
      this.saveSoon(retryMs[Math.min(this.failures, retryMs.length - 1)]);
      this.failures += 1;
    }
    this.keep();
    this.tell();
    return false;
  }

  /** Someone else is using the app now. Nothing more is sent; the words stay on the device. */
  stop() {
    if (this.dirty) this.keep();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.stopped = true;
  }

  /** The window may close now. Words go to the device without waiting for a pause in typing. */
  keepNow() {
    if (this.dirty) this.keep();
  }

  /** The page is being left. Words are written to the device at once, then sent. */
  close() {
    if (this.dirty) {
      this.keep();
      void this.save();
    } else {
      if (this.keeper) clearTimeout(this.keeper);
      if (this.timer) clearTimeout(this.timer);
      this.keeper = null;
      this.timer = null;
    }
  }
}

/** Applies an editor change as its own step. */
export const applyChange = (session: NoteSession, change: Change, caret: Caret | null = null) =>
  session.change({ blocks: change.blocks }, null, caret);
