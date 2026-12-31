import type { NoteRecordKind, NoteRecordRef } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { type Href, router } from "expo-router";
import { offerLink } from "../links/pending";
import { leavePage } from "../shell/leave-page";

export const notePageHref = (id: string) => ({ pathname: "/notes/page", params: { id } }) as Href;
/** Opens one of the workspace’s lists, such as Templates. */
export const openNotes = (page: "" | "collections" | "templates" | "trash") =>
  leavePage(() => router.push((page ? `/notes/${page}` : "/notes") as Href));

/** Where a record opens. An email has no page of its own: it opens over the one on screen. */
function recordPath({ kind, id }: NoteRecordRef & { kind: Exclude<NoteRecordKind, "mail"> }): Href {
  switch (kind) {
    case "page":
      return notePageHref(id);
    case "task":
      return { pathname: "/task-editor", params: { id, kind: "task" } };
    case "project":
      return { pathname: "/tasks/project", params: { projectId: id, view: "all" } };
    case "goal":
      return { pathname: "/task-goal", params: { id } };
    case "event":
      return { pathname: "/calendar-event", params: { id } };
    case "account":
      return { pathname: "/finance-account", params: { id } };
  }
}
export function openRecord({ kind, id }: NoteRecordRef) {
  if (kind === "mail") offerLink({ kind: "conversation", id });
  else router.push(recordPath({ kind, id }));
}
export const openNote = (id: string) => openRecord({ kind: "page", id });

/** Pages begun since the app was opened. The address of any other new page was reloaded. */
const begun = new Set<string>();
export const isBegunHere = (id: string) => begun.has(id);
/** From here on it is a page like any other, so one put back from Trash stays. */
export const forgetBegun = (id: string) => void begun.delete(id);

/** Opens an empty page. Nothing is made on the server until something is written on it. */
export function newNote(
  start: {
    parentId?: string;
    kind?: "collection";
    title?: string;
    about?: NoteRecordRef;
    /** The choice a page starts with, for one added to a board's column. */
    value?: { field: string; option: string };
  } = {},
) {
  const id = randomUUID();
  begun.add(id);
  router.push({
    pathname: "/notes/page",
    params: {
      id,
      new: "1",
      ...(start.parentId && { parent: start.parentId }),
      ...(start.kind && { kind: start.kind }),
      ...(start.title && { title: start.title.slice(0, 300) }),
      ...(start.value && { value: `${start.value.field}:${start.value.option}` }),
      ...(start.about && { about: `${start.about.kind}:${start.about.id}` }),
    },
  } as Href);
}
