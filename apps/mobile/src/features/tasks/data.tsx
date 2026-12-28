import { ApiClientError, isConflict } from "@personal-os/api-client";
import { isReadFeedbackHeld, ownReadFailure } from "../../components/read-feedback-scope";
import { RefreshClient } from "../../components/refresh-context";
import { isOffScreen } from "../../navigation/on-screen";
import { refreshDueAlerts } from "../notifications/events";
import { allPages } from "./logic";

export {
  actOnItem,
  actWithUndo,
  allPages,
  type ItemAction,
  isOpen,
  itemKey,
  planWithUndo,
  uniqueItems,
} from "./logic";

import {
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { clearPageProblem } from "../../components/feedback-store";
import { useAuth } from "../auth/context";
import {
  bindQueryClientSession,
  queryClientSession,
  useQueryClientSession,
} from "../auth/query-session";

const readProblem = (hash: string) => `read:${hash}`;

/**
 * A dropped connection, a read that ran out of time or a server that stumbled is worth asking once
 * more before the page says it could not load. Anything the server decided is final, and so is an
 * error of the app's own, such as a session that changed.
 */
export function shouldRetryRead(failures: number, error: unknown) {
  if (failures > 0) return false;
  if (error instanceof ApiClientError) return error.status >= 500;
  return error instanceof Error && (error.name === "AbortError" || error instanceof TypeError);
}

const Search = createContext({ search: "", setSearch: (_value: string) => {} });
export function createMobileQueryClient() {
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        // Authoritative denial invalidates this query's private data, even when a refresh owns its toast.
        // setState preserves the error without reset/refetch or clearing unrelated reads.
        if (error instanceof ApiClientError && (error.status === 401 || error.status === 403)) {
          query.setState({ data: undefined });
        }
        // A rejected session ends its scope once; scoped reads of it are discarded.
        if (error instanceof ApiClientError && error.status === 401)
          queryClientSession(client)?.reject();
        if (query.meta?.showsNotFound && error instanceof ApiClientError && error.status === 404)
          return;
        if (isReadFeedbackHeld(query)) ownReadFailure(error);
        else if (!query.meta?.scopedReadFeedback && !isOffScreen(query.queryKey))
          actionToast(errorMessage(error)).problem({
            id: readProblem(query.queryHash),
            action: { label: "Retry", onClick: () => void query.fetch().catch(() => {}) },
          });
      },
      onSuccess: (_data, query) => {
        clearPageProblem(readProblem(query.queryHash));
      },
    }),
    defaultOptions: {
      queries: {
        retry: shouldRetryRead,
        retryDelay: 1_000,
        staleTime: 30_000,
        gcTime: 300_000,
      },
      mutations: { retry: false },
    },
  });
  bindQueryClientSession(client);
  return client;
}

export function MobileDataProvider({ children }: PropsWithChildren) {
  const [search, setSearch] = useState("");
  const [client] = useState(createMobileQueryClient);
  useQueryClientSession(client);
  useEffect(() => () => client.clear(), [client]);
  return (
    <QueryClientProvider client={client}>
      <RefreshClient.Provider value={client}>
        <Search.Provider value={{ search, setSearch }}>{children}</Search.Provider>
      </RefreshClient.Provider>
    </QueryClientProvider>
  );
}
export const TaskSearchProvider = Search.Provider;
export const useTaskSearch = () => useContext(Search);
export function useTaskApi() {
  return useAuth().session.api();
}
/** The server's own words when a list or project's name is already used. */
export const takenName = (error: unknown) =>
  isConflict(error) && /with that name already exists/.test(error.message);
export function errorMessage(error: unknown) {
  if (takenName(error)) return "That name is already used. Choose another.";
  if (isConflict(error))
    return "This changed elsewhere. Refresh the record before trying again; your draft is still here.";
  if (error instanceof ApiClientError && error.status < 500) return error.message;
  return "Couldn’t confirm the result. Check your connection and refresh before retrying.";
}
export function useTaskResources() {
  const api = useTaskApi();
  const lists = useQuery({
    queryKey: ["tasks", "lists"],
    queryFn: () => allPages((cursor) => api.listTaskLists({ limit: 100, cursor })),
  });
  const projects = useQuery({
    queryKey: ["tasks", "projects"],
    queryFn: () => allPages((cursor) => api.listTaskProjects({ limit: 100, cursor })),
  });
  const settings = useQuery({
    queryKey: ["tasks", "settings"],
    queryFn: () => api.getWorkspaceSettings("tasks"),
  });
  return { lists, projects, settings };
}
/**
 * Calendar's today answer counts dated tasks (must-dos, deadlines, free time), so a task change
 * rereads it too. Its key is `["calendar", owner, epoch, "today"]`.
 */
export function refreshCalendarToday(client: QueryClient) {
  return client.invalidateQueries({
    predicate: ({ queryKey }) => queryKey[0] === "calendar" && queryKey[3] === "today",
  });
}
/**
 * Rereads the task workspace after a confirmed change. Native editor sheets remain mounted
 * while dismissing, so their snapshots are marked stale but a just-trashed record is not
 * refetched until the editor opens again. Navigation counts are one read per row; they catch
 * up without holding the action open, and a count read still in flight was taken before the
 * change, so it is dropped before the counts are read again.
 */
export async function refreshTaskReads(client: QueryClient) {
  void refreshCalendarToday(client);
  await client.invalidateQueries({ queryKey: ["tasks"], refetchType: "none" });
  await client.refetchQueries({
    queryKey: ["tasks"],
    type: "active",
    predicate: ({ queryKey }) =>
      queryKey[1] !== "detail" && queryKey[1] !== "container" && queryKey[1] !== "count",
  });
  const counts = { queryKey: ["tasks", "count"], type: "active" } as const;
  void client.cancelQueries(counts).then(() => client.refetchQueries(counts));
}
export function useTaskAction() {
  const client = useQueryClient();
  const refresh = () => refreshTaskReads(client);
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  async function run<T, U = unknown>(
    label: string,
    action: () => Promise<T>,
    onSuccess?: (value: T) => void,
    /** Returns true when the page answers the failure itself, so no notice repeats it. */
    onError?: (error: unknown) => unknown,
    /** `unseen` is for a result this page does not show, such as a saved template. */
    feedback?: (value: T) => { message: string; error?: boolean; unseen?: boolean },
    undo?: (value: T) => Promise<U>,
    /** Says what Undo did when it can leave something in place. */
    undone?: (result: U) => string,
  ) {
    if (lock.current) return false;
    lock.current = true;
    setPending(true);
    const id = actionToast(label).loading();
    try {
      const value = await action();
      refreshDueAlerts();
      const result = feedback?.(value);
      let used = false;
      const undoAction = undo
        ? {
            label: "Undo",
            onClick: () => {
              if (used) return;
              used = true;
              const undoId = actionToast("Undoing…").loading();
              void undo(value)
                .then((undoResult) =>
                  actionToast(undone?.(undoResult) ?? "Action undone").success({ id: undoId }),
                )
                .catch((error: unknown) => actionToast(errorMessage(error)).error({ id: undoId }))
                .finally(() => {
                  refreshDueAlerts();
                  void refresh();
                });
            },
          }
        : undefined;
      const options = { id, action: undoAction };
      if (result?.error) actionToast(result.message).error(options);
      else actionToast(result?.message ?? "Saved")[result?.unseen ? "unseen" : "success"](options);
      onSuccess?.(value);
      await refresh();
      return true;
    } catch (error) {
      if (onError?.(error) === true) dismissToast(id);
      else actionToast(errorMessage(error)).error({ id });
      return false;
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return { pending, run };
}
