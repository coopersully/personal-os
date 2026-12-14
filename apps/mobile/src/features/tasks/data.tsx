import { ApiClientError } from "@personal-os/api-client";
import { isReadFeedbackHeld } from "../../components/read-feedback-scope";
import { undoFeedback } from "../../components/undo-feedback";
import { refreshDueAlerts } from "../notifications/events";
import { allPages } from "./logic";

export {
  actOnItem,
  actWithUndo,
  allPages,
  type ItemAction,
  isOpen,
  itemKey,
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
import { useAuth } from "../auth/context";

const Search = createContext({ search: "", setSearch: (_value: string) => {} });
export function createMobileQueryClient() {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        // Authoritative denial invalidates this query's private data, even when a refresh owns its toast.
        // setState preserves the error without reset/refetch or clearing unrelated reads.
        if (error instanceof ApiClientError && (error.status === 401 || error.status === 403)) {
          query.setState({ data: undefined });
        }
        if (!query.meta?.scopedReadFeedback && !isReadFeedbackHeld(query))
          actionToast("Load records").error(errorMessage(error));
      },
    }),
    defaultOptions: {
      queries: { retry: false, staleTime: 30_000, gcTime: 300_000 },
      mutations: { retry: false },
    },
  });
}

export function MobileDataProvider({ children }: PropsWithChildren) {
  const [search, setSearch] = useState("");
  const [client] = useState(createMobileQueryClient);
  useEffect(() => () => client.clear(), [client]);
  return (
    <QueryClientProvider client={client}>
      <Search.Provider value={{ search, setSearch }}>{children}</Search.Provider>
    </QueryClientProvider>
  );
}
export const TaskSearchProvider = Search.Provider;
export const useTaskSearch = () => useContext(Search);
export function useTaskApi() {
  return useAuth().session.api();
}
export function errorMessage(error: unknown) {
  if (error instanceof ApiClientError && error.status === 409)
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
export function useTaskAction() {
  const { session } = useAuth();
  const client = useQueryClient();
  const refresh = async () => {
    // Native editor sheets remain mounted while dismissing. Mark their snapshots stale,
    // but do not refetch a just-trashed record until the editor is opened again.
    await client.invalidateQueries({ queryKey: ["tasks"], refetchType: "none" });
    await client.refetchQueries({
      queryKey: ["tasks"],
      type: "active",
      predicate: ({ queryKey }) =>
        queryKey[1] !== "detail" && queryKey[1] !== "container" && queryKey[1] !== "count",
    });
    // Navigation counts are one read per row; they catch up without holding the action open.
    // A first read still in flight was taken before this action and would otherwise be reused,
    // so it is dropped before the counts are read again.
    const counts = { queryKey: ["tasks", "count"], type: "active" } as const;
    void client.cancelQueries(counts).then(() => client.refetchQueries(counts));
  };
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  async function run<T>(
    copy: { title: string; pending: string },
    action: () => Promise<T>,
    onSuccess?: (value: T) => void,
    onError?: (error: unknown) => void,
    feedback?: (value: T) => { message: string; error?: boolean; canUndo?: boolean },
    undo?: (value: T) => Promise<unknown>,
  ) {
    if (lock.current) return false;
    lock.current = true;
    setPending(true);
    const epoch = session.epoch();
    const current = () => session.epoch() === epoch;
    const notice = actionToast(copy.title);
    const id = notice.loading(copy.pending);
    try {
      const value = await action();
      refreshDueAlerts();
      const result = feedback?.(value);
      if (!current()) {
        dismissToast(id);
        return false;
      }
      const options = {
        id,
        action: undefined,
        ...(undo &&
          result?.canUndo !== false &&
          undoFeedback(
            current,
            () => undo(value),
            () => {
              refreshDueAlerts();
              void refresh();
            },
          )),
      };
      if (result?.error) notice.error(result.message, options);
      else notice.success(result?.message ?? "Saved", options);
      onSuccess?.(value);
      await refresh();
      return true;
    } catch (error) {
      if (!current()) {
        dismissToast(id);
        return false;
      }
      notice.error(errorMessage(error), { id });
      onError?.(error);
      return false;
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return { pending, run };
}
