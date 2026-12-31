import type { NoteRecordKind, NoteRecordRef } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { type Href, router } from "expo-router";
import { Platform } from "react-native";
import { offerLink } from "../links/pending";
import { leavePage } from "../shell/leave-page";
import { panes } from "./panes";

export const notePageHref = (id: string) => ({ pathname: "/notes/page", params: { id } }) as Href;
/** Opens one of the workspace’s lists, such as Templates. */
export const openNotes = (page: "" | "collections" | "templates" | "trash" | "import") =>
  leavePage(() => router.push((page ? `/notes/${page}` : "/notes") as Href));

/** Where a record opens. An email has no page of its own: it opens over the one on screen. */
function recordPath({
  kind,
  id,
}: NoteRecordRef & { kind: Exclude<NoteRecordKind, "mail" | "page"> }): Href {
  switch (kind) {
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
  if (kind === "page") openNote(id);
  else if (kind === "mail") offerLink({ kind: "conversation", id });
  else router.push(recordPath({ kind, id }));
}
/**
 * Opens a page where the person is: in the half of the window they are in, when two pages stand
 * side by side. `beside` asks for the other half, where there is room for one.
 */
export function openNote(id: string, beside = false) {
  const open = panes.read();
  // It is on screen already, in the other half.
  if (open?.beside && open.active === "beside" && id === open.main) panes.enter("main");
  else if (open && beside && id !== open.main && hasRoomBeside()) router.setParams({ beside: id });
  else if (open?.beside && open.active === "beside" && !beside) router.setParams({ beside: id });
  else if (open?.main === id) return;
  else
    router.push({
      pathname: "/notes/page",
      params: { id, ...(open?.beside && open.beside !== id && { beside: open.beside }) },
    } as Href);
}
const hasRoomBeside = () => Platform.OS === "web" && window.innerWidth >= roomForTwo;
/** Narrower than this, two pages would both be too thin to read. */
export const roomForTwo = 1100;
/** Whether a press asked for the other half, the way it asks a browser for another tab. */
export const wantsBeside = (event: unknown) => {
  const { metaKey, ctrlKey } = ((event as { nativeEvent?: MouseEvent } | null)?.nativeEvent ??
    event ??
    {}) as MouseEvent;
  return !!(metaKey || ctrlKey);
};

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
