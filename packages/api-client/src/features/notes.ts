import {
  type CreateNoteFileInput,
  type CreateNoteInput,
  type EditNoteInput,
  type Note,
  type NoteAbout,
  type NoteConnections,
  type NoteDay,
  type NoteFile,
  type NoteFileContent,
  type NoteList,
  type NoteListQuery,
  type NoteRecord,
  type NoteRecordKind,
  type NoteRecordRef,
  type NotesToday,
  type NoteUpkeep,
  type NoteUpkeepChange,
  type NoteUpkeepItem,
  type NoteUpkeepResult,
  type NoteUpkeepWork,
  type NoteVersion,
  type NoteVersionPage,
  noteLimits,
  type SaveNoteInput,
  type UpdateNoteInput,
} from "@personal-os/domain";

export type NotesApiRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

const search = (values: Record<string, string | number | undefined>) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values))
    if (value !== undefined && value !== "") params.set(key, String(value));
  return params.size ? `?${params}` : "";
};

/** Typed Notes operations sharing the authenticated client transport. */
export function createNotesApiClient(request: NotesApiRequest) {
  const pages = "/v1/notes/pages";
  const send = (method: string, body?: unknown): RequestInit => ({
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const page = async (path: string, init?: RequestInit) =>
    (await request<{ page: Note }>(path, init)).page;
  return {
    listNotes: (query: NoteListQuery = {}) =>
      request<NoteList>(`${pages}${search(query as Record<string, string | number | undefined>)}`),
    getNote: (id: string) => page(`${pages}/${id}`),
    /** The page for a day, and what it starts with while there is none. */
    getNoteDay: async (day: string): Promise<NoteDay> =>
      (await request<{ day: NoteDay }>(`/v1/notes/days/${day}`)).day,
    /** What Notes has for Today. */
    getNotesToday: (day: string) => request<NotesToday>(`/v1/notes/today/${day}`),
    getNoteUpkeep: () => request<NoteUpkeep>("/v1/notes/upkeep"),
    getNoteUpkeepWork: (since?: string) =>
      request<NoteUpkeepWork>(`/v1/notes/upkeep/work${search({ since })}`),
    tidyNotes: (change: NoteUpkeepChange) =>
      request<NoteUpkeepResult>("/v1/notes/upkeep", send("POST", change)),
    answerNoteUpkeep: async (id: string, yes: boolean) =>
      (
        await request<{ item: NoteUpkeepItem | null }>(
          `/v1/notes/upkeep/${id}/answer`,
          send("POST", { yes }),
        )
      ).item,
    undoNoteUpkeep: async (id: string) =>
      (await request<{ item: NoteUpkeepItem | null }>(`/v1/notes/upkeep/${id}/undo`, send("POST")))
        .item,
    /** Keeps a picture. It is on a page once a block or the page's cover names it. */
    addNoteFile: async (input: CreateNoteFileInput): Promise<NoteFile> =>
      (await request<{ file: NoteFile }>("/v1/notes/files", send("POST", input))).file,
    getNoteFile: async (id: string): Promise<NoteFileContent> =>
      (await request<{ file: NoteFileContent }>(`/v1/notes/files/${id}`)).file,
    createNote: (input: CreateNoteInput) => page(pages, send("POST", input)),
    /** Fails with `conflict` when the page changed since `baseRevision`. */
    saveNote: (id: string, input: SaveNoteInput) =>
      page(`${pages}/${id}/content`, send("PUT", input)),
    editNote: (id: string, input: EditNoteInput) =>
      page(`${pages}/${id}/edits`, send("POST", input)),
    updateNote: (id: string, input: UpdateNoteInput) =>
      page(`${pages}/${id}`, send("PATCH", input)),
    trashNote: (id: string) => page(`${pages}/${id}/trash`, send("POST")),
    restoreNote: (id: string) => page(`${pages}/${id}/restore`, send("POST")),
    deleteNoteForever: (id: string) => request<void>(`${pages}/${id}`, send("DELETE")),
    listNoteVersions: async (id: string): Promise<NoteVersion[]> =>
      (await request<{ versions: NoteVersion[] }>(`${pages}/${id}/versions`)).versions,
    getNoteVersion: async (id: string, versionId: string): Promise<NoteVersionPage> =>
      (await request<{ version: NoteVersionPage }>(`${pages}/${id}/versions/${versionId}`)).version,
    restoreNoteVersion: (id: string, versionId: string) =>
      page(`${pages}/${id}/versions/${versionId}/restore`, send("POST")),
    /** What links to a page, what it links to, and the pages that only name it. */
    getNoteConnections: async (id: string): Promise<NoteConnections> =>
      (await request<{ connections: NoteConnections }>(`${pages}/${id}/connections`)).connections,
    /** The pages that point at a record, with the sentences where they do. */
    listNotesAbout: async ({ kind, id }: NoteRecordRef): Promise<NoteAbout[]> =>
      (await request<{ pages: NoteAbout[] }>(`/v1/notes/about/${kind}/${id}`)).pages,
    resolveNoteRecords: async (records: readonly NoteRecordRef[]): Promise<NoteRecord[]> => {
      const found: NoteRecord[] = [];
      // A page can point at more records than one request may ask about.
      for (let at = 0; at < records.length; at += noteLimits.recordsAtOnce)
        found.push(
          ...(
            await request<{ records: NoteRecord[] }>(
              "/v1/notes/records",
              send("POST", { records: records.slice(at, at + noteLimits.recordsAtOnce) }),
            )
          ).records,
        );
      return found;
    },
    searchNoteRecords: async (q: string, kind?: NoteRecordKind): Promise<NoteRecord[]> =>
      (await request<{ records: NoteRecord[] }>(`/v1/notes/records${search({ q, kind })}`)).records,
  };
}
