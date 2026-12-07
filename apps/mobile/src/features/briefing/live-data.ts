import { applyScheduleDecision } from "@personal-os/api-client/decisions";
import type {
  Reminder,
  Task,
  TodayGlance,
  TodayGlanceChecklistItem,
  TodayGlanceItem,
  TodayGlanceWorkspace,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type Href, router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { toast } from "sonner-native";
import { mobileAppOrigin, useAuth } from "../auth/context";
import { nativeLink } from "../links/parse";
import { offerLink } from "../links/pending";
import { errorMessage, useTaskAction } from "../tasks/data";
import { useTaskCompletion } from "../tasks/task-completion";

export const glanceKey = (owner: string | undefined) => ["today", owner, "glance"] as const;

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
 * Opens a glance row's record. Record links go through the same native-link contract as a
 * Universal Link (tasks and reminders to their editor, events to their detail, a conversation to
 * the reader); a workspace path without a record opens that workspace.
 */
export function openGlancePath(path: string) {
  const link = nativeLink(`${mobileAppOrigin}${path}`, mobileAppOrigin);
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
  const glance = useQuery({
    queryKey: glanceKey(owner),
    queryFn: () => api.getTodayGlance(),
    enabled: !!owner,
    staleTime: 30_000,
    refetchInterval: 60_000,
    meta: { scopedReadFeedback: true },
  });
  const latest = useRef(glance);
  latest.current = glance;
  const reread = () => client.invalidateQueries({ queryKey: glanceKey(owner) });

  useFocusEffect(
    useCallback(() => {
      if (!owner) return;
      void latest.current.refetch();
      const listener = AppState.addEventListener("change", (status) => {
        if (status === "active") void latest.current.refetch();
      });
      return () => listener.remove();
    }, [owner]),
  );

  // Pull to refresh: the native spinner shows progress; a failure throws so the page's refresh
  // control raises its one Sonner error. No loading or success toast.
  const pullFailure = useRef(0);
  const pull = async () => {
    const result = await latest.current.refetch();
    if (result.isError) {
      pullFailure.current = result.errorUpdatedAt;
      throw result.error;
    }
  };

  // A background reread that fails while cached data is on screen keeps that data and raises one
  // deduplicated, retryable Sonner error; recovery dismisses it silently.
  const feedbackId = `today-glance-${owner}`;
  const shown = useRef(false);
  const failed =
    glance.isError && !!glance.data && glance.errorUpdatedAt !== pullFailure.current;
  useEffect(() => {
    if (failed && !shown.current) {
      shown.current = true;
      toast.error("Today couldn’t refresh.", {
        id: feedbackId,
        description: "Showing what was last checked.",
        action: { label: "Retry", onClick: () => void latest.current.refetch() },
      });
    } else if (!failed && shown.current) {
      shown.current = false;
      toast.dismiss(feedbackId);
    }
  }, [failed, feedbackId]);
  useEffect(() => () => void toast.dismiss(feedbackId), [feedbackId]);

  /** "Couldn't check · Retry" is an explicit command, so it keeps the normal Sonner lifecycle. */
  const retrySource = async (workspace: TodayGlanceWorkspace) => {
    const name = workspaceName[workspace];
    const id = toast.loading(`Checking ${name}…`);
    const result = await latest.current.refetch();
    const source = result.data?.sources.find((entry) => entry.workspace === workspace);
    if (result.isError)
      toast.error(`Couldn’t check ${name}`, { id, description: errorMessage(result.error) });
    else if (source?.coverage === "covered") toast.success(`${name} checked`, { id });
    else
      toast.error(`${name} still couldn’t be checked`, {
        id,
        description: "Open Settings to reconnect it.",
        action: { label: "Settings", onClick: () => router.push(setupRoute[workspace]) },
      });
  };

  const taskCompletion = useTaskCompletion({ origin: { view: "today" } });
  const taskAction = useTaskAction();
  const [reading, setReading] = useState(false);
  const pending = taskCompletion.pending || taskAction.pending || reading;

  /** Reads the record's current revision; the glance carries ids, not revisions. */
  async function readTask(recordId: string, failure: string): Promise<Task | null> {
    setReading(true);
    try {
      return await api.getTask(recordId);
    } catch (error) {
      toast.error(failure, { description: errorMessage(error) });
      return null;
    } finally {
      setReading(false);
    }
  }

  /** Writes a reminder's completion with a ten-second Undo to the confirmed opposite state. */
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
    await taskAction.run<Task>(
      "Reopening task…",
      () => api.reopenTask(task.id, { expectedRevision: task.revision }),
      () => void reread(),
      undefined,
      () => ({ message: "Task reopened" }),
      async (reopened) => {
        await api.completeTask(task.id, { expectedRevision: reopened.revision });
        await reread();
      },
    );
  }

  /** Agent-only decision stack: one yes/no answer through the schedule-proposal API. */
  const [deciding, setDeciding] = useState(false);
  async function decide(item: TodayGlanceItem, side: "accept" | "decline") {
    if (deciding || (item.workspace !== "tasks" && item.workspace !== "calendar")) return;
    setDeciding(true);
    const id = toast.loading("Saving decision…");
    try {
      const outcome = await applyScheduleDecision(
        api,
        { workspace: item.workspace, id: item.recordId },
        side,
      );
      if (outcome === "applied")
        toast.success(side === "accept" ? "Schedule updated" : "Proposal declined", { id });
      else if (outcome === "stale")
        toast.info("The decision changed. Check the latest proposal.", { id });
      else toast.error("Couldn’t confirm this decision. You can retry.", { id });
      await reread();
    } finally {
      setDeciding(false);
    }
  }

  return {
    owner,
    glance: glance.data as TodayGlance | undefined,
    loading: glance.isPending && !!owner,
    loadFailed: glance.isError && !glance.data,
    retryLoad: () => void glance.refetch(),
    pull,
    retrySource,
    complete,
    toggleChecklist,
    pending,
    decide,
    deciding,
  };
}
