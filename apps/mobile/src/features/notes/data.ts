import { ApiClientError } from "@personal-os/api-client";
import {
  type Note,
  type NoteBlock,
  type NoteProperties,
  type NoteSummary,
  noteRecordHref,
  noteRecords,
  sameBlocks,
  type UpdateNoteInput,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";
import {
  actionToast,
  confirmWithUndo,
  dismissToast,
  type ToastId,
} from "../../components/action-toast";
import { plainReason } from "../../lib/plain-reason";
import { useShownInterval } from "../../navigation/shown";
import { useAuth } from "../auth/context";
import { forgetDraft, readDraft, readDrafts, writeDraft } from "./drafts";
import { forgetBegun, isBegunHere } from "./open";
import { sessions, stopNoteSessions } from "./open-sessions";
import { pageKey, refreshLists, showInLists } from "./queries";
import { isBlank, type NewPage, NoteSession } from "./session";

let owner: string | undefined;
const drafts = (user: string) => ({
  write: (draft: Parameters<typeof writeDraft>[1]) => writeDraft(user, draft),
  forget: (id: string) => forgetDraft(user, id),
});
/** How a page that nobody has written on yet begins. */
export type Beginning = {
  page: NewPage;
  title?: string;
  blocks?: NoteBlock[];
  /** The server was asked and has no such page. */
  unmade?: boolean;
};
type Opening = { note: Note } | { start: NewPage; title?: string; blocks?: NoteBlock[] };

function useSessions() {
  const { session: auth, state } = useAuth();
  const client = useQueryClient();
  const user = state.user?.id;
  if (user && user !== owner) {
    // Another person signed in on this device. Their pages are not these.
    stopNoteSessions();
    owner = user;
  }
  const get = useCallback(
    (id: string, opening: Opening | null): NoteSession | null => {
      const known = sessions.get(id);
      if (known) return known.session;
      if (!user) return null;
      const draft = readDraft(user, id);
      if (!draft && !opening) return null;
      const session = new NoteSession({
        id,
        api: () => auth.api(),
        drafts: drafts(user),
        onSaved: (note) => {
          const before = client.getQueryData<Note>(pageKey(id));
          client.setQueryData(pageKey(id), note);
          // Lists beside the page show a new page and a new title while it is still open.
          if (before?.title !== note.title) void refreshLists(client);
          // The page beside this one says what links to it.
          else if (links(before) !== links(note))
            void client.invalidateQueries({ queryKey: ["notes", "connections"] });
        },
        ...(draft ? { draft } : (opening as Opening)),
      });
      sessions.set(id, { session, open: 0 });
      return session;
    },
    [auth, client, user],
  );
  return { get, client, user };
}
const links = (note: Note | undefined) =>
  noteRecords(note?.blocks ?? [])
    .map(noteRecordHref)
    .join();
const missing = (error: unknown) => error instanceof ApiClientError && error.status === 404;
/**
 * A page begun here and left without a title or a word goes to Trash as it is closed, so Untitled
 * pages don't pile up. Anything chosen for it by hand keeps it, and so does opening it again.
 */
async function clearBlank(
  session: NoteSession,
  api: ReturnType<ReturnType<typeof useAuth>["session"]["api"]>,
) {
  const empty = ({ title, blocks }: Pick<Note, "title" | "blocks">) =>
    !title.trim() && isBlank(blocks);
  const reopened = () => !!sessions.get(session.id)?.open;
  if (!isBegunHere(session.id) || !session.read().note || !empty(session.read())) return;
  try {
    // Another device or an agent may have written on it since.
    const note = await api.getNote(session.id);
    const chosen =
      note.pinnedAt ||
      note.private ||
      note.icon ||
      note.color ||
      note.template ||
      note.kind === "collection" ||
      note.childCount;
    if (!empty(note) || chosen || note.parentId || note.trashedAt || reopened()) return;
    // Templates are not counted among the pages inside.
    const { pages } = await api.listNotes({ view: "templates", parentId: note.id, limit: 1 });
    if (pages.length || reopened()) return;
    forgetBegun(note.id);
    await api.trashNote(note.id);
    if (reopened()) await api.restoreNote(note.id);
  } catch {
    // It stays in the list, where the person can move it to Trash.
  }
}
const settled = (id: string) => {
  const held = sessions.get(id);
  if (held && !held.open && !held.session.dirty) sessions.delete(id);
};

/** One open page: its words as they are here, kept in step with the server. */
export function useNoteSession(id: string, start: Beginning | null) {
  const { get, client } = useSessions();
  const { session: auth } = useAuth();
  const api = auth.api();
  const known = !!sessions.get(id)?.session.read().note;
  // A page begun a moment ago is not on the server to read. After a reload it may be.
  const begun = !!start && (!!start.unmade || isBegunHere(id));
  const page = useQuery({
    queryKey: pageKey(id),
    queryFn: () => api.getNote(id),
    enabled: (query) => known || (!begun && !(start && missing(query.state.error))),
    ...(start && { meta: { scopedReadFeedback: true } }),
    refetchInterval: useShownInterval(20_000),
    refetchOnMount: "always",
  });
  const session = get(
    id,
    page.data
      ? { note: page.data }
      : start && (begun || missing(page.error))
        ? {
            start: start.page,
            ...(start.title && { title: start.title }),
            ...(start.blocks && { blocks: start.blocks }),
          }
        : null,
  );
  const { data } = page;
  useEffect(() => {
    if (data) session?.receive(data);
  }, [data, session]);
  useEffect(() => {
    const held = sessions.get(id);
    if (!session || !held) return;
    held.open += 1;
    if (session.dirty) void session.save();
    const app = AppState.addEventListener("change", (state) => {
      if (state !== "active") void session.save();
    });
    // A refresh or a closed tab ends the page before its next write.
    const page = Platform.OS === "web" ? globalThis.window : undefined;
    const keep = () => session.keepNow();
    page?.addEventListener("pagehide", keep);
    return () => {
      app.remove();
      page?.removeEventListener("pagehide", keep);
      held.open -= 1;
      session.close();
      void session.save().then(async (saved) => {
        if (saved && !held.open) await clearBlank(session, auth.api());
        settled(id);
        void refreshLists(client);
      });
    };
  }, [id, session, client, auth]);
  return { session, page };
}
const never = () => () => {};
const nothing = () => null;
export const useSnapshot = (session: NoteSession | null) =>
  useSyncExternalStore(session?.subscribe ?? never, session?.read ?? nothing);

/** Sends what an earlier visit could not, once Notes is opened again. */
export function useKeptDrafts() {
  const { get, client, user } = useSessions();
  useEffect(() => {
    if (!user) return;
    for (const { id } of readDrafts(user)) {
      if (sessions.has(id)) continue;
      const session = get(id, null);
      void session?.save().then((saved) => {
        settled(id);
        if (saved) void refreshLists(client);
      });
    }
  }, [get, client, user]);
}

type Values = NonNullable<UpdateNoteInput["properties"]>;
/** Values on their way to the server, by page. The lists show them before it answers. */
const sending = new Map<string, Values[]>();
const withSent = (id: string, properties: NoteProperties) =>
  Object.fromEntries(
    Object.entries(
      (sending.get(id) ?? []).reduce<Values>((all, values) => Object.assign(all, values), {
        ...properties,
      }),
    ).filter(([, value]) => value !== null),
  ) as NoteProperties;

/** Changes to a page that are not its words: where it is, how it looks and whether it is there. */
export function useNoteChanges() {
  const api = useAuth().session.api();
  const client = useQueryClient();
  const applied = (note: Note) => {
    client.setQueryData(pageKey(note.id), note);
    sessions.get(note.id)?.session.receive(note);
    showInLists(client, note.id, (page) => ({
      ...page,
      ...(Object.fromEntries(
        Object.keys(page).flatMap((key) => (key in note ? [[key, note[key as keyof Note]]] : [])),
      ) as Partial<NoteSummary>),
      properties: withSent(note.id, note.properties),
    }));
    // Lists read while another value is on its way would show the old one for a moment.
    if (!sending.size) void refreshLists(client);
    return note;
  };
  /** Shows new values at once, and says when they have arrived or could not. */
  const show = (id: string, values: Values) => {
    void client.cancelQueries({ queryKey: ["notes", "list"] });
    sending.set(id, [...(sending.get(id) ?? []), values]);
    showInLists(client, id, (page) => ({ ...page, properties: withSent(id, page.properties) }));
    return () => {
      const left = (sending.get(id) ?? []).filter((one) => one !== values);
      if (left.length) sending.set(id, left);
      else sending.delete(id);
    };
  };
  const failed = (what: string, error: unknown, work?: ToastId) => {
    actionToast(what).error({ description: plainReason(error), ...(work && { id: work }) });
    return null;
  };
  const update = async (
    id: string,
    input: UpdateNoteInput,
    what = "Couldn’t change this page",
    /** What the pressed button says it is doing, so a failure shows beside it. */
    work?: ToastId,
  ) => {
    const arrived = input.properties && show(id, input.properties);
    try {
      const note = await api.updateNote(id, input);
      arrived?.();
      return applied(note);
    } catch (error) {
      arrived?.();
      if (arrived) void refreshLists(client);
      return failed(what, error, work);
    }
  };
  const restore = async (id: string) => {
    try {
      return applied(await api.restoreNote(id));
    } catch (error) {
      return failed("Couldn’t put this page back", error);
    }
  };
  /** Writes on a page that need not be open, on top of what it says now. */
  const write = async (id: string, change: (blocks: NoteBlock[]) => NoteBlock[] | null) => {
    await sessions.get(id)?.session.save();
    for (let tries = 0; ; tries += 1) {
      const note = await api.getNote(id);
      const blocks = change(note.blocks);
      if (!blocks) return null;
      try {
        const saved = await api.saveNote(id, {
          title: note.title,
          blocks,
          baseRevision: note.revision,
        });
        return { before: note.blocks, note: applied(saved) };
      } catch (error) {
        // Someone wrote on it in between.
        if (tries || !(error instanceof ApiClientError) || error.status !== 409) throw error;
      }
    }
  };
  /** Changes some lines of another page, with Undo, because it happens out of sight. */
  const rewrite = async (
    id: string,
    change: (blocks: NoteBlock[]) => NoteBlock[] | null,
    doing: string,
    done: string,
    couldNot: string,
  ) => {
    const work = actionToast(doing).loading();
    try {
      const made = await write(id, change);
      // What was to be changed is gone. The lists say what is there now.
      if (!made) {
        dismissToast(work);
        return void refreshLists(client);
      }
      const old = new Map(made.before.map((block) => [block.id, block]));
      const now = made.note.blocks.filter((block) => {
        const was = old.get(block.id);
        return was && !sameBlocks([was], [block]);
      });
      confirmWithUndo(
        done,
        { id: work },
        {
          revert: async () => {
            const back = await write(id, (blocks) =>
              now.every((one) => blocks.some((block) => sameBlocks([one], [block])))
                ? blocks.map((block) =>
                    now.some((one) => one.id === block.id) ? (old.get(block.id) ?? block) : block,
                  )
                : null,
            );
            return back ? "undone" : "changed";
          },
          current: () => true,
        },
      );
    } catch (error) {
      failed(couldNot, error, work);
    }
  };
  return {
    applied,
    update,
    rewrite,
    restore,
    trash: async (id: string) => {
      try {
        await sessions.get(id)?.session.save();
        applied(await api.trashNote(id));
      } catch (error) {
        failed("Couldn’t move this page to Trash", error);
        return false;
      }
      confirmWithUndo(
        "Moved to Trash",
        {},
        {
          revert: async () => {
            applied(await api.restoreNote(id));
            return "undone";
          },
          current: () => true,
        },
      );
      return true;
    },
    remove: async (id: string) => {
      try {
        await api.deleteNoteForever(id);
      } catch (error) {
        failed("Couldn’t delete this page", error);
        return false;
      }
      sessions.delete(id);
      client.removeQueries({ queryKey: pageKey(id) });
      void refreshLists(client);
      return true;
    },
  };
}
