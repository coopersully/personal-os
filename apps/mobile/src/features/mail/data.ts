import { ApiClientError } from "@personal-os/api-client";
import { MAIL_MESSAGE_RESOURCE, resourceQueryMeta } from "@personal-os/client-features/query";
import {
  getDefaultWorkspacePreferences,
  type MailFiling,
  type MailListRules,
  type MailThreadSummary,
  mailThreadSummarySchema,
  parseMailSearch,
} from "@personal-os/domain";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { useShownInterval } from "../../navigation/shown";
import { useAuth } from "../auth/context";
import { useSettingsResource } from "../settings/data";
import {
  MAIL_PAGE_SIZE,
  type MailScope,
  mailboxFilterQuery,
  nextMailPage,
  planningZone,
  scopeTarget,
} from "./logic";

/** Mail reads own their feedback, so the shared read-error toast stays out of the way. */
const meta = { scopedReadFeedback: true };
/**
 * Message bodies, recipients and findings that quote them declare the shared memory-only
 * policy, so no persister writes them and nothing keeps them once the reader closes.
 */
export const messageMeta = { ...meta, ...resourceQueryMeta(MAIL_MESSAGE_RESOURCE) };

/** One read settles and throws when it failed, so pull-to-refresh can report it once. */
export async function confirmMailRead(read: Promise<{ isError: boolean }>) {
  if ((await read).isError) throw new Error("Mail read failed");
}

/** An explicit "Try again": one toast from loading to the confirmed outcome. */
export async function retryMailRead(read: () => Promise<{ isError: boolean }>) {
  const id = "mail-read-retry";
  actionToast("Loading mail…").loading({ id });
  try {
    await confirmMailRead(read());
    actionToast("Mail loaded").success({ id });
  } catch {
    actionToast("Couldn’t load mail.").problem({
      id,
      action: { label: "Retry", onClick: () => void retryMailRead(read) },
    });
  }
}

/** The signed-in person's Mail: their API, their id, and the time zone their days are read in. */
export function useMail() {
  const { session, state } = useAuth();
  return {
    api: session.api(),
    epoch: session.epoch?.() ?? 0,
    owner: state.user?.id,
    timeZone: planningZone(state.user?.planningTimezone),
  };
}

export function useMailUpkeep(poll = false) {
  const { api, owner } = useMail();
  return useQuery({
    queryKey: ["mail", owner, "managed-hosts"],
    queryFn: () => api.getManagedMailHostSetup(),
    enabled: !!owner,
    refetchInterval: useShownInterval(poll ? 5000 : false),
    meta: { scopedReadFeedback: true },
  });
}

/**
 * Body-free thread summaries for one scope. Search runs on the server so it covers mail that has
 * not been paged in; typing is debounced and each search keeps its own pages.
 */
export function useMailThreads(
  scope: MailScope,
  search: string,
  accountIds: string[] = [],
  enabled = true,
  listId?: string,
  /** `all` for the whole inbox, `sorted` for Main, `filed` for Updates. */
  rules?: MailListRules,
  /** One kind of update. */
  filing?: MailFiling,
) {
  const { api, owner, epoch } = useMail();
  const typed = search.trim();
  const target = scopeTarget(scope);
  const context = JSON.stringify([
    owner,
    epoch,
    target,
    accountIds,
    parseMailSearch(typed).account,
    listId,
    rules,
    filing,
    enabled,
  ]);
  const [settled, setQuery] = useState({ typed, context });
  // Never send an old term during a session or inbox switch, or after clearing a search.
  const query = typed && settled.context === context ? settled.typed : typed;
  useEffect(() => {
    const timer = setTimeout(() => setQuery({ typed, context }), 250);
    return () => clearTimeout(timer);
  }, [typed, context]);
  const threads = useInfiniteQuery({
    queryKey: [
      "mail",
      owner,
      "summaries",
      target,
      query,
      ...(accountIds.length || !enabled ? [accountIds] : []),
      ...(query ? [{ epoch }] : []),
      ...(listId ? [{ listId }] : []),
      ...(rules ? [{ rules, ...(filing && { filing }) }] : []),
      ...(scope.kind === "scheduled" ? [{ mailboxes: scope.mailboxIds }] : []),
      ...(scope.kind === "mailbox" && scope.filter ? [{ filter: scope.filter }] : []),
    ],
    meta: query ? messageMeta : meta,
    enabled: !!owner && enabled,
    initialPageParam: undefined as ReturnType<typeof nextMailPage>,
    queryFn: async ({ pageParam }) => {
      const pagination = {
        limit: MAIL_PAGE_SIZE,
        ...(listId ? { listId } : {}),
        ...(rules ? { rules } : {}),
        ...(filing ? { filing } : {}),
        ...(query ? { query, ...(accountIds.length ? { accountIds } : {}) } : {}),
        ...pageParam,
      };
      if (scope.kind === "scheduled") {
        const pages = await Promise.all(
          scope.mailboxIds.map((mailboxId) =>
            api.listMailThreadSummaries({ mailboxId, ...pagination }),
          ),
        );
        // Each mailbox uses the same descending (time, id) cursor. Keep one combined page.
        return [...new Map(pages.flat().map((row) => [row.id, row])).values()]
          .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt) || b.id.localeCompare(a.id))
          .slice(0, MAIL_PAGE_SIZE);
      }
      return api.listMailThreadSummaries({
        ...(scope.kind === "mailbox"
          ? { mailboxId: scope.mailboxId, ...mailboxFilterQuery(scope.filter) }
          : scope.kind !== "starred" && scope.kind !== "snoozed" && scope.kind !== "unread"
            ? { mailboxRole: scope.kind }
            : { [scope.kind]: true }),
        ...(accountIds.length && scope.kind !== "mailbox" ? { accountIds } : {}),
        ...pagination,
      });
    },
    getNextPageParam: nextMailPage,
  });
  // Covers the typing pause and the server read, so a search never looks idle while in flight.
  const searching =
    typed !== query || (!!query && threads.isFetching && !threads.isFetchingNextPage);
  return { threads, query, searching };
}

/**
 * Who needs the person, who they are waiting on and what was handled, by name. It counts with the
 * same plain rules as the inbox status line, so the two always agree.
 */
export function useMailGlance(enabled: boolean) {
  const { api, owner } = useMail();
  return useQuery({
    queryKey: ["mail", owner, "glance"],
    meta,
    enabled: !!owner && enabled,
    queryFn: () => api.getMailGlance(),
  });
}

/** Connected Mail accounts with their mailboxes and unread counts. */
export function useMailAccounts() {
  const { api, owner } = useMail();
  return useQuery({
    queryKey: ["mail", owner, "accounts"],
    meta,
    enabled: !!owner,
    queryFn: async () => (await api.getMailSetupContext()).accounts,
  });
}

/**
 * Message bodies are read on demand and held only while the reader is open: no cache time, so
 * closing the reader discards them and nothing but summaries outlives a screen.
 */
export function useMailMessages(threadId: string) {
  const { api, owner } = useMail();
  return useQuery({
    queryKey: ["mail", owner, "messages", threadId],
    meta: messageMeta,
    enabled: !!owner,
    queryFn: () => api.listMailMessages(threadId, "rich"),
    gcTime: MAIL_MESSAGE_RESOURCE.freshness.gcTimeMs,
    staleTime: MAIL_MESSAGE_RESOURCE.freshness.staleTimeMs,
  });
}

/**
 * What a conversation comes down to. The email reads fine without it, so a failure stays silent.
 */
export function useMailBrief(threadId: string) {
  const { api, owner } = useMail();
  return useQuery({
    queryKey: ["mail", owner, "brief", threadId],
    meta: { ...messageMeta, scopedReadFeedback: true },
    enabled: !!owner,
    queryFn: () => api.getMailBrief(threadId),
    retry: false,
    gcTime: MAIL_MESSAGE_RESOURCE.freshness.gcTimeMs,
    staleTime: MAIL_MESSAGE_RESOURCE.freshness.staleTimeMs,
  });
}

/**
 * The findings reads made for an action that reports its own outcome, by cached query. Each is
 * known by the query's failure count: `after` is the count when the read began, and `failure`
 * the count of the failure that read itself ended in (`null` when it ended in none), unset while
 * the read is in flight.
 */
const ownedReads = new WeakMap<object, { after: number; failure?: number | null }[]>();

/**
 * What the steward recorded about one conversation. It quotes the conversation, so like the
 * messages it is held only while the reader is open. `failedAt` is set while a failed read is
 * still unreported; `reread` reads again for an action that reports the outcome itself (an
 * answer, a pull), so a failure there never raises a second toast.
 */
export function useMailStewardship(threadId: string) {
  const { api, owner } = useMail();
  const client = useQueryClient();
  const queryKey = ["mail", owner, "stewardship", threadId];
  const query = useQuery({
    queryKey,
    meta: messageMeta,
    enabled: !!owner,
    queryFn: () => api.getMailThreadStewardship(threadId),
    gcTime: 0,
    staleTime: 0,
  });
  const cached = client.getQueryCache().find({ queryKey, exact: true });
  const reread = async () => {
    const owned: { after: number; failure?: number | null } = {
      after: cached?.state.errorUpdateCount ?? query.errorUpdateCount,
    };
    if (cached) ownedReads.set(cached, [...(ownedReads.get(cached) ?? []), owned]);
    let failure: number | null = null;
    try {
      const read = await query.refetch();
      if (read.isError && read.errorUpdateCount > owned.after) failure = read.errorUpdateCount;
      return read;
    } finally {
      owned.failure = failure;
    }
  };
  const failures = query.errorUpdateCount;
  // A query has one fetch at a time, so a failure that lands while the read is in flight is its
  // own. Once it settles, exactly the failure it ended in stays silent: a later read that fails
  // is reported, however soon after.
  const owned =
    cached &&
    ownedReads
      .get(cached)
      ?.some((read) =>
        read.failure === undefined ? failures > read.after : read.failure === failures,
      );
  const at = query.errorUpdatedAt;
  return { ...query, reread, failedAt: query.isError && !owned ? at : 0 };
}

/**
 * Reads one conversation the list has not loaded, as a body-free summary: the reader loads the
 * message text itself. One toast covers the wait and is dismissed once the conversation opens.
 */
export function useMailThreadRead() {
  const { api, owner } = useMail();
  const { session } = useAuth();
  return async (id: string): Promise<MailThreadSummary | null> => {
    const toastId = `mail-open-${owner}`;
    const epoch = session.epoch();
    actionToast("Opening conversation…").loading({ id: toastId });
    try {
      const thread = mailThreadSummarySchema.parse(await api.getMailThread(id));
      dismissToast(toastId);
      // A conversation that arrives after the account changed belongs to nobody on screen.
      return session.epoch() === epoch ? thread : null;
    } catch (error) {
      if (session.epoch() !== epoch) dismissToast(toastId);
      else if (error instanceof ApiClientError && error.status === 404)
        actionToast("This conversation is no longer available.").error({ id: toastId });
      else
        actionToast("Couldn’t open this conversation. Check your connection and try again.").error({
          id: toastId,
        });
      return null;
    }
  };
}

/**
 * The conversations behind rows that carry only an id, so those rows offer the same actions as the
 * list. What the list already has is used as it is. A row that can't be read keeps its tap.
 */
export function useNamedThreads(ids: readonly string[], listed: readonly MailThreadSummary[]) {
  const { api, owner } = useMail();
  const known = new Map(listed.map((thread) => [thread.id, thread]));
  const missing = ids.filter((id) => !known.has(id));
  const read = useQuery({
    queryKey: ["mail", owner, "named-threads", missing],
    enabled: !!owner && missing.length > 0,
    meta,
    queryFn: async () => {
      const results = await Promise.allSettled(missing.map((id) => api.getMailThread(id)));
      return results.flatMap((result) =>
        result.status === "fulfilled" ? [mailThreadSummarySchema.parse(result.value)] : [],
      );
    },
  });
  for (const thread of read.data ?? []) if (!known.has(thread.id)) known.set(thread.id, thread);
  return known;
}

/** Native tabs stay mounted; revalidate stale Mail reads on return and on foreground. */
export function useMailRevalidation() {
  const { owner } = useMail();
  const client = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (!owner) return;
      const refresh = () => {
        void client.refetchQueries({ queryKey: ["mail", owner], type: "active", stale: true });
      };
      refresh();
      const listener = AppState.addEventListener("change", (status) => {
        if (status === "active") refresh();
      });
      return () => listener.remove();
    }, [client, owner]),
  );
}

export const managedMailKey = (owner?: string) => ["mail", owner, "managed"] as const;

/**
 * The account's Mail conversation layout, shared with Settings: `split` keeps the reader beside
 * the list on a wide screen and `single` shows one at a time. A failed or pending read uses the
 * product default.
 */
export function useMailConversationLayout() {
  const settings = useSettingsResource(
    "workspace-mail",
    (api) => api.getWorkspaceSettings("mail"),
    true,
    true,
  );
  const preferences = settings.data?.workspace === "mail" ? settings.data.preferences : undefined;
  return (
    preferences?.mailConversationLayout ??
    getDefaultWorkspacePreferences("mail").mailConversationLayout
  );
}

/** How tall the inbox's rows are, and how much of the window the list takes beside an email. */
export function useMailListLook() {
  const settings = useSettingsResource(
    "workspace-mail",
    (api) => api.getWorkspaceSettings("mail"),
    true,
    true,
  );
  const { mailListDensity, mailListWidth } =
    settings.data?.workspace === "mail"
      ? settings.data.preferences
      : getDefaultWorkspacePreferences("mail");
  return { size: mailListDensity, width: mailListWidth };
}
