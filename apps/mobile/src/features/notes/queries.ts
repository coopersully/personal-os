import { workspaceAccess } from "@personal-os/client-features/navigation";
import {
  type NoteBlock,
  type NoteList,
  type NoteListQuery,
  type NoteRecord,
  type NoteRecordKind,
  type NoteRecordRef,
  type NoteSummary,
  noteRecordHref,
  noteRecords,
} from "@personal-os/domain";
import { keepPreviousData, type QueryClient, useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useRef } from "react";
import { useAuth } from "../auth/context";

export const pageKey = (id: string) => ["notes", "page", id] as const;
export const refreshLists = (client: QueryClient) =>
  client.invalidateQueries({
    predicate: ({ queryKey }) => queryKey[0] === "notes" && queryKey[1] !== "page",
  });

/** Reads a list, and reads it again when the person comes back to it. */
export function useNotes(query: NoteListQuery, enabled = true) {
  const api = useAuth().session.api();
  const list = useQuery({
    queryKey: ["notes", "list", query],
    queryFn: () => api.listNotes(query),
    placeholderData: keepPreviousData,
    enabled,
  });
  useReadAgain(list, enabled);
  return list;
}
/** Reads something again when the person comes back to it and it may have changed. */
function useReadAgain(
  { refetch, isStale }: { refetch: () => unknown; isStale: boolean },
  enabled: boolean,
) {
  const stale = useRef(isStale);
  stale.current = isStale;
  useFocusEffect(
    useCallback(() => {
      if (stale.current && enabled) void refetch();
    }, [refetch, enabled]),
  );
}

type Listed = { pages: NoteSummary[] };
/** Shows a change to a page in every list that has it, until the lists are read again. */
export const showInLists = (
  client: QueryClient,
  id: string,
  change: (page: NoteSummary) => NoteSummary,
) =>
  client.setQueriesData<Listed>({ queryKey: ["notes", "list"] }, (list) =>
    list?.pages.some((page) => page.id === id)
      ? { ...list, pages: list.pages.map((page) => (page.id === id ? change(page) : page)) }
      : list,
  );

/** The page for a day, and what it starts with while there is none. */
export function useNoteDay(day: string | undefined) {
  const api = useAuth().session.api();
  return useQuery({
    queryKey: ["notes", "day", day],
    queryFn: () => api.getNoteDay(day as string),
    enabled: !!day,
    // An unwritten day starts with what is on the calendar when it is opened.
    gcTime: 0,
  });
}

/** The fields a collection asks its pages for. */
export function useNoteFields(collection: string | null) {
  const api = useAuth().session.api();
  return useQuery({
    queryKey: pageKey(collection ?? ""),
    queryFn: () => api.getNote(collection as string),
    enabled: collection !== null,
  });
}

/** The pages that point at a record in another workspace. */
export function useNotesAbout(record: NoteRecordRef) {
  const { session, state } = useAuth();
  return useQuery({
    queryKey: ["notes", "about", record.kind, record.id],
    queryFn: () => session.api().listNotesAbout(record),
    enabled: workspaceAccess(state.user).full,
    // The record's own page stands without them.
    meta: { scopedReadFeedback: true },
  });
}

/** What the records on a page say now, by their address. */
export function useNoteRecords(blocks: readonly NoteBlock[]) {
  const api = useAuth().session.api();
  const refs = noteRecords(blocks);
  const wanted = refs.map(noteRecordHref).sort();
  const { data } = useQuery({
    queryKey: ["notes", "records", wanted],
    queryFn: async () =>
      new Map<string, NoteRecord>(
        (await api.resolveNoteRecords(refs)).map((record) => [noteRecordHref(record), record]),
      ),
    enabled: wanted.length > 0,
    placeholderData: keepPreviousData,
    // A record that can't be read yet shows its kind.
    meta: { scopedReadFeedback: true },
  });
  return data;
}

/** Records whose title has these words, newest first. Without a kind it looks in every workspace. */
export function useRecordSearch(kind: NoteRecordKind | undefined, term: string) {
  const api = useAuth().session.api();
  return useQuery({
    queryKey: ["notes", "search-records", kind ?? "any", term],
    queryFn: () => api.searchNoteRecords(term, kind),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

export const noteTitle = ({ title, kind }: Pick<NoteSummary, "title" | "kind">) =>
  title.trim() || (kind === "collection" ? "Untitled collection" : "Untitled");

/** Everything one link away from a page, and the pages that only name it. */
export function useNoteConnections(id: string) {
  const api = useAuth().session.api();
  return useQuery({
    queryKey: ["notes", "connections", id],
    queryFn: () => api.getNoteConnections(id),
    // The page itself stands without them.
    meta: { scopedReadFeedback: true },
  });
}

/** A collection is drawn whole, up to this many pages. */
const wholeLimit = 2000;
/** Every page in a collection, however many requests that takes. */
export function useCollectionPages(id: string, enabled = true) {
  const api = useAuth().session.api();
  const list = useQuery({
    queryKey: ["notes", "list", { parentId: id, whole: true }],
    queryFn: async () => {
      const pages = new Map<string, NoteSummary>();
      let offset: number | null = 0;
      while (offset !== null && offset < wholeLimit) {
        const part: NoteList = await api.listNotes({
          parentId: id,
          view: "all",
          limit: 500,
          offset,
        });
        for (const page of part.pages) pages.set(page.id, page);
        offset = part.nextOffset;
      }
      return { pages: [...pages.values()], more: offset !== null };
    },
    enabled,
  });
  useReadAgain(list, enabled);
  return list;
}
