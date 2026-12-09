import type {
  AccessScope,
  Calendar,
  CalendarEvent,
  ConnectionHealthState,
  FinanceAccount,
  FinanceBudgetStatus,
  ScheduleProposal,
  TodayGlance,
  TodayGlanceChecklistItem,
  TodayGlanceItem,
  TodayGlanceMoney,
  TodayGlanceNextEvent,
  TodayGlanceSource,
  TodayGlanceWorkspace,
} from "@personal-os/domain";
import {
  localDateAt,
  localDayRange,
  orderTodayGlanceItems,
  TODAY_GLANCE_CHECKLIST_LIMIT,
  TODAY_GLANCE_NEEDS_YOU_LIMIT,
  TODAY_GLANCE_VERSION,
  todayGlanceSchema,
  todayGlanceVerdict,
} from "@personal-os/domain";
import { AppError } from "./errors.js";
import type { Principal } from "./types.js";

/**
 * How old a provider's last successful sync may be before Today stops speaking for it.
 *
 * - Mail moves fastest and the person acts on it within the day. Push and IDLE keep a healthy
 *   inbox within minutes, and the periodic reconciliation runs well inside two hours, so a two-hour
 *   gap means delivery has stopped even when no error was recorded.
 * - Calendar changes less often and Google reconciles on a slower cadence; six hours still catches
 *   a feed that stopped before it hides a morning's changes.
 * - Bank data settles daily: Plaid refreshes institutions about once a day and many post overnight,
 *   so 36 hours allows one missed daily refresh before the money line and reviews are called stale.
 *
 * Local records (Tasks, Reminders, the nohmi calendar, manual finance accounts) are read directly
 * and are always current.
 */
export const TODAY_GLANCE_STALE_AFTER_MS = {
  mail: 2 * 60 * 60_000,
  calendar: 6 * 60 * 60_000,
  finances: 36 * 60 * 60_000,
} as const;

/** An open task or reminder as Today needs it; both share the same due semantics. */
export type TodayGlanceCommitment = {
  kind: "task" | "reminder";
  id: string;
  title: string;
  dueAt: string | null;
  /** Reserved time; tasks only. */
  scheduledAt: string | null;
};

/** A connected provider account's capability health, as its owning workspace reports it. */
export type TodayGlanceProviderAccount = {
  health: ConnectionHealthState;
  lastSyncedAt: string | null;
};

export type TodayGlanceMailThread = {
  id: string;
  subject: string;
  from: { name: string | null; address: string };
  receivedAt: string;
  /** The title of an open agent decision card for this conversation. */
  openDecisionTitle: string | null;
};

export type TodayGlanceRange = { from: string; to: string };

export type TodayGlanceServiceOptions = {
  now: () => Date;
  /** Open tasks due before the end of today or reserved today (the Tasks "today" view). */
  listTasks: (userId: string) => Promise<TodayGlanceCommitment[]>;
  /** Open reminders due before `dueBefore`. */
  listReminders: (userId: string, dueBefore: string) => Promise<TodayGlanceCommitment[]>;
  listCalendars: (userId: string) => Promise<Calendar[]>;
  listEvents: (userId: string, range: TodayGlanceRange) => Promise<CalendarEvent[]>;
  /** Mail-enabled provider accounts. */
  listMailAccounts: (userId: string) => Promise<TodayGlanceProviderAccount[]>;
  /** Mail's status-line counts: plain-rule need-a-reply total and work handled since midnight. */
  mailSummary: (userId: string) => Promise<{ needReply: number; handledToday: number }>;
  listMailNeedingReply: (userId: string, limit: number) => Promise<TodayGlanceMailThread[]>;
  listFinanceAccounts: (userId: string) => Promise<FinanceAccount[]>;
  listBudgetStatus: (userId: string, month: string) => Promise<FinanceBudgetStatus[]>;
  /** Whether the person has an active agent connection. */
  agentConnected: (principal: Principal) => Promise<boolean>;
  /** Pending yes/no schedule proposals for one workspace. */
  listScheduleDecisions: (
    userId: string,
    workspace: "tasks" | "calendar",
  ) => Promise<ScheduleProposal[]>;
  /** Whether the person has at least one task or reminder (open, done or archived). */
  hasCommitmentRecords: (userId: string) => Promise<boolean>;
  /** Observes a source that could not be read; the glance continues without it. */
  observeSourceFailure?: (entry: {
    durationMs: number;
    error: unknown;
    requestId: string;
    source: TodayGlanceWorkspace | "agent";
    /** A person's request, or the background read behind the morning briefing. */
    origin: TodayGlanceOrigin;
  }) => void;
};

export type TodayGlanceOrigin = "request" | "morning_briefing";

type SourceRead<T> = { ok: true; value: T } | { ok: false };

const workspaceScopes: Record<TodayGlanceWorkspace, readonly AccessScope[]> = {
  // Tasks owns both kinds; either grant lets Today speak for what it can read.
  tasks: ["tasks:read", "reminders:read"],
  calendar: ["calendar:read"],
  mail: ["mail:read"],
  finances: ["finances:read"],
};

/**
 * Health that means the source cannot be read until something changes. `retrying` is left out on
 * purpose: a brief provider error keeps the last good result while it is still fresh, and the
 * staleness limit turns it into "Last checked" once that result is too old.
 */
const failingHealth = new Set<ConnectionHealthState>(["reconnect", "service_attention"]);

/**
 * Builds Today's glance from each workspace's own services. Today owns no records: every row
 * points at its workspace record, and coverage says honestly which sources were checked.
 */
export function createTodayGlanceService(options: TodayGlanceServiceOptions) {
  const { now } = options;

  async function glance(
    principal: Principal,
    timeZone: string,
    requestId: string,
    origin: TodayGlanceOrigin = "request",
  ): Promise<TodayGlance> {
    const current = now();
    const generatedAt = current.toISOString();
    const today = localDayRange(current, timeZone);
    const { userId, scopes } = principal;
    const readable = (workspace: TodayGlanceWorkspace) =>
      workspaceScopes[workspace].some((scope) => scopes.has(scope));

    async function read<T>(
      source: TodayGlanceWorkspace | "agent",
      operation: () => Promise<T>,
    ): Promise<SourceRead<T>> {
      const started = Date.now();
      try {
        return { ok: true, value: await operation() };
      } catch (error) {
        options.observeSourceFailure?.({
          durationMs: Date.now() - started,
          error,
          requestId,
          source,
          origin,
        });
        return { ok: false };
      }
    }

    const skip = <T>(): Promise<SourceRead<T> | null> => Promise.resolve(null);
    const [tasks, calendar, mail, finances, agent] = await Promise.all([
      readable("tasks")
        ? read("tasks", () => readTasks(userId, scopes, today.to))
        : skip<TodayGlanceCommitment[]>(),
      readable("calendar")
        ? read("calendar", () => readCalendar(userId, today))
        : skip<Awaited<ReturnType<typeof readCalendar>>>(),
      readable("mail")
        ? read("mail", () => readMail(userId))
        : skip<Awaited<ReturnType<typeof readMail>>>(),
      readable("finances")
        ? read("finances", () => readFinances(userId, localMonth(current, timeZone)))
        : skip<Awaited<ReturnType<typeof readFinances>>>(),
      read("agent", () => options.agentConnected(principal)),
    ]);
    // An unreadable agent directory hides agent-only features rather than inventing them.
    const agentConnected = agent.ok && agent.value;

    const sources: TodayGlanceSource[] = [];
    const items: TodayGlanceItem[] = [];
    // Rows found beyond the ones returned, so the verdict counts everything (Mail is capped).
    let uncountedItems = 0;
    let checklist: TodayGlanceChecklistItem[] = [];
    let nextEvent: TodayGlanceNextEvent | null = null;
    let money: TodayGlanceMoney | null = null;
    let handledCount = 0;

    if (!tasks) sources.push(noAccess("tasks"));
    else if (!tasks.ok) sources.push(failed("tasks"));
    else {
      // Tasks and Reminders are nohmi's own records, read directly, so they are always current.
      sources.push({ checkedAt: generatedAt, coverage: "covered", workspace: "tasks" });
      items.push(...commitmentItems(tasks.value, current, today, timeZone));
      checklist = todayChecklistSeam(tasks.value, today);
    }

    if (!calendar) sources.push(noAccess("calendar"));
    else if (!calendar.ok) sources.push(failed("calendar"));
    else {
      sources.push(calendarCoverage(calendar.value.calendars, current, generatedAt));
      nextEvent = nextTimedEvent(calendar.value.events, current, today);
    }

    if (!mail) sources.push(noAccess("mail"));
    else if (!mail.ok) sources.push(failed("mail"));
    else {
      sources.push(
        providerCoverage("mail", mail.value.accounts, current, TODAY_GLANCE_STALE_AFTER_MS.mail),
      );
      if (mail.value.accounts.length > 0) {
        const rows = mail.value.threads.map((thread) => mailItem(thread, agentConnected));
        items.push(...rows);
        uncountedItems += Math.max(0, mail.value.needReply - rows.length);
        // Mail's own "handled today": rule-filed mail plus agent archives, snoozes and drafts.
        handledCount += mail.value.handledToday;
      }
    }

    if (!finances) sources.push(noAccess("finances"));
    else if (!finances.ok) sources.push(failed("finances"));
    else {
      sources.push(financeCoverage(finances.value.accounts, current, generatedAt));
      money = moneyLine(finances.value.budgets);
    }

    if (agentConnected) {
      const decisionWorkspaces = (["tasks", "calendar"] as const).filter((workspace) =>
        scopes.has(`${workspace}:read`),
      );
      for (const workspace of decisionWorkspaces) {
        const decisions = await read(workspace, () =>
          options.listScheduleDecisions(userId, workspace),
        );
        if (decisions.ok) items.push(...decisions.value.map((d) => decisionItem(d, timeZone)));
      }
    }

    const ordered = orderTodayGlanceItems(items);
    return todayGlanceSchema.parse({
      agentConnected,
      checklist,
      generatedAt,
      handledCount,
      money,
      needsYou: ordered.slice(0, TODAY_GLANCE_NEEDS_YOU_LIMIT),
      nextEvent,
      sources,
      timeZone,
      verdict: todayGlanceVerdict(sources, items.length + uncountedItems),
      version: TODAY_GLANCE_VERSION,
    });
  }

  async function readTasks(userId: string, scopes: ReadonlySet<AccessScope>, endOfToday: string) {
    const [tasks, reminders] = await Promise.all([
      scopes.has("tasks:read") ? options.listTasks(userId) : Promise.resolve([]),
      scopes.has("reminders:read")
        ? options.listReminders(userId, endOfToday)
        : Promise.resolve([]),
    ]);
    return [...tasks, ...reminders];
  }

  async function readCalendar(userId: string, today: TodayGlanceRange) {
    const [calendars, events] = await Promise.all([
      options.listCalendars(userId),
      options.listEvents(userId, today),
    ]);
    return { calendars, events };
  }

  async function readMail(userId: string) {
    const accounts = await options.listMailAccounts(userId);
    if (accounts.length === 0) return { accounts, handledToday: 0, needReply: 0, threads: [] };
    const [summary, threads] = await Promise.all([
      options.mailSummary(userId),
      // No more than "needs you" can show: every Mail row sorts with the same urgency.
      options.listMailNeedingReply(userId, TODAY_GLANCE_NEEDS_YOU_LIMIT),
    ]);
    return { accounts, handledToday: summary.handledToday, needReply: summary.needReply, threads };
  }

  async function readFinances(userId: string, month: string) {
    const accounts = await options.listFinanceAccounts(userId);
    const budgets = accounts.length ? await options.listBudgetStatus(userId, month) : [];
    return { accounts, budgets };
  }

  /**
   * Whether any workspace is set up: Mail, a provider calendar or a Finances account is connected,
   * or Tasks/Reminders holds a record. The nohmi calendar every account starts with does not count,
   * and neither do the always-readable Tasks sources on their own: a brand-new account is not set
   * up. Throws only when nothing was found set up and at least one check failed.
   */
  async function workspaceSetUp(userId: string): Promise<boolean> {
    const checks = await Promise.allSettled([
      options.hasCommitmentRecords(userId),
      options.listMailAccounts(userId).then((accounts) => accounts.length > 0),
      options
        .listCalendars(userId)
        .then((calendars) => calendars.some((calendar) => calendar.provider !== "local")),
      options.listFinanceAccounts(userId).then((accounts) => accounts.length > 0),
    ]);
    if (checks.some((check) => check.status === "fulfilled" && check.value)) return true;
    const failure = checks.find((check) => check.status === "rejected");
    if (failure) throw failure.reason;
    return false;
  }

  return { glance, workspaceSetUp };
}

const maximumPagesPerSource = 20;

/**
 * Reads every page of a cursor-paged list. A repeated cursor or more than twenty pages (2,000 rows
 * at the usual page size) is a fault, so the source is marked failed rather than silently cut.
 */
export async function collectPages<T>(
  page: (cursor: string | null) => Promise<{ items: T[]; nextCursor: string | null }>,
): Promise<T[]> {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let index = 0; index < maximumPagesPerSource; index += 1) {
    const result = await page(cursor);
    items.push(...result.items);
    if (result.nextCursor === null) return items;
    if (seen.has(result.nextCursor)) {
      throw new AppError("internal_error", "A Today source returned a repeated cursor.");
    }
    seen.add(result.nextCursor);
    cursor = result.nextCursor;
  }
  throw new AppError("internal_error", `A Today source exceeded ${maximumPagesPerSource} pages.`);
}

function noAccess(workspace: TodayGlanceWorkspace): TodayGlanceSource {
  return { checkedAt: null, coverage: "no_access", workspace };
}

function failed(workspace: TodayGlanceWorkspace): TodayGlanceSource {
  return { checkedAt: null, coverage: "failed", workspace };
}

/**
 * Coverage for provider-backed accounts: failed when any account's latest check failed or needs
 * reconnection, otherwise the oldest account's last successful sync decides freshness, so one
 * quiet account cannot hide behind a busy one.
 */
export function providerCoverage(
  workspace: TodayGlanceWorkspace,
  accounts: readonly TodayGlanceProviderAccount[],
  current: Date,
  staleAfterMs: number,
): TodayGlanceSource {
  if (accounts.length === 0) return { checkedAt: null, coverage: "not_connected", workspace };
  const synced = accounts.map((account) => account.lastSyncedAt);
  const checkedAt = synced.includes(null)
    ? null
    : ((synced as string[]).sort((left, right) => Date.parse(left) - Date.parse(right))[0] ?? null);
  if (accounts.some((account) => failingHealth.has(account.health))) {
    return { checkedAt, coverage: "failed", workspace };
  }
  const fresh = checkedAt !== null && current.getTime() - Date.parse(checkedAt) <= staleAfterMs;
  return { checkedAt, coverage: fresh ? "covered" : "stale", workspace };
}

/**
 * Selected provider calendars need a recent sync. With none, the person's own nohmi calendar is
 * read directly and is covered; every account starts with one, so Calendar is never unconnected
 * while a calendar exists.
 */
function calendarCoverage(
  calendars: readonly Calendar[],
  current: Date,
  generatedAt: string,
): TodayGlanceSource {
  const provider = calendars.filter(
    (calendar) => calendar.provider !== "local" && calendar.isSelected,
  );
  if (provider.length === 0) {
    return calendars.length
      ? { checkedAt: generatedAt, coverage: "covered", workspace: "calendar" }
      : { checkedAt: null, coverage: "not_connected", workspace: "calendar" };
  }
  return providerCoverage(
    "calendar",
    provider.map((calendar) => ({
      health:
        calendar.source?.syncStatus === "error"
          ? "service_attention"
          : (calendar.source?.health.state ?? "ready"),
      lastSyncedAt: calendar.lastSyncedAt,
    })),
    current,
    TODAY_GLANCE_STALE_AFTER_MS.calendar,
  );
}

/** Manual accounts are local records; linked accounts need a recent successful bank sync. */
function financeCoverage(
  accounts: readonly FinanceAccount[],
  current: Date,
  generatedAt: string,
): TodayGlanceSource {
  const linked = accounts.filter((account) => account.status !== "manual");
  if (linked.length === 0) {
    return accounts.length
      ? { checkedAt: generatedAt, coverage: "covered", workspace: "finances" }
      : { checkedAt: null, coverage: "not_connected", workspace: "finances" };
  }
  return providerCoverage(
    "finances",
    linked.map((account) => ({
      health:
        account.status === "needs_reauth"
          ? "reconnect"
          : account.synchronization.state === "blocked"
            ? "service_attention"
            : account.synchronization.state === "retrying"
              ? "retrying"
              : "ready",
      lastSyncedAt: account.synchronization.lastSuccessAt ?? account.lastSyncedAt,
    })),
    current,
    TODAY_GLANCE_STALE_AFTER_MS.finances,
  );
}

/**
 * Tasks and reminders due before the end of today. Their due values are instants (Tasks has no
 * date-only due yet), so a commitment due later today is `timed_today`; `due_today` is left for
 * date-only dues and Mail rows.
 */
function commitmentItems(
  commitments: readonly TodayGlanceCommitment[],
  current: Date,
  today: TodayGlanceRange,
  timeZone: string,
): TodayGlanceItem[] {
  const end = Date.parse(today.to);
  return commitments.flatMap((commitment) => {
    if (!commitment.dueAt) return [];
    const due = Date.parse(commitment.dueAt);
    if (due >= end) return [];
    const overdue = due < current.getTime();
    return [
      {
        action: "complete" as const,
        at: commitment.dueAt,
        context: overdue
          ? due >= Date.parse(today.from)
            ? `Was due ${timeLabel(commitment.dueAt, timeZone)}`
            : `Was due ${dateLabel(commitment.dueAt, timeZone)}`
          : `Due ${timeLabel(commitment.dueAt, timeZone)}`,
        id: `${commitment.kind}:${commitment.id}`,
        kind: commitment.kind,
        path: commitmentPath(commitment),
        reason: null,
        recordId: commitment.id,
        title: commitment.title,
        urgency: overdue ? ("overdue" as const) : ("timed_today" as const),
        workspace: "tasks" as const,
      },
    ];
  });
}

/**
 * The Tasks daily-checklist seam: up to three open tasks or reminders due or reserved today, in
 * time order. It must switch to the Tasks daily checklist API when that lands (NOH-186); Today
 * should then show the person's chosen checklist rather than deriving one.
 */
export function todayChecklistSeam(
  commitments: readonly TodayGlanceCommitment[],
  today: TodayGlanceRange,
): TodayGlanceChecklistItem[] {
  const from = Date.parse(today.from);
  const to = Date.parse(today.to);
  const within = (value: string | null) =>
    value !== null && Date.parse(value) >= from && Date.parse(value) < to;
  return commitments
    .flatMap((commitment) => {
      const at = [commitment.scheduledAt, commitment.dueAt].find(within);
      return at ? [{ at: Date.parse(at), commitment }] : [];
    })
    .sort((left, right) => left.at - right.at)
    .slice(0, TODAY_GLANCE_CHECKLIST_LIMIT)
    .map(({ commitment }) => ({
      done: false,
      id: `${commitment.kind}:${commitment.id}`,
      kind: commitment.kind,
      path: commitmentPath(commitment),
      recordId: commitment.id,
      title: commitment.title,
    }));
}

function commitmentPath(commitment: TodayGlanceCommitment) {
  return `/tasks?${commitment.kind}=${encodeURIComponent(commitment.id)}`;
}

/** The next timed, uncancelled event that starts later today. No travel estimate exists yet. */
function nextTimedEvent(
  events: readonly CalendarEvent[],
  current: Date,
  today: TodayGlanceRange,
): TodayGlanceNextEvent | null {
  const next = events
    .filter(
      (event) =>
        !event.allDay &&
        event.status !== "cancelled" &&
        Date.parse(event.startsAt) > current.getTime() &&
        Date.parse(event.startsAt) < Date.parse(today.to),
    )
    .sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt))[0];
  if (!next) return null;
  return {
    endsAt: next.endsAt,
    leaveBy: null,
    location: next.location,
    path: `/calendar?event=${encodeURIComponent(next.id)}`,
    recordId: next.id,
    startsAt: next.startsAt,
    title: next.title,
  };
}

function mailItem(thread: TodayGlanceMailThread, agentConnected: boolean): TodayGlanceItem {
  return {
    action: "open",
    at: thread.receivedAt,
    context: `From ${thread.from.name ?? thread.from.address}`,
    id: `mail_thread:${thread.id}`,
    kind: "mail_thread",
    path: `/mail?thread=${encodeURIComponent(thread.id)}`,
    reason: agentConnected ? oneLine(thread.openDecisionTitle) : null,
    recordId: thread.id,
    title: thread.subject.trim() || "(No subject)",
    urgency: "due_today",
    workspace: "mail",
  };
}

function decisionItem(proposal: ScheduleProposal, timeZone: string): TodayGlanceItem {
  const verb = proposal.workspace === "calendar" ? "Move" : "Schedule";
  return {
    action: "yes_no",
    at: proposal.scheduledAt,
    context: `${verb} to ${dateTimeLabel(proposal.scheduledAt, timeZone)}?`,
    id: `decision:${proposal.workspace}:${proposal.id}`,
    kind: "decision",
    path: "/reviews",
    reason: oneLine(proposal.reason),
    recordId: proposal.id,
    title: proposal.title,
    urgency: "decision",
    workspace: proposal.workspace,
  };
}

/** "$420 left to spend this month" from the month's category budgets, or null without one. */
function moneyLine(budgets: readonly FinanceBudgetStatus[]): TodayGlanceMoney | null {
  if (budgets.length === 0) return null;
  const planned = budgets.reduce((sum, status) => sum + status.budget.limit, 0);
  const spent = budgets.reduce((sum, status) => sum + status.spent, 0);
  const remaining = planned - spent;
  const amount = new Intl.NumberFormat("en-US", {
    currency: "USD",
    maximumFractionDigits: 0,
    style: "currency",
  }).format(Math.abs(remaining));
  return {
    path: "/finances",
    text: remaining >= 0 ? `${amount} left to spend this month` : `${amount} over plan this month`,
  };
}

function oneLine(value: string | null): string | null {
  const line = value?.replace(/\s+/g, " ").trim();
  return line ? line : null;
}

function localMonth(current: Date, timeZone: string) {
  const { year, month } = localDateAt(current, timeZone);
  return `${year}-${String(month).padStart(2, "0")}`;
}

function timeLabel(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone })
    .format(new Date(value))
    .replace(/\u202f/g, " ");
}

function dateLabel(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone }).format(
    new Date(value),
  );
}

function dateTimeLabel(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    month: "short",
    timeZone,
  })
    .format(new Date(value))
    .replace(/\u202f/g, " ");
}
