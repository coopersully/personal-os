import { ApiClientError } from "@personal-os/api-client";
import type { SearchableWorkspace, WorkspaceSearchResult } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { actionToast } from "../../components/action-toast";
import { useAuth } from "../auth/context";
import { nameList, searchFailureMessage } from "./failure";

/** Search owns its failure toast, so the shared read-error toast stays out of the way. */
const meta = { scopedReadFeedback: true };

/** One toast for search outcomes, so a pass that fails in several workspaces says so once. */
const feedback = "workspace-search";

export { nameList };

/** Display order of result groups; it follows the workspace selector. */
export const searchWorkspaces = [
  "tasks",
  "mail",
  "finances",
  "calendar",
  "notes",
] as const satisfies readonly SearchableWorkspace[];

export type WorkspaceSearchGroup = {
  workspace: SearchableWorkspace;
  /** `denied`: the account may not search this workspace; asking again cannot change that. */
  status: "waiting" | "failed" | "denied" | "ready";
  items: WorkspaceSearchResult[];
  /** The server holds more matches than this bounded page shows. */
  more: boolean;
  /** The words were looked for in subjects and people, not inside the messages. */
  partial: boolean;
};

/** The server refuses more than twelve different words, so a sentence is searched by its first ones. */
function searchedWords(text: string) {
  const seen = new Set<string>();
  const words = text.split(/\s+/);
  const end = words.findIndex((word) => seen.add(word.toLocaleLowerCase("en-US")).size > 12);
  return end < 0 ? text : words.slice(0, end).join(" ");
}

function useWorkspaceResults(
  workspace: SearchableWorkspace,
  term: string,
  on: boolean,
  turn: boolean,
  limit: number,
  archiveOverride: boolean | null,
) {
  const { session, state } = useAuth();
  const api = session.api();
  const owner = state.user?.id;
  const q = searchedWords(term);
  const active = on && !!owner && q.length > 0;
  // Notes keeps no archive, so there is nothing to ask about.
  const asks = active && archiveOverride === null && workspace !== "notes";
  // The preference is re-read for each search session so a change made in Settings applies at once.
  const settings = useQuery({
    queryKey: ["workspace-search", owner, "settings", workspace],
    queryFn: () => api.getWorkspaceSettings(workspace as Exclude<typeof workspace, "notes">),
    enabled: asks,
    staleTime: 0,
    meta,
  });
  // An unreadable preference falls back to the server default, which includes archived records.
  const includeArchived =
    archiveOverride ?? settings.data?.preferences.includeArchivedInSearch ?? true;
  const results = useQuery({
    queryKey: ["workspace-search", owner, workspace, q, limit, includeArchived],
    queryFn: ({ signal }) =>
      api.searchWorkspace(workspace, { q, kind: "content", limit, includeArchived }, signal),
    enabled: active && turn && !(asks && settings.isPending),
    // Private previews are not kept after the search surface lets go of them.
    staleTime: 0,
    gcTime: 0,
    meta,
  });
  return {
    workspace,
    on,
    includeArchived,
    settled: !active || results.isSuccess || results.isError,
    failed: active && results.isError,
    failedAt: results.errorUpdatedAt,
    // The server answered: a busy, rate-limited or rejected search is not a connection problem.
    answered: results.error instanceof ApiClientError,
    denied: results.error instanceof ApiClientError && results.error.status === 403,
    items: active ? (results.data?.items ?? []) : [],
    more: active && results.data?.nextOffset != null,
    partial: active && results.data?.coverage === "without_message_text",
    refetch: results.refetch,
  };
}

/**
 * Real results from each workspace's search route, grouped by workspace.
 *
 * The API admits one search per account at a time and a newer queued search replaces an older
 * one, so workspaces are asked one after another, never in parallel. Failed workspaces are named in
 * one Sonner error per pass and leave the other groups in place; a workspace the account may not
 * search is reported as denied and is not asked again.
 */
export function useWorkspaceSearch(
  scope: readonly SearchableWorkspace[],
  typed: string,
  archiveOverride: boolean | null,
) {
  const text = typed.trim();
  const [term, setTerm] = useState("");
  useEffect(() => {
    if (!text) return setTerm("");
    const timer = setTimeout(() => setTerm(text), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const limit = scope.length > 1 ? 5 : 20;
  const has = (workspace: SearchableWorkspace) => scope.includes(workspace);
  const tasks = useWorkspaceResults("tasks", term, has("tasks"), true, limit, archiveOverride);
  const finances = useWorkspaceResults(
    "finances",
    term,
    has("finances"),
    tasks.settled,
    limit,
    archiveOverride,
  );
  const calendar = useWorkspaceResults(
    "calendar",
    term,
    has("calendar"),
    tasks.settled && finances.settled,
    limit,
    archiveOverride,
  );
  const notes = useWorkspaceResults(
    "notes",
    term,
    has("notes"),
    tasks.settled && finances.settled && calendar.settled,
    limit,
    archiveOverride,
  );
  // Mail holds the most text, so it is asked last and never holds up the others.
  const mail = useWorkspaceResults(
    "mail",
    term,
    has("mail"),
    tasks.settled && finances.settled && calendar.settled && notes.settled,
    limit,
    archiveOverride,
  );
  const slots = [tasks, mail, finances, calendar, notes].filter((slot) => slot.on);
  // A term still inside the debounce window has no results of its own yet.
  const current = term === text;
  const groups: WorkspaceSearchGroup[] = slots.map((slot) => ({
    workspace: slot.workspace,
    status:
      !current || !slot.settled
        ? "waiting"
        : slot.failed
          ? slot.denied
            ? "denied"
            : "failed"
          : "ready",
    items: current ? slot.items : [],
    more: current && slot.more,
    partial: current && slot.partial,
  }));
  const failed =
    current && slots.every((slot) => slot.settled) ? slots.filter((s) => s.failed) : [];
  // One signature per finished pass: it changes when a workspace fails again, not on re-render.
  const failure = failed.map((slot) => `${slot.workspace}:${slot.failedAt}`).join(" ");
  const message = searchFailureMessage(failed);
  useEffect(() => {
    if (failure && message) actionToast(message).error({ id: feedback });
  }, [failure, message]);
  return {
    groups,
    searching: !!text && groups.some((group) => group.status === "waiting"),
    includeArchived: slots.every((slot) => slot.includeArchived),
    /** Failed workspaces are asked again in order, for the same one-at-a-time reason. */
    retry: async () => {
      actionToast("Searching again…").loading({ id: feedback });
      let again = false;
      for (const slot of slots)
        if (slot.failed && !slot.denied) again = (await slot.refetch()).isError || again;
      // A workspace that failed again replaces this toast with the failure above.
      if (!again) actionToast("Search updated").success({ id: feedback });
    },
  };
}
