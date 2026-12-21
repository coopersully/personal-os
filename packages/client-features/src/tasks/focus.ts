import { idSchema, type Task } from "@personal-os/domain";
import { type ClientSessionScope, sameClientSessionScope } from "../session/scope.js";

/** Supply a fresh scoped task read on return. A saved timer never grants access. */
export type TaskFocusContext = {
  currentScope: ClientSessionScope | null;
  selection: {
    scope: ClientSessionScope;
    task: Pick<Task, "id" | "lifecycle" | "deletedAt" | "completedAt" | "estimateMinutes">;
  } | null;
  taskId: string;
  sessionId: string;
  nowMs: number;
};

const commands = ["pause", "interrupt", "resume", "start-break", "start-work", "end"] as const;
export type TaskFocusCommand = (typeof commands)[number];
type FocusEvent = Readonly<{ kind: TaskFocusCommand | "completed-elsewhere"; atMs: number }>;

/** Only transitions are recorded. Rendering a timer never appends a tick or saves task content. */
export type TaskFocusSnapshot = Readonly<{
  version: 1;
  sessionId: string;
  accountId: string;
  origin: string;
  taskId: string;
  startedAtMs: number;
  workMinutes: number | null;
  breakMinutes: number | null;
  events: readonly FocusEvent[];
}>;

type Timer = {
  phase: "work" | "break";
  status: "running" | "paused" | "interrupted" | "expired" | "ended" | "completed-elsewhere";
  remainingMs: number | null;
  workMs: number;
  breakMs: number;
  pausedMs: number;
  interruptedMs: number;
};

export type TaskFocusResult =
  | { ok: true; timer: Readonly<Timer>; snapshot: TaskFocusSnapshot }
  | { ok: false; reason: "unavailable" | "invalid" | "already-ended" | "invalid-transition" };

const unavailable = { ok: false, reason: "unavailable" } as const;
const invalid = { ok: false, reason: "invalid" } as const;

function authorized({ currentScope, selection, sessionId, taskId }: TaskFocusContext) {
  if (
    !currentScope ||
    !selection ||
    !sameClientSessionScope(currentScope, selection.scope) ||
    !idSchema.safeParse(currentScope.accountId).success ||
    !idSchema.safeParse(taskId).success ||
    !idSchema.safeParse(sessionId).success ||
    selection.task.id !== taskId ||
    selection.task.deletedAt !== null ||
    (selection.task.lifecycle !== "open" && selection.task.lifecycle !== "completed")
  )
    return false;
  try {
    const url = new URL(currentScope.origin);
    return (
      (url.protocol === "https:" || url.protocol === "http:") && url.origin === currentScope.origin
    );
  } catch {
    return false;
  }
}

function validTime(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function validMinutes(value: unknown): value is number | null {
  return value === null || (validTime(value) && value > 0 && Number.isSafeInteger(value * 60_000));
}

function duration(minutes: number | null) {
  return minutes === null ? null : minutes * 60_000;
}

// Only this local accumulator changes. Pause and interruption preserve the phase's budget.
function elapse(timer: Timer, delta: number) {
  if (timer.status === "paused") timer.pausedMs += delta;
  if (timer.status === "interrupted") timer.interruptedMs += delta;
  if (timer.status !== "running") return;
  const elapsed = Math.min(delta, timer.remainingMs ?? delta);
  if (timer.phase === "work") timer.workMs += elapsed;
  else timer.breakMs += elapsed;
  if (timer.remainingMs !== null) {
    timer.remainingMs -= elapsed;
    if (timer.remainingMs === 0) timer.status = "expired";
  }
}

function ended(timer: Timer) {
  return timer.status === "ended" || timer.status === "completed-elsewhere";
}

function transition(timer: Timer, kind: FocusEvent["kind"], plan: TaskFocusSnapshot) {
  if (ended(timer)) return false;
  switch (kind) {
    case "end":
    case "completed-elsewhere":
      timer.status = kind === "end" ? "ended" : kind;
      return true;
    case "pause":
    case "interrupt":
      if (timer.status !== "running") return false;
      timer.status = kind === "pause" ? "paused" : "interrupted";
      return true;
    case "resume":
      if (timer.status !== "paused" && timer.status !== "interrupted") return false;
      timer.status = "running";
      return true;
    case "start-break":
    case "start-work": {
      const next = kind === "start-break" ? "break" : "work";
      if (
        timer.phase === next ||
        plan.breakMinutes === null ||
        (timer.status !== "running" && timer.status !== "expired")
      )
        return false;
      timer.phase = next;
      timer.remainingMs = duration(next === "work" ? plan.workMinutes : plan.breakMinutes);
      timer.status = "running";
      return true;
    }
  }
}

/** Omit workMinutes to use the task estimate. Pass null for an open session. */
export function startTaskFocus(
  context: TaskFocusContext,
  options: { workMinutes?: number | null; breakMinutes?: number } = {},
): TaskFocusResult {
  const { currentScope, selection, sessionId, taskId, nowMs } = context;
  if (!currentScope || selection?.task.lifecycle !== "open" || !authorized(context))
    return unavailable;
  const workMinutes =
    options.workMinutes === undefined ? selection.task.estimateMinutes : options.workMinutes;
  return advanceTaskFocus(
    {
      version: 1,
      sessionId,
      taskId,
      accountId: currentScope.accountId,
      origin: currentScope.origin,
      startedAtMs: nowMs,
      workMinutes,
      breakMinutes: options.breakMinutes ?? null,
      events: [],
    },
    context,
  );
}

/**
 * Restore or refresh without a command. Apply commands serially to the latest snapshot.
 * The host owns storage and must deduplicate any durable effects by sessionId.
 */
export function advanceTaskFocus(
  saved: unknown,
  context: TaskFocusContext,
  command?: TaskFocusCommand,
): TaskFocusResult {
  const { currentScope, selection, sessionId, taskId, nowMs } = context;
  if (!currentScope || !selection || !authorized(context)) return unavailable;
  if (!saved || typeof saved !== "object") return invalid;
  const row = saved as Partial<TaskFocusSnapshot>;
  if (
    row.accountId !== currentScope.accountId ||
    row.origin !== currentScope.origin ||
    row.taskId !== taskId ||
    row.sessionId !== sessionId
  )
    return unavailable;
  const { startedAtMs, workMinutes, breakMinutes } = row;
  if (
    row.version !== 1 ||
    !validTime(startedAtMs) ||
    !validTime(nowMs) ||
    startedAtMs > nowMs ||
    !validMinutes(workMinutes) ||
    !validMinutes(breakMinutes) ||
    !Array.isArray(row.events)
  )
    return invalid;

  // Rebuild from an allowlist, including each event, even for snapshots from another client.
  const events: FocusEvent[] = [];
  const snapshot: TaskFocusSnapshot = {
    version: 1,
    sessionId,
    taskId,
    accountId: currentScope.accountId,
    origin: currentScope.origin,
    startedAtMs,
    workMinutes,
    breakMinutes,
    events,
  };
  const timer: Timer = {
    phase: "work",
    status: "running",
    remainingMs: duration(workMinutes),
    workMs: 0,
    breakMs: 0,
    pausedMs: 0,
    interruptedMs: 0,
  };
  let cursor = startedAtMs;
  for (const event of row.events) {
    if (
      !event ||
      !validTime(event.atMs) ||
      event.atMs < cursor ||
      event.atMs > nowMs ||
      !(event.kind === "completed-elsewhere" || commands.includes(event.kind))
    )
      return invalid;
    elapse(timer, event.atMs - cursor);
    if (!transition(timer, event.kind, snapshot)) return invalid;
    events.push({ kind: event.kind, atMs: event.atMs });
    cursor = event.atMs;
  }
  if (ended(timer) && command) return { ok: false, reason: "already-ended" };
  if (selection.task.lifecycle === "completed") {
    const at = selection.task.completedAt === null ? nowMs : Date.parse(selection.task.completedAt);
    if (!validTime(at)) return invalid;
    // Keep the earliest terminal event. An offline stop can postdate completion on
    // another device, but a later completion must never extend an ended session.
    const atMs = Math.max(startedAtMs, Math.min(at, nowMs));
    if (!ended(timer) || atMs < cursor) {
      const before = events.filter((event) => event.atMs <= atMs);
      return advanceTaskFocus(
        {
          ...snapshot,
          events: [...before, { kind: "completed-elsewhere", atMs }],
        },
        context,
      );
    }
  }
  if (ended(timer)) return { ok: true, timer, snapshot };

  elapse(timer, nowMs - cursor);
  if (command !== undefined) {
    if (!transition(timer, command, snapshot)) return { ok: false, reason: "invalid-transition" };
    events.push({ kind: command, atMs: nowMs });
  }
  return { ok: true, timer, snapshot };
}
