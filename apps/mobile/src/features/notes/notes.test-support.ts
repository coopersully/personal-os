import { ApiClientError } from "@personal-os/api-client";
import type {
  CreateNoteFileInput,
  CreateNoteInput,
  Note,
  NoteBlock,
  NoteDay,
  NoteFile,
  NoteFileContent,
  NoteListQuery,
  NotePlace,
  NoteRecord,
  NoteRecordKind,
  NoteRecordRef,
  NoteSummary,
  NoteUpkeep,
  NoteVersionPage,
  SaveNoteInput,
  UpdateNoteInput,
} from "@personal-os/domain";
import {
  changeNoteView,
  noteLinkPlaces,
  noteMentionPlaces,
  noteRecords,
  noteText,
} from "@personal-os/domain";
import { vi } from "vitest";

const now = "2026-12-24T12:00:00.000Z";
export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const dayId = (day: string) => uuid(Number(day.replaceAll("-", "")));
export const line = (id: string, text: string, more: object = {}) =>
  ({ id, type: "text", indent: 0, text, ...more }) as NoteBlock;
export const refused = (status: number, message = "No") =>
  new ApiClientError({ code: "x", message, status });
export const notePage = (n: number, more: Partial<Note> = {}): Note => ({
  id: uuid(n),
  parentId: null,
  kind: "page",
  title: `Page ${n}`,
  icon: null,
  color: null,
  cover: null,
  private: false,
  pinnedAt: null,
  preview: "",
  properties: {},
  childCount: 0,
  day: null,
  template: false,
  editedBy: "user",
  trashedAt: null,
  createdAt: now,
  updatedAt: now,
  blocks: [],
  fields: [],
  view: {
    layout: "list",
    groupBy: null,
    dateBy: null,
    sortBy: "edited",
    descending: true,
    filters: [],
  },
  revision: 1,
  path: [],
  ...more,
});

/** Keeps pages the way the API does, so the screens can be used for real. */
export function notesServer() {
  const pages = new Map<string, Note>();
  const versions = new Map<string, NoteVersionPage[]>();
  const files = new Map<string, NoteFileContent>();
  const records: NoteRecord[] = [];
  const about = new Map<string, string[]>();
  /** What a day that is not written on yet starts with. */
  const dayBlocks: NoteBlock[] = [];
  const get = (id: string) => {
    const page = pages.get(id);
    if (!page) throw refused(404, "Not found");
    const path: Note["path"] = [];
    for (let up = pages.get(page.parentId ?? ""); up; up = pages.get(up.parentId ?? ""))
      path.unshift({ id: up.id, title: up.title, kind: up.kind });
    const childCount = [...pages.values()].filter((one) => one.parentId === id).length;
    return { ...page, path, childCount, preview: noteText(page.blocks) };
  };
  const put = (id: string, change: Partial<Note>) => {
    pages.set(id, { ...(pages.get(id) as Note), ...change });
    return get(id);
  };
  const upkeep: NoteUpkeep = { questions: [], done: [] };
  const settle = (id: string) => {
    for (const list of [upkeep.questions, upkeep.done])
      list.splice(0, list.length, ...list.filter((item) => item.id !== id));
    return null;
  };
  const api = {
    getNoteUpkeep: vi.fn(async () => structuredClone(upkeep)),
    answerNoteUpkeep: vi.fn(async (id: string, _yes: boolean) => settle(id)),
    undoNoteUpkeep: vi.fn(async (id: string) => settle(id)),
    listNotes: vi.fn(async (query: NoteListQuery) => {
      const { view = "recent", q, parentId } = query;
      const limit = Number(query.limit ?? 100);
      const found = [...pages.keys()]
        .map(get)
        .filter(
          (page) =>
            !!page.trashedAt === (view === "trash") &&
            (view !== "collections" || page.kind === "collection") &&
            (view === "trash" || page.template === (view === "templates")) &&
            (view !== "days" || !!page.day) &&
            (!q || page.title.toLowerCase().includes(q.toLowerCase())) &&
            (parentId === undefined || page.parentId === (parentId === "none" ? null : parentId)),
        );
      return {
        pages: found.slice(0, limit) as NoteSummary[],
        nextOffset: found.length > limit ? limit : null,
      };
    }),
    getNoteDay: vi.fn(async (day: string): Promise<NoteDay> => {
      const id = dayId(day);
      return {
        id,
        day,
        made: pages.has(id),
        start: { title: `Day ${day}`, private: true, blocks: [...dayBlocks] },
      };
    }),
    getNote: vi.fn(async (id: string) => get(id)),
    createNote: vi.fn(async (input: CreateNoteInput) => {
      const id = input.id ?? uuid(500 + pages.size);
      const { copyOf, ...given } = input;
      const from = copyOf ? get(copyOf) : null;
      const start = from && { title: from.title, blocks: from.blocks, icon: from.icon };
      if (!pages.has(id))
        pages.set(id, notePage(0, { title: "", ...start, ...(given as Partial<Note>), id }));
      return get(id);
    }),
    saveNote: vi.fn(async (id: string, { baseRevision, ...words }: SaveNoteInput) => {
      if (get(id).revision !== baseRevision) throw refused(409);
      return put(id, { ...(words as Partial<Note>), revision: baseRevision + 1 });
    }),
    updateNote: vi.fn(
      async (id: string, { pinned, properties, view, ...input }: UpdateNoteInput) => {
        const values = { ...get(id).properties };
        for (const [field, value] of Object.entries(properties ?? {}))
          if (value === null) delete values[field];
          else values[field] = value;
        return put(id, {
          ...(input as Partial<Note>),
          properties: values,
          ...(view && { view: changeNoteView(get(id).view, view) }),
          ...(pinned !== undefined && { pinnedAt: pinned ? now : null }),
        });
      },
    ),
    addNoteFile: vi.fn(async ({ id, data }: CreateNoteFileInput): Promise<NoteFile> => {
      const file = { id, type: "image/png" as const, width: 1200, height: 800 };
      files.set(id, { ...file, data });
      return file;
    }),
    getNoteFile: vi.fn(async (id: string) => {
      const file = files.get(id);
      if (!file) throw refused(404);
      return file;
    }),
    trashNote: vi.fn(async (id: string) => put(id, { trashedAt: now })),
    restoreNote: vi.fn(async (id: string) => put(id, { trashedAt: null })),
    deleteNoteForever: vi.fn(async (id: string) => void pages.delete(id)),
    listNoteVersions: vi.fn(async (id: string) => versions.get(id) ?? []),
    getNoteVersion: vi.fn(
      async (id: string, version: string) =>
        versions.get(id)?.find((one) => one.id === version) as NoteVersionPage,
    ),
    restoreNoteVersion: vi.fn(async (id: string, version: string) => {
      const old = versions.get(id)?.find((one) => one.id === version) as NoteVersionPage;
      return put(id, { title: old.title, blocks: old.blocks, revision: get(id).revision + 1 });
    }),
    listNotesAbout: vi.fn(async ({ kind, id }: NoteRecordRef) =>
      (about.get(`${kind}:${id}`) ?? []).map((page) => ({ ...get(page), places: [] })),
    ),
    getNoteConnections: vi.fn(async (id: string) => {
      // The real functions the server uses, over the pages this test has.
      const others = [...pages.values()].filter((page) => page.id !== id && !page.trashedAt);
      const near = (find: (page: Note) => NotePlace[]) =>
        others.flatMap((page) => {
          const places = find(page);
          return places.length ? [{ ...page, places }] : [];
        });
      const linked = near((page) => noteLinkPlaces(page.blocks, { kind: "page", id }));
      const leads = noteRecords(get(id).blocks).flatMap((ref) =>
        ref.kind === "page" && ref.id !== id && pages.has(ref.id) ? [get(ref.id)] : [],
      );
      return {
        linked,
        mentioned: near((page) => noteMentionPlaces(page.blocks, get(id).title)).filter(
          (page) => !linked.some((one) => one.id === page.id),
        ),
        leads,
      };
    }),
    resolveNoteRecords: vi.fn(async (refs: readonly NoteRecordRef[]) =>
      refs.map(
        (ref) =>
          records.find(({ kind, id }) => kind === ref.kind && id === ref.id) ??
          ({ ...ref, state: "missing" } as NoteRecord),
      ),
    ),
    searchNoteRecords: vi.fn(async (q: string, kind?: NoteRecordKind) =>
      records.filter(
        (record) =>
          (!kind || record.kind === kind) &&
          record.state === "ok" &&
          record.title.toLowerCase().includes(q.toLowerCase()),
      ),
    ),
    createTask: vi.fn(async ({ title }: { title: string }) => {
      const task = { id: uuid(900 + records.length), title };
      records.push(record("task", task.id, title));
      return task;
    }),
  };
  return {
    upkeep,
    api,
    pages,
    files,
    versions,
    records,
    about,
    dayBlocks,
    add: (...some: Note[]) => {
      for (const page of some) pages.set(page.id, page);
    },
  };
}
export const record = (
  kind: NoteRecordKind,
  id: string,
  title: string,
  more: object = {},
): NoteRecord =>
  ({
    kind,
    id,
    state: "ok",
    title,
    detail: null,
    done: false,
    icon: null,
    color: null,
    ...more,
  }) as NoteRecord;
