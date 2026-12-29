import { ApiClientError } from "@personal-os/api-client";
import { applyScheduleDecision, undoScheduleDecision } from "@personal-os/api-client/decisions";
import {
  dayWords,
  type Reminder,
  type Task,
  type TodayGlance,
  type TodayGlanceChecklistItem,
  type TodayGlanceItem,
  type TodayGlanceSource,
  type TodayGlanceWorkspace,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type Href, router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { useShown, useShownInterval } from "../../navigation/shown";
import { mobileAppOrigin, useAuth } from "../auth/context";
import { awayZone, useRereadInZone } from "../calendar/shown-zone";
import type { DecisionResult } from "../decisions/decision-stack";
import { nativeLink, reminderPath } from "../links/parse";
import { offerLink } from "../links/pending";
import { refreshDueAlerts } from "../notifications/events";
import { errorMessage, refreshTaskReads, useTaskAction } from "../tasks/data";
import { useTaskCompletion } from "../tasks/task-completion";
import { forgetToday, readSavedToday, saveToday } from "./saved-today";

export const glanceKey = (owner: string | undefined) => ["today", owner, "glance"] as const;

const denied = (error: unknown) =>
  error instanceof ApiClientError && (error.status === 401 || error.status === 403);

/** Where a source that is not connected gets set up. */
export const setupRoute: Record<TodayGlanceWorkspace, Href> = {
  tasks: "/tasks",
  calendar: "/settings/calendar",
  mail: "/settings/mail",
  finances: "/finance-setup",
};

export const workspaceName: Record<TodayGlanceWorkspace, string> = {
  tasks: "Tasks",
  calendar: "Calendar",
  mail: "Mail",
  finances: "Finances",
};

/**
 * "6:10", or "yesterday 6:10" / "Dec 5 6:10" for an earlier day: the verdict line's clock style
 * for checked-at times, with the domain's day words.
 */
export const glanceClock = (at: string, timeZone: string, now: Date = new Date()) => {
  const checked = new Date(at);
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone })
    .format(checked)
    .replace(/\s?[AP]M$/, "");
  return `${dayWords(checked, now, timeZone)}${time}`;
};

/** A stale source is still syncing; it is not a failure and needs no reconnect advice. */
export function stillSyncingLine(
  source: Pick<TodayGlanceSource, "checkedAt">,
  timeZone: string,
  now: Date = new Date(),
) {
  return source.checkedAt
    ? `Still syncing · last checked ${glanceClock(source.checkedAt, timeZone, now)}`
    : "Still syncing · not checked yet";
}

/**
 * Checklist items that are not already a "Needs you" row. The same record never shows twice;
 * Needs you wins because it carries the reason and the urgency.
 */
export function distinctChecklist(glance: TodayGlance) {
  const needsYou = new Set(glance.needsYou.map((item) => item.recordId));
  return glance.checklist.filter((item) => !needsYou.has(item.recordId));
}

/**
 * Opens a glance row's record. Record links go through the same native-link contract as a
 * Universal Link (tasks and reminders to their editor, events to their detail, a conversation to
 * the reader); a workspace path without a record opens that workspace. Expo web mounts no link
 * opener, so there a record route is pushed directly and Mail opens the thread from its own URL.
 */
export function openGlancePath(path: string) {
  const link = nativeLink(`${mobileAppOrigin}${reminderPath(path)}`, mobileAppOrigin);
  if (link && Platform.OS === "web") {
    if (link.kind === "screen") return router.push(link.href);
    if (link.kind === "conversation") return router.push(path as Href);
  }
  if (link) return offerLink(link);
  router.push((path.split("?")[0] || "/") as Href);
}

/**
 * Today's single source: the server-built glance. The client never re-derives the verdict, and
 * every write goes through the owning workspace's own API.
 */
export function useTodayData() {
  const { session, state } = useAuth();
  const api = session.api();
  const owner = state.user?.id;
  const client = useQueryClient();
  // The account a write or reread started in; a late result never lands in another account.
  const scope = useRef(owner);
  useEffect(() => {
    scope.current = owner;
    return () => {
      scope.current = undefined;
    };
  }, [owner]);
  const glance = useQuery({
    queryKey: glanceKey(owner),
    // Times and "today" follow the clock the person reads, as in Calendar.
    queryFn: () => api.getTodayGlance(awayZone(state.user?.planningTimezone)),
    enabled: !!owner,
    staleTime: 30_000,
    refetchInterval: useShownInterval(60_000),
    meta: { scopedReadFeedback: true },
    // Query can ask for initial data again when a denial clears the cached answer, before the
    // effect below has removed the saved day. Never put that answer back.
    initialData: () =>
      denied(client.getQueryState(glanceKey(owner))?.error)
        ? undefined
        : readSavedToday(owner)?.glance,
    initialDataUpdatedAt: () => {
      // A clock change must not make an old copy newer than a denial received now.
      const saved = readSavedToday(owner);
      return saved ? Math.min(saved.savedAt, Date.now()) : undefined;
    },
  });
  const { data: read, dataUpdatedAt, error } = glance;
  useEffect(() => {
    if (read && owner) saveToday(owner, { glance: read, savedAt: dataUpdatedAt });
  }, [read, owner, dataUpdatedAt]);
  useEffect(() => {
    // An account that may no longer read the day keeps no copy of it.
    if (denied(error)) forgetToday();
  }, [error]);
  const latest = useRef(glance);
  latest.current = glance;
  useRereadInZone(glance.data?.timeZone, glance.refetch);
  const reread = () => client.invalidateQueries({ queryKey: glanceKey(owner) });

  useFocusEffect(
    useCallback(() => {
      if (!owner) return;
      // A stale saved day starts its own read on mount. Focus can share that request.
      void latest.current.refetch({ cancelRefetch: false });
      const listener = AppState.addEventListener("change", (status) => {
        if (status === "active") void latest.current.refetch();
      });
      return () => listener.remove();
    }, [owner]),
  );

  // Match the exact failed read already reported by an action. A separate background
  // failure can share its timestamp or Error instance, even while a source is syncing.
  const actionFailure = useRef<number | null>(null);
  const refetchForAction = async () => {
    const result = await latest.current.refetch();
    if (result.isError && scope.current === owner) {
      actionFailure.current = result.errorUpdateCount;
    }
    return result;
  };

  // The native spinner shows progress and the refresh control raises its one Sonner error.
  const pull = async () => {
    const result = await refetchForAction();
    if (result.isError) throw result.error;
  };

  // A background reread that fails while cached data is on screen keeps that data and raises one
  // deduplicated, retryable Sonner error; recovery dismisses it silently.
  const feedbackId = `today-glance-${owner}`;
  const shown = useRef(false);
  const failed = glance.isError && !!glance.data;
  // Only the page on screen says what failed. Opened again, it says so then.
  const onScreen = useShown();
  useEffect(() => {
    if (failed && actionFailure.current === glance.errorUpdateCount) return;
    if (failed && onScreen && !shown.current) {
      shown.current = true;
      actionToast("Today couldn’t refresh.").problem({
        id: feedbackId,
        description: "Showing what was last checked.",
        action: { label: "Retry", onClick: () => void latest.current.refetch() },
      });
    } else if (!failed && shown.current) {
      shown.current = false;
      dismissToast(feedbackId);
    }
  }, [failed, feedbackId, glance.errorUpdateCount, onScreen]);
  useEffect(
    () => () => {
      actionFailure.current = null;
      shown.current = false;
      dismissToast(feedbackId);
    },
    [feedbackId],
  );

  /**
   * Asks the owning workspace to sync where the client can, and says whether a source needs the
   * person to reconnect it. A sync that fails to start still rereads the glance.
   */
  async function syncWorkspace(workspace: TodayGlanceWorkspace) {
    try {
      if (workspace === "mail" || workspace === "calendar") {
        const accounts = (await api.listConnectors()).filter((account) =>
          workspace === "mail" ? account.mailEnabled : account.calendarEnabled,
        );
        const reconnect = accounts.filter((account) => account.health.state === "reconnect");
        await Promise.allSettled(
          accounts
            .filter((account) => !reconnect.includes(account))
            .map((account) => api.syncConnector(account.id)),
        );
        return { reconnect: reconnect.length > 0 };
      }
      if (workspace === "finances") {
        const { accounts } = await api.listFinanceAccounts();
        const links = new Map<string, string>();
        for (const account of accounts)
          if (account.provider === "plaid" && account.status === "connected")
            links.set(account.providerConnectionId ?? account.id, account.id);
        await Promise.allSettled([...links.values()].map((id) => api.syncFinanceAccount(id)));
        return { reconnect: accounts.some((account) => account.status === "needs_reauth") };
      }
    } catch {
      // The reread below reports the source honestly either way.
    }
    return { reconnect: false };
  }

  /** Workspaces with a retry in flight; a double tap starts one sync and one toast, not two. */
  const retrying = useRef(new Set<TodayGlanceWorkspace>());

  /** "Couldn't check · Retry" is an explicit command, so it keeps the normal Sonner lifecycle. */
  const retrySource = async (workspace: TodayGlanceWorkspace) => {
    if (retrying.current.has(workspace)) return;
    retrying.current.add(workspace);
    try {
      await runRetrySource(workspace);
    } finally {
      retrying.current.delete(workspace);
    }
  };

  async function runRetrySource(workspace: TodayGlanceWorkspace) {
    const started = owner;
    const name = workspaceName[workspace];
    const id = actionToast(`Checking ${name}…`).loading();
    const { reconnect } = await syncWorkspace(workspace);
    if (scope.current !== started) return void dismissToast(id);
    const result = await refetchForAction();
    if (scope.current !== started) return void dismissToast(id);
    const source = result.data?.sources.find((entry) => entry.workspace === workspace);
    if (result.isError)
      actionToast(`Couldn’t check ${name}`).error({ id, description: errorMessage(result.error) });
    else if (!source || source.coverage === "covered")
      actionToast(`${name} checked`).success({ id });
    else if (source.coverage === "stale")
      actionToast(`${name} is still syncing`).info({
        id,
        description: stillSyncingLine(source, result.data?.timeZone ?? "UTC"),
      });
    else if (reconnect || source.coverage === "not_connected" || source.coverage === "no_access")
      actionToast(`${name} needs to be reconnected`).problem({
        id,
        description: "Open Settings to reconnect it.",
        action: { label: "Settings", onClick: () => router.push(setupRoute[workspace]) },
      });
    else
      actionToast(`${name} still couldn’t be checked`).error({
        id,
        description: "nohmi will keep trying. You can retry later.",
      });
  }

  /** The initial-load "Try again" is an explicit refresh: one toast from loading to outcome. */
  const retryLoad = async () => {
    const started = owner;
    const id = actionToast("Checking your day…").loading();
    const result = await refetchForAction();
    if (scope.current !== started) return void dismissToast(id);
    if (result.isError)
      actionToast("Today still couldn’t load").error({
        id,
        description: errorMessage(result.error),
      });
    else actionToast("Today is up to date").success({ id });
  };

  const taskCompletion = useTaskCompletion({ origin: { view: "today" } });
  const taskAction = useTaskAction();
  const [reading, setReading] = useState(false);
  const [reopening, setReopening] = useState(false);
  const pending = taskCompletion.pending || taskAction.pending || reading || reopening;

  /** Reads the record's current revision; the glance carries ids, not revisions. */
  async function readTask(recordId: string, failure: string): Promise<Task | null> {
    setReading(true);
    try {
      return await api.getTask(recordId);
    } catch (error) {
      actionToast(failure).error({ description: errorMessage(error) });
      return null;
    } finally {
      setReading(false);
    }
  }

  /** Writes a reminder's completion with an Undo to the confirmed opposite state. */
  const setReminder = (recordId: string, completed: boolean) =>
    taskAction.run<Reminder>(
      completed ? "Completing reminder…" : "Reopening reminder…",
      async () => {
        const current = await api.getReminder(recordId);
        return api.completeReminder(recordId, completed, current.updatedAt);
      },
      () => void reread(),
      undefined,
      () => ({ message: completed ? "Reminder completed" : "Reminder reopened" }),
      async (reminder) => {
        await api.completeReminder(recordId, !completed, reminder.updatedAt);
        await reread();
      },
    );

  /** Completes a task or reminder in place; tasks use the shared Tasks completion contract. */
  async function complete(target: { kind: string; recordId: string }) {
    if (pending) return;
    if (target.kind === "reminder") {
      await setReminder(target.recordId, true);
      return;
    }
    if (target.kind !== "task") return;
    const task = await readTask(target.recordId, "Couldn’t complete this task");
    if (task) await taskCompletion.complete(task);
  }

  /**
   * Tasks daily-checklist seam. The real Tasks daily checklist decides which items appear (the
   * glance's `checklist`); Today only reflects them and writes through Tasks. Checking uses the
   * same completion path as "needs you"; unchecking reopens the record, each with Undo.
   */
  async function toggleChecklist(item: TodayGlanceChecklistItem) {
    if (pending) return;
    if (!item.done) return complete(item);
    if (item.kind === "reminder") {
      await setReminder(item.recordId, false);
      return;
    }
    const task = await readTask(item.recordId, "Couldn’t reopen this task");
    if (!task) return;
    await reopen(task);
  }

  /**
   * Reopens a checked task with one Sonner toast. Its Undo completes the reopened revision
   * through the shared Tasks completion contract, which owns that toast and its own Undo.
   */
  async function reopen(task: Task) {
    const started = owner;
    setReopening(true);
    const id = actionToast("Reopening task…").loading();
    try {
      const reopened = await api.reopenTask(task.id, { expectedRevision: task.revision });
      refreshDueAlerts();
      if (scope.current !== started) return void dismissToast(id);
      let used = false;
      actionToast("Task reopened").success({
        id,
        action: {
          label: "Undo",
          onClick: () => {
            if (used) return;
            used = true;
            void taskCompletion.complete(reopened);
          },
        },
      });
    } catch (error) {
      if (scope.current !== started) return void dismissToast(id);
      actionToast("Couldn’t reopen this task").error({ id, description: errorMessage(error) });
    } finally {
      setReopening(false);
      if (scope.current === started) await Promise.all([reread(), refreshTaskReads(client)]);
    }
  }

  /**
   * Agent-only decision stack: one yes/no answer through the schedule-proposal API. The shared
   * DecisionStack owns the one Sonner toast, whose Undo reopens the proposal (and moves an
   * accepted task or event back) through the server's short undo window.
   */
  const [deciding, setDeciding] = useState(false);
  async function decide(
    item: TodayGlanceItem,
    side: "accept" | "decline",
  ): Promise<DecisionResult> {
    if (deciding || (item.workspace !== "tasks" && item.workspace !== "calendar"))
      return { outcome: "unconfirmed" };
    const started = owner;
    setDeciding(true);
    try {
      const card = {
        workspace: item.workspace,
        id: item.recordId,
        revision: item.decisionRevision,
      };
      const outcome = await applyScheduleDecision(api, card, side);
      if (scope.current !== started) return { outcome: "abandoned" };
      // The answer changes the decision queue, the proposal's record and its calendar.
      const settle = () =>
        Promise.all([
          reread(),
          client.invalidateQueries({ queryKey: ["decisions", started] }),
          client.invalidateQueries({ queryKey: ["calendar", started] }),
          client.invalidateQueries({ queryKey: ["tasks"] }),
        ]);
      await settle();
      if (scope.current !== started) return { outcome: "abandoned" };
      if (outcome !== "applied") return { outcome };
      return {
        outcome,
        title: side === "accept" ? "Schedule updated" : "Proposal declined",
        undo: async () => {
          if (scope.current !== started) return "refused";
          const undone = await undoScheduleDecision(api, card);
          if (scope.current === started) await settle();
          return undone;
        },
      };
    } finally {
      setDeciding(false);
    }
  }

  return {
    owner,
    glance: glance.data as TodayGlance | undefined,
    updatedAt: dataUpdatedAt,
    accessDenied: denied(error),
    loading: glance.isPending && !!owner,
    loadFailed: glance.isError && !glance.data,
    retryLoad,
    pull,
    retrySource,
    complete,
    toggleChecklist,
    pending,
    decide,
    deciding,
  };
}
