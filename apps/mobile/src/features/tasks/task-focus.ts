import { ApiClientError } from "@personal-os/api-client";
import {
  advanceTaskFocus,
  startTaskFocus,
  type TaskFocusCommand,
  type TaskFocusContext,
  type TaskFocusResult,
  type TaskFocusSnapshot,
  type TaskQueryScope,
} from "@personal-os/client-features/tasks";
import type { Task } from "@personal-os/domain";
import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useRef, useState } from "react";
import { actionToast } from "../../components/action-toast";
import { deleteItemAsync, getItemAsync, setItemAsync } from "./focus-storage";

/** A work length in minutes, or null for an open session. Breaks repeat only with a work length. */
export type TaskFocusPlan = { workMinutes: number | null; breakMinutes?: number };
export type TaskFocusPlanOption = { id: string; label: string; plan: TaskFocusPlan };
export type TaskFocusTimer = Extract<TaskFocusResult, { ok: true }>["timer"];

export const FOCUS_INTERVAL_PLAN: TaskFocusPlan = { workMinutes: 25, breakMinutes: 5 };

/** The estimate leads when there is one. A manual start never needs a recommendation. */
export function taskFocusPlanOptions(estimateMinutes: number | null): TaskFocusPlanOption[] {
  return [
    ...(estimateMinutes
      ? [
          {
            id: "estimate",
            label: `${estimateMinutes} min, your estimate`,
            plan: { workMinutes: estimateMinutes },
          },
        ]
      : []),
    { id: "intervals", label: "25 min with 5 min breaks", plan: FOCUS_INTERVAL_PLAN },
    { id: "open", label: "No timer", plan: { workMinutes: null } },
  ];
}

export function focusStorageKey(accountId: string) {
  // Secure Store keys allow only letters, digits, ".", "-" and "_".
  return `personal-os.task-focus.v1.${accountId.replace(/[^A-Za-z0-9._-]/g, "_")}`;
}

/** Minutes and seconds, with hours only once a session passes an hour. */
export function formatFocusClock(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

export function focusMinutesWorked(timer: TaskFocusTimer) {
  return Math.round(timer.workMs / 60_000);
}

type FocusTask = Pick<
  Task,
  "id" | "lifecycle" | "deletedAt" | "completedAt" | "estimateMinutes" | "revision"
>;
type Stored = { status: "loading" } | { status: "ready"; snapshot: TaskFocusSnapshot | null };

function parse(value: string | null): TaskFocusSnapshot | null {
  if (!value) return null;
  try {
    const row = JSON.parse(value) as Partial<TaskFocusSnapshot> | null;
    return row && typeof row === "object" && typeof row.taskId === "string"
      ? (row as TaskFocusSnapshot)
      : null;
  } catch {
    return null;
  }
}

/**
 * Runs one focus session per account on this device. Only transitions are saved; the clock is
 * recomputed from them, so a session survives sleep and restart. Ending or expiring a session never
 * completes the task, and a new estimate is only written after the person accepts it.
 */
export function useTaskFocus({
  task,
  scope,
  currentScope,
  updateEstimate,
  onTaskUpdated,
  now = Date.now,
}: {
  task: FocusTask | undefined;
  scope: TaskQueryScope | null;
  currentScope: () => TaskQueryScope | null;
  updateEstimate: (task: FocusTask, minutes: number) => Promise<Task>;
  onTaskUpdated: (task: Task) => void;
  now?: () => number;
}) {
  const [stored, setStored] = useState<Stored>({ status: "loading" });
  const [, setTick] = useState(0);
  const key = scope ? focusStorageKey(scope.accountId) : null;
  // Serialize writes so a fast pause and resume are saved in order.
  const writes = useRef(Promise.resolve());
  const reportedCompletion = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    setStored({ status: "loading" });
    if (!key) {
      setStored({ status: "ready", snapshot: null });
      return;
    }
    getItemAsync(key)
      .then((value) => live && setStored({ status: "ready", snapshot: parse(value) }))
      .catch(() => live && setStored({ status: "ready", snapshot: null }));
    return () => {
      live = false;
    };
  }, [key]);

  const persist = useCallback(
    (snapshot: TaskFocusSnapshot | null) => {
      setStored({ status: "ready", snapshot });
      if (!key) return;
      writes.current = writes.current
        .then(() => (snapshot ? setItemAsync(key, JSON.stringify(snapshot)) : deleteItemAsync(key)))
        .catch(() => {
          actionToast("Focus not saved").error("This session may not survive a restart.");
        });
    },
    [key],
  );

  const saved = stored.status === "ready" ? stored.snapshot : null;
  const context = useCallback(
    (sessionId: string): TaskFocusContext | null =>
      task && scope
        ? {
            currentScope: currentScope(),
            selection: { scope, task },
            taskId: task.id,
            sessionId,
            nowMs: now(),
          }
        : null,
    [task, scope, currentScope, now],
  );

  const ownSession = !!saved && !!task && saved.taskId === task.id;
  const otherTaskInFocus = !!saved && !!task && saved.taskId !== task.id;
  const ctx = ownSession && saved ? context(saved.sessionId) : null;
  const result = ctx && saved ? advanceTaskFocus(saved, ctx) : null;
  const timer = result?.ok ? result.timer : null;
  const active = !!timer && timer.status !== "ended" && timer.status !== "completed-elsewhere";

  // Re-render once a second while a clock is showing. Ticks are never saved.
  const ticking = active && timer?.status !== "interrupted" && timer?.status !== "paused";
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(id);
  }, [ticking]);

  // Completion on another device ends the session here without counting it as focus failure.
  const completedElsewhere = timer?.status === "completed-elsewhere" && saved ? saved : null;
  useEffect(() => {
    if (!completedElsewhere || reportedCompletion.current === completedElsewhere.sessionId) return;
    reportedCompletion.current = completedElsewhere.sessionId;
    persist(null);
    actionToast("Focus ended").info("This task was completed.");
  }, [completedElsewhere, persist]);

  const offerEstimate = (minutes: number, current: FocusTask) => {
    const id = actionToast("Focus ended").success({
      description: `You worked ${minutes} min. The task is still open.`,
      action: {
        label: `Set estimate to ${minutes} min`,
        onClick: () => {
          const update = actionToast("Update estimate");
          update.loading({ id, action: undefined, description: "Saving…" });
          const started = scope;
          updateEstimate(current, minutes)
            .then((updated) => {
              const live = currentScope();
              if (!started || !live || live.accountId !== started.accountId) return;
              onTaskUpdated(updated);
              update.success({ id, description: `Estimate is now ${minutes} min.` });
            })
            .catch((error: unknown) =>
              update.error({
                id,
                description:
                  error instanceof ApiClientError && error.status === 409
                    ? "This task changed. Your estimate was not updated."
                    : "Couldn't save the estimate. Try again from the task.",
              }),
            );
        },
      },
    });
  };

  const start = (plan: TaskFocusPlan) => {
    if (!task) return;
    const next = context(randomUUID());
    const started = next
      ? startTaskFocus(next, {
          workMinutes: plan.workMinutes,
          ...(plan.breakMinutes ? { breakMinutes: plan.breakMinutes } : {}),
        })
      : null;
    if (!started?.ok) {
      actionToast("Focus not started").error("This task can't be focused on right now.");
      return;
    }
    persist(started.snapshot);
  };

  const command = (kind: TaskFocusCommand) => {
    if (!saved || !ownSession || !task) return;
    const next = context(saved.sessionId);
    const advanced = next ? advanceTaskFocus(saved, next, kind) : null;
    // A repeated close or a stale button press changes nothing.
    if (!advanced?.ok) return;
    if (kind !== "end") return persist(advanced.snapshot);
    persist(null);
    const minutes = focusMinutesWorked(advanced.timer);
    if (minutes >= 1 && minutes !== task.estimateMinutes && task.lifecycle === "open")
      offerEstimate(minutes, task);
    else
      actionToast("Focus ended").success(
        minutes >= 1
          ? `You worked ${minutes} min. The task is still open.`
          : "The task is still open.",
      );
  };

  return {
    loading: stored.status === "loading",
    timer: active ? timer : null,
    snapshot: active ? saved : null,
    otherTaskInFocus,
    start,
    command,
    /** Ends another task's session without a summary, before starting this one. */
    replaceOther: () => persist(null),
  };
}
