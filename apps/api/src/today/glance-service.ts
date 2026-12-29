import type {
  AccessScope,
  Calendar,
  CalendarEvent,
  ConnectionHealthState,
  CoordinatorDay,
  CoordinatorRanking,
  FinanceAccount,
  FinanceGlance,
  FinancePayday,
  MailGlance,
  MailGlanceNeedsReply,
  ScheduleProposal,
  TodayGlance,
  TodayGlanceChecklistItem,
  TodayGlanceItem,
  TodayGlanceMoney,
  TodayGlanceNextEvent,
  TodayGlanceSource,
  TodayGlanceTomorrowItem,
  TodayGlanceWorkspace,
} from "@personal-os/domain";
import {
  calendarCommitment,
  dateIn,
  dayClock,
  financeAccountDropped,
  financeAccountFeedsSpending,
  isTodayEvening,
  localDayRange,
  scheduleActBy,
  TODAY_GLANCE_CHECKLIST_LIMIT,
  TODAY_GLANCE_TOMORROW_LIMIT,
  TODAY_GLANCE_VERSION,
  todayGlanceSchema,
  todayGlanceVerdict,
} from "@personal-os/domain";
import { AppError } from "../errors.js";
import { defaultFinanceHealthPolicy } from "../finance/health.js";
import type { Principal } from "../types.js";
import { selectToday } from "./glance-selection.js";

/**
 * How old a provider's last successful sync may be before Today stops speaking for it. A source is
 * stale when its owning workspace says so, or after these limits without a successful check; the
 * glance never calls fresh what the owner calls stale.
 *
 * - Mail moves fastest and the person acts on it within the day. Push and IDLE keep a healthy
 *   inbox within minutes, and the periodic reconciliation runs well inside two hours, so a two-hour
 *   gap means delivery has stopped even when no error was recorded.
 * - Calendar exposes no stale state of its own on a calendar, only connection health, so six hours
 *   is the upper bound: it still catches a feed that stopped before it hides a morning's changes.
 * - Finances uses Finance's own limit (`defaultFinanceHealthPolicy.staleAfterHours`, 24 hours) as
 *   well as each account's own `stale` synchronization state, so Today and Finances agree.
 *
 * Local records (Tasks, Reminders, the nohmi calendar, manual finance accounts) are read directly
 * and are always current.
 */
export const TODAY_GLANCE_STALE_AFTER_MS = {
  mail: 2 * 60 * 60_000,
  calendar: 6 * 60 * 60_000,
  finances: defaultFinanceHealthPolicy.staleAfterHours * 60 * 60_000,
} as const;

/** The failure code Finance records on an account the person disconnected on purpose. */
const FINANCE_ACCOUNT_DISCONNECTED = "finance_account_disconnected";

/** An open task or reminder as Today needs it; both share the same due semantics. */
export type TodayGlanceCommitment = {
  kind: "task" | "reminder";
  id: string;
  title: string;
  dueAt: string | null;
  /** Reserved time; tasks only. */
  scheduledAt: string | null;
  /** The day the person chose to work on it, with no time or deadline; tasks only. */
  workDay?: string | null | undefined;
};

/** A connected provider account's capability health, as its owning workspace reports it. */
export type TodayGlanceProviderAccount = {
  health: ConnectionHealthState;
  lastSyncedAt: string | null;
  /** The owning workspace itself calls this account's data stale. */
  ownerStale?: boolean;
  /** Kept in nohmi with no provider behind it, so there is nothing to sync. */
  local?: boolean;
};

export type TodayGlanceRange = { from: string; to: string };

export type TodayGlanceServiceOptions = {
  now: () => Date;
  /** Open tasks due before the end of today in `zone`, or reserved today there. */
  listTasks: (
    userId: string,
    zone: string,
    signal?: AbortSignal,
  ) => Promise<TodayGlanceCommitment[]>;
  /** Open tasks after today in `zone`, soonest first, for what tomorrow holds. */
  listUpcomingTasks?: (userId: string, zone: string) => Promise<TodayGlanceCommitment[]>;
  /** Open reminders due before `dueBefore`. Paged; no page starts once `signal` aborts. */
  listReminders: (
    userId: string,
    dueBefore: string,
    signal?: AbortSignal,
  ) => Promise<TodayGlanceCommitment[]>;
  listCalendars: (userId: string) => Promise<Calendar[]>;
  listEvents: (userId: string, range: TodayGlanceRange) => Promise<CalendarEvent[]>;
  /** Mail-enabled provider accounts, with the health and last sync Mail reports for each. */
  listMailAccounts: (userId: string) => Promise<TodayGlanceProviderAccount[]>;
  /**
   * Mail's own glance, so Today and Mail's widgets share one "needs a reply" rule owner: its
   * conversations (upcoming deadlines first), the plain-rule total and work handled since midnight.
   */
  mailGlance: (userId: string) => Promise<{
    counts: Pick<MailGlance["counts"], "needReply" | "handledToday">;
    needsReply: MailGlanceNeedsReply[];
  }>;
  /** Finance accounts in planning; accounts excluded from planning are left out. */
  listFinanceAccounts: (userId: string) => Promise<FinanceAccount[]>;
  /** Finance's own "Am I okay?" answer; the money line is its left-to-spend sentence. */
  financeGlance: (userId: string) => Promise<FinanceGlance>;
  /** The paycheck that arrived and the goals it could go to; Finances owns both. */
  payday?: (userId: string) => Promise<Pick<FinancePayday, "asOf" | "paycheck" | "decisions">>;
  /** The registered coordinator can reorder live rows and write the day's line, nothing else. */
  coordinator?: (
    principal: Principal,
    at: Date,
  ) => Promise<{ rows: CoordinatorRanking["rows"]; day?: CoordinatorDay } | null>;
  agentConnected: (principal: Principal) => Promise<boolean>;
  /**
   * Pending yes/no schedule proposals for one workspace, without those put off for the day. That
   * day is the account's own, as saved, so the caller's zone has no part in it.
   */
  listScheduleDecisions: (
    userId: string,
    workspace: "tasks" | "calendar",
    at: Date,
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
  // Tasks owns both kinds; only both grants together let Today read Tasks. With one, the other
  // kind is unseen, so Tasks reports `no_access` and contributes no rows.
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
    /**
     * Once aborted, no further source read starts. Reads already in flight run to completion,
     * because the workspace services take no signal; their results are discarded.
     */
    signal?: AbortSignal,
  ): Promise<TodayGlance> {
    const current = now();
    const generatedAt = current.toISOString();
    const today = localDayRange(current, timeZone);
    // Once the day winds down, Today also says how tomorrow starts.
    const nextDay = localDayRange(new Date(today.to), timeZone);
    const tomorrow = isTodayEvening(current, timeZone) ? nextDay : null;
    const { userId, scopes } = principal;
    // A workspace the grant can only partly read is `no_access` and contributes no rows: a
    // partial view could neither speak for the workspace nor be counted without it.
    const readable = (workspace: TodayGlanceWorkspace) =>
      workspaceScopes[workspace].every((scope) => scopes.has(scope));

    async function read<T>(
      source: TodayGlanceWorkspace | "agent",
      operation: () => Promise<T>,
    ): Promise<SourceRead<T>> {
      if (signal?.aborted) return { ok: false };
      const started = Date.now();
      try {
        return { ok: true, value: await operation() };
      } catch (error) {
        // An abandoned read is the caller's deadline, not a source failure.
        if (signal?.aborted) return { ok: false };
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
    const [tasks, calendar, upcoming, upcomingTasks, mail, finances, agent] = await Promise.all([
      readable("tasks")
        ? read("tasks", () => readTasks(userId, timeZone, today.to, signal))
        : skip<TodayGlanceCommitment[]>(),
      readable("calendar")
        ? read("calendar", () => readCalendar(userId, today))
        : skip<Awaited<ReturnType<typeof readCalendar>>>(),
      // Read on its own: how tomorrow starts is extra, and must not cost today's event.
      tomorrow && readable("calendar")
        ? read("calendar", () => options.listEvents(userId, tomorrow))
        : skip<Awaited<ReturnType<typeof options.listEvents>>>(),
      tomorrow && readable("tasks") && options.listUpcomingTasks
        ? read("tasks", () => options.listUpcomingTasks?.(userId, timeZone) ?? Promise.resolve([]))
        : skip<TodayGlanceCommitment[]>(),
      readable("mail")
        ? read("mail", () => readMail(userId, signal))
        : skip<Awaited<ReturnType<typeof readMail>>>(),
      readable("finances")
        ? read("finances", () => readFinances(userId))
        : skip<Awaited<ReturnType<typeof readFinances>>>(),
      read("agent", () => options.agentConnected(principal)),
    ]);
    // An unreadable agent directory hides agent-only features rather than inventing them.
    const agentConnected = agent.ok && agent.value;

    const sources: TodayGlanceSource[] = [];
    const items: TodayGlanceItem[] = [];
    // Rows found beyond the ones returned, so the verdict counts everything (Mail is capped).
    let uncountedItems = 0;
    let nextEvent: TodayGlanceNextEvent | null = null;
    let eventsLeft: number | null = null;
    let tomorrowEvent: TodayGlanceNextEvent | null = null;
    let money: TodayGlanceMoney | null = null;
    let handledCount = 0;

    if (!tasks) sources.push(noAccess("tasks"));
    else if (!tasks.ok) sources.push(failed("tasks"));
    else {
      // Tasks and Reminders are nohmi's own records, read directly, so they are always current.
      sources.push({ checkedAt: generatedAt, coverage: "covered", workspace: "tasks" });
      items.push(...commitmentItems(tasks.value, current, today));
    }

    if (!calendar) sources.push(noAccess("calendar"));
    else if (!calendar.ok) sources.push(failed("calendar"));
    else {
      sources.push(calendarCoverage(calendar.value.calendars, current, generatedAt));
      nextEvent = nextTimedEvent(calendar.value.events, current, today);
      eventsLeft = eventsAhead(calendar.value.events, current, today);
      if (tomorrow && upcoming?.ok)
        tomorrowEvent = nextTimedEvent(upcoming.value, current, tomorrow);
    }

    if (!mail) sources.push(noAccess("mail"));
    else if (!mail.ok) sources.push(failed("mail"));
    else {
      sources.push(mailCoverage(mail.value.accounts, current, generatedAt));
      if (mail.value.accounts.length > 0) {
        const rows = mail.value.threads.map((thread) => mailItem(thread, agentConnected));
        items.push(...rows);
        const returned = new Set(rows.map((row) => row.id)).size;
        uncountedItems += Math.max(0, mail.value.needReply - returned);
        // Mail's own "handled today": rule-filed mail plus agent archives, snoozes and drafts.
        handledCount += mail.value.handledToday;
      }
    }

    if (!finances) sources.push(noAccess("finances"));
    else if (!finances.ok) sources.push(failed("finances"));
    else sources.push(financeCoverage(finances.value, current, generatedAt));
    // The money line is read on its own: coverage comes from the accounts, so a failed Finance
    // glance only leaves the line out (and is logged).
    const financeGlance =
      finances?.ok === true && finances.value.length > 0
        ? read("finances", () => options.financeGlance(userId))
        : null;

    const paydayGlance =
      finances?.ok === true && finances.value.length > 0 && options.payday
        ? read("finances", () => options.payday?.(userId) ?? Promise.resolve(null))
        : null;

    // Schedule decisions belong to Tasks and Calendar. When they cannot be read, or nohmi cannot
    // tell whether an agent is connected, a yes/no may be waiting unseen, so that workspace is
    // failed rather than clear.
    const decisionWorkspaces = (["tasks", "calendar"] as const).filter(readable);
    const linkedTasks = new Set<string>();
    const dueByTask = new Map(
      tasks?.ok ? tasks.value.map((task) => [task.id, task.dueAt] as const) : [],
    );
    const unreadDecisions = new Set<TodayGlanceWorkspace>();
    if (!agent.ok) for (const workspace of decisionWorkspaces) unreadDecisions.add(workspace);
    else if (agentConnected) {
      const decisions = await Promise.all(
        decisionWorkspaces.map((workspace) =>
          read(workspace, () => options.listScheduleDecisions(userId, workspace, current)),
        ),
      );
      decisions.forEach((result, index) => {
        const workspace = decisionWorkspaces[index] as (typeof decisionWorkspaces)[number];
        if (!result.ok) {
          unreadDecisions.add(workspace);
          return;
        }
        for (const proposal of result.value) {
          if (proposal.workspace !== workspace || proposal.status !== "pending") continue;
          items.push(
            decisionItem(proposal, current, timeZone, dueByTask.get(proposal.sourceId) ?? null),
          );
          if (workspace === "tasks") linkedTasks.add(`task:${proposal.sourceId}`);
        }
      });
    }
    const glanceRead = await financeGlance;
    if (glanceRead?.ok) money = moneyLine(glanceRead.value, current, timeZone);
    // Payday needs no agent: its questions come from the person's own schedule, bills and goals.
    // An unread one may be waiting unseen, so Finances is failed rather than clear.
    const paydayRead = await paydayGlance;
    if (paydayRead?.ok && paydayRead.value) items.push(...paydayItems(paydayRead.value));
    else if (paydayRead) unreadDecisions.add("finances");
    for (const [index, source] of sources.entries()) {
      if (unreadDecisions.has(source.workspace) && source.coverage === "covered") {
        sources[index] = failed(source.workspace);
      }
    }

    const ahead = tomorrow
      ? tomorrowItems(
          upcoming?.ok ? upcoming.value : [],
          upcomingTasks?.ok ? upcomingTasks.value : [],
          tomorrow,
        )
      : [];
    const selection = selectToday(items, agentConnected, dayClock(current, today.to, nextEvent));
    const { coordinator } = options;
    const coordination =
      agentConnected && coordinator
        ? await read("agent", () => coordinator(principal, current))
        : null;
    const ranking = coordination?.ok ? coordination.value : null;
    // Only a person can retain the full workspace queue without a live coordinator grant.
    const canReadQueue = principal.actorType === "user" || ranking !== null;
    const { needsYou, decisions } = selection.present(ranking);
    // Exclude linked reservation-only tasks as well as needs beyond the fifth row.
    const excluded = new Set([...linkedTasks, ...selection.ordered.map((item) => item.id)]);
    const checklist: TodayGlanceChecklistItem[] =
      tasks?.ok === true
        ? todayChecklistSeam(
            tasks.value.filter(
              (commitment) => !excluded.has(`${commitment.kind}:${commitment.id}`),
            ),
            today,
            dateIn(timeZone, current),
          )
        : [];
    // Every counted row the caller cannot see here, so clients can say where the rest live.
    const unlisted = new Map<TodayGlanceWorkspace, number>();
    if (canReadQueue) {
      const listed = new Set([...needsYou, ...(decisions ?? [])].map((item) => item.id));
      for (const { id, workspace } of selection.ordered)
        if (!listed.has(id)) unlisted.set(workspace, (unlisted.get(workspace) ?? 0) + 1);
      if (uncountedItems) unlisted.set("mail", (unlisted.get("mail") ?? 0) + uncountedItems);
    }
    const verdict = todayGlanceVerdict(
      sources,
      canReadQueue ? selection.ordered.length + uncountedItems : needsYou.length,
    );
    const openTasks = (rows: readonly TodayGlanceCommitment[]) =>
      rows.map(({ kind, id }) => `${kind}:${id}`);
    const standingEvents = (rows: readonly CalendarEvent[]) =>
      rows
        .filter((event) => event.status !== "cancelled" && Date.parse(event.endsAt) > +current)
        .map((event) => `event:${event.id}`);
    const known = new Set([
      ...selection.ordered.map((item) => item.id),
      // Work set for today needs no row in Needs you, and the checklist shows only three of it.
      ...openTasks(tasks?.ok ? tasks.value : []),
      ...standingEvents(calendar?.ok ? calendar.value.events : []),
      ...openTasks(tasksWithin(upcomingTasks?.ok ? upcomingTasks.value : [], nextDay, timeZone)),
      ...standingEvents(upcoming?.ok ? upcoming.value : []),
    ]);
    // By day the line may already look at tomorrow (“due before 9:30 tomorrow”). Tomorrow is read
    // then only when the line names something today does not hold. The morning briefing only counts.
    const unseen = (kind: string) =>
      !!ranking?.day?.about.some((id) => id.startsWith(`${kind}:`) && !known.has(id));
    if (
      origin === "request" &&
      !tomorrow &&
      ranking?.day &&
      Date.parse(ranking.day.until) > +current
    ) {
      const [events, later] = await Promise.all([
        unseen("event") && readable("calendar")
          ? read("calendar", () => options.listEvents(userId, nextDay))
          : null,
        unseen("task") && readable("tasks") && options.listUpcomingTasks
          ? read(
              "tasks",
              () => options.listUpcomingTasks?.(userId, timeZone) ?? Promise.resolve([]),
            )
          : null,
      ]);
      // A repeating event can share one id, so tomorrow's never vouches for the one that ended today.
      const heldToday = new Set((calendar?.ok ? calendar.value.events : []).map(({ id }) => id));
      const nextDayOnly = (events?.ok ? events.value : []).filter(({ id }) => !heldToday.has(id));
      for (const id of standingEvents(nextDayOnly)) known.add(id);
      for (const id of openTasks(tasksWithin(later?.ok ? later.value : [], nextDay, timeZone)))
        known.add(id);
    }
    // A line that names nothing could still say something this reader may not see.
    const shareable =
      !!ranking?.day?.about.length || sources.every((source) => source.coverage !== "no_access");
    const day = standingDay(ranking?.day, verdict.kind !== "stale" && shareable, known, current);
    return todayGlanceSchema.parse({
      agentConnected,
      ...(day ? { day } : {}),
      ...(eventsLeft === null ? {} : { eventsLeft }),
      ...(canReadQueue && decisions ? { decisions } : {}),
      checklist,
      generatedAt,
      handledCount,
      money,
      ...(unlisted.size
        ? { more: [...unlisted].map(([workspace, count]) => ({ workspace, count })) }
        : {}),
      needsYou: withDueLabels(needsYou, today, timeZone),
      nextEvent,
      ...(tomorrowEvent ? { tomorrowEvent } : {}),
      ...(ahead.length ? { tomorrow: ahead } : {}),
      sources,
      timeZone,
      verdict,
      ...(!canReadQueue ? { reviewCoverage: "incomplete" } : {}),
      version: TODAY_GLANCE_VERSION,
    });
  }

  async function readTasks(userId: string, zone: string, endOfToday: string, signal?: AbortSignal) {
    const [tasks, reminders] = await Promise.all([
      options.listTasks(userId, zone, signal),
      options.listReminders(userId, endOfToday, signal),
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

  async function readMail(userId: string, signal?: AbortSignal) {
    const accounts = await options.listMailAccounts(userId);
    if (accounts.length === 0) return { accounts, handledToday: 0, needReply: 0, threads: [] };
    signal?.throwIfAborted();
    const glance = await options.mailGlance(userId);
    return {
      accounts,
      handledToday: glance.counts.handledToday,
      needReply: glance.counts.needReply,
      threads: glance.needsReply,
    };
  }

  /**
   * Finance accounts that are part of the claim. Accounts the person disconnected on purpose no
   * longer sync, and a bank account still being linked (never synced, not connected) isn't waited
   * on, as the Finances glance does; neither may fail or stale Finances. An investment the
   * bank stopped sharing waits on the person's answer in Finances and feeds nothing Today shows, so
   * it counts only when no other bank account works. A spending account always counts.
   */
  async function readFinances(userId: string) {
    const tracked = (await options.listFinanceAccounts(userId)).filter(
      (account) =>
        account.synchronization.failureCode !== FINANCE_ACCOUNT_DISCONNECTED &&
        !stillLinking(account),
    );
    const shared = tracked.filter(
      (account) => !financeAccountDropped(account) || financeAccountFeedsSpending(account),
    );
    return shared.some((account) => account.status !== "manual") ? shared : tracked;
  }

  /**
   * Whether any workspace is set up: Mail, a provider calendar or a Finances account is connected,
   * or Tasks/Reminders holds a record. The nohmi calendar every account starts with does not count,
   * and neither do the always-readable Tasks sources on their own: a brand-new account is not set
   * up. Throws only when nothing was found set up and at least one check failed, or when `signal`
   * was already aborted.
   */
  async function workspaceSetUp(userId: string, signal?: AbortSignal): Promise<boolean> {
    // Nothing starts after the caller's deadline; checks already running finish unobserved.
    signal?.throwIfAborted();
    const checks = await Promise.allSettled([
      options.hasCommitmentRecords(userId),
      options.listMailAccounts(userId).then((accounts) => accounts.length > 0),
      options
        .listCalendars(userId)
        .then((calendars) => calendars.some((calendar) => calendar.provider !== "local")),
      readFinances(userId).then((accounts) => accounts.length > 0),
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
  /** Once aborted, no further page query starts. */
  signal?: AbortSignal,
): Promise<T[]> {
  const items: T[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let index = 0; index < maximumPagesPerSource; index += 1) {
    signal?.throwIfAborted();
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
 * reconnection, stale when the owning workspace calls any account stale, otherwise the oldest
 * account's last successful sync decides freshness, so one quiet account cannot hide behind a busy
 * one.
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
  const fresh =
    !accounts.some((account) => account.ownerStale) &&
    checkedAt !== null &&
    current.getTime() - Date.parse(checkedAt) <= staleAfterMs;
  return { checkedAt, coverage: fresh ? "covered" : "stale", workspace };
}

/**
 * Selected provider calendars need a recent sync. With none, the person's own nohmi calendar is
 * read directly and is covered; every account starts with one, so Calendar is never unconnected
 * while a calendar exists. Like Mail and Finances, only the source's health decides failure: a
 * brief retry keeps a fresh last result.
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
      health: calendar.source?.health.state ?? "ready",
      lastSyncedAt: calendar.lastSyncedAt,
    })),
    current,
    TODAY_GLANCE_STALE_AFTER_MS.calendar,
  );
}

/**
 * Connected inboxes need a recent sync. An inbox kept only in nohmi, such as a demo account's, is
 * read directly like a local calendar, so it is covered and cannot make Mail look out of date.
 */
function mailCoverage(
  accounts: readonly TodayGlanceProviderAccount[],
  current: Date,
  generatedAt: string,
): TodayGlanceSource {
  const connected = accounts.filter((account) => !account.local);
  if (accounts.length > 0 && connected.length === 0) {
    return { checkedAt: generatedAt, coverage: "covered", workspace: "mail" };
  }
  return providerCoverage("mail", connected, current, TODAY_GLANCE_STALE_AFTER_MS.mail);
}

function stillLinking(account: FinanceAccount) {
  return (
    account.status === "needs_reauth" &&
    account.synchronization.lastSuccessAt === null &&
    account.lastSyncedAt === null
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
      ownerStale: account.synchronization.state === "stale",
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
        context: null, // Only the final preview needs a formatted due date.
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
 * time order, then tasks the person planned for today without a time, then ones planned for an
 * earlier day and still open. It must switch to the Tasks daily checklist API when that lands (NOH-186); Today
 * should then show the person's chosen checklist rather than deriving one.
 */
export function todayChecklistSeam(
  commitments: readonly TodayGlanceCommitment[],
  today: TodayGlanceRange,
  date: string,
): TodayGlanceChecklistItem[] {
  const from = Date.parse(today.from);
  const to = Date.parse(today.to);
  const within = (value: string | null) =>
    value !== null && Date.parse(value) >= from && Date.parse(value) < to;
  return commitments
    .flatMap((commitment) => {
      const at = [commitment.scheduledAt, commitment.dueAt].find(within);
      if (at) return [{ at: Date.parse(at), commitment, planned: "" }];
      const planned = commitment.workDay;
      return planned && planned <= date ? [{ at: to, commitment, planned }] : [];
    })
    .sort((left, right) => left.at - right.at || right.planned.localeCompare(left.planned))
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

/** The next timed, uncancelled event that starts within the range and after now. No travel estimate exists yet. */
function nextTimedEvent(
  events: readonly CalendarEvent[],
  current: Date,
  range: TodayGlanceRange,
): TodayGlanceNextEvent | null {
  const next = events
    .filter(
      (event) =>
        calendarCommitment(event, "shown") &&
        Date.parse(event.startsAt) > current.getTime() &&
        Date.parse(event.startsAt) >= Date.parse(range.from) &&
        Date.parse(event.startsAt) < Date.parse(range.to),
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

/** Timed events still to start in the range. The same event on two calendars counts once. */
function eventsAhead(events: readonly CalendarEvent[], current: Date, range: TodayGlanceRange) {
  return new Set(
    events
      .filter(
        (event) =>
          calendarCommitment(event, "shown") &&
          Date.parse(event.startsAt) > current.getTime() &&
          Date.parse(event.startsAt) < Date.parse(range.to),
      )
      .map((event) => `${Date.parse(event.startsAt)} ${event.title.trim().toLowerCase()}`),
  ).size;
}

/** Tasks planned or due in the range, so one moved further out no longer counts. */
function tasksWithin(
  tasks: readonly TodayGlanceCommitment[],
  range: TodayGlanceRange,
  zone: string,
) {
  const date = dateIn(zone, new Date(range.from));
  return tasks.filter(
    (task) =>
      task.workDay === date ||
      [task.scheduledAt, task.dueAt].some(
        (at) =>
          at !== null &&
          Date.parse(at) >= Date.parse(range.from) &&
          Date.parse(at) < Date.parse(range.to),
      ),
  );
}

/**
 * The coordinator's line while it still holds: its time has not passed, everything it names is
 * still there, and every source was read. A reply sent since then takes "Dana is waiting" away.
 */
function standingDay(
  day: CoordinatorDay | undefined,
  covered: boolean,
  known: ReadonlySet<string>,
  current: Date,
): TodayGlance["day"] | null {
  if (!day || !covered || Date.parse(day.until) <= current.getTime()) return null;
  return day.about.every((id) => known.has(id)) ? { sentence: day.sentence } : null;
}

/** Tomorrow's timed events and tasks in time order. All-day events have no moment to show. */
function tomorrowItems(
  events: readonly CalendarEvent[],
  tasks: readonly TodayGlanceCommitment[],
  range: TodayGlanceRange,
): TodayGlanceTomorrowItem[] {
  const within = (at: string | null): at is string =>
    at !== null &&
    Date.parse(at) >= Date.parse(range.from) &&
    Date.parse(at) < Date.parse(range.to);
  return [
    ...events
      .filter((event) => !event.allDay && event.status !== "cancelled" && within(event.startsAt))
      .map((event) => ({
        at: event.startsAt,
        kind: "event" as const,
        location: event.location,
        path: `/calendar?event=${encodeURIComponent(event.id)}`,
        recordId: event.id,
        title: event.title,
      })),
    ...tasks.flatMap((task) => {
      const kind = within(task.scheduledAt) ? "planned" : "due";
      const at = kind === "planned" ? task.scheduledAt : task.dueAt;
      return within(at)
        ? [
            {
              at,
              kind,
              location: null,
              path: commitmentPath(task),
              recordId: task.id,
              title: task.title,
            } as const,
          ]
        : [];
    }),
  ]
    .sort((left, right) => Date.parse(left.at) - Date.parse(right.at))
    .slice(0, TODAY_GLANCE_TOMORROW_LIMIT);
}

function mailItem(thread: MailGlanceNeedsReply, agentConnected: boolean): TodayGlanceItem {
  return {
    action: "open",
    ...(agentConnected && thread.deadlineAt ? { actBy: thread.deadlineAt } : {}),
    at: thread.waitingSince,
    context: `From ${thread.from.name ?? thread.from.address}`,
    id: `mail_thread:${thread.threadId}`,
    kind: "mail_thread",
    path: `/mail?thread=${encodeURIComponent(thread.threadId)}`,
    person: thread.from.name || thread.from.address,
    personAddress: thread.from.address,
    reason: agentConnected ? oneLine(thread.reason) : null,
    recordId: thread.threadId,
    title: thread.subject.trim() || "(No subject)",
    urgency: "due_today",
    workspace: "mail",
  };
}

/** Days Today mentions a paycheck, its arrival included. Finances keeps asking until the next one. */
const PAYDAY_ROW_DAYS = 3;

/** One row for the paycheck, however many goals could use it. No amount: widgets show titles. */
function paydayItems({
  asOf,
  paycheck,
  decisions,
}: Pick<FinancePayday, "asOf" | "paycheck" | "decisions">): TodayGlanceItem[] {
  if (!paycheck || !decisions.length) return [];
  const age = (Date.parse(asOf) - Date.parse(paycheck.receivedDate)) / 86_400_000;
  if (age >= PAYDAY_ROW_DAYS) return [];
  const [only] = decisions;
  return [
    {
      action: "open",
      at: null,
      context:
        decisions.length === 1 && only
          ? `${only.goalName} could use some of it`
          : `${decisions.length} goals could use some of it`,
      id: `finance_review:payday:${paycheck.transactionId}`,
      kind: "finance_review",
      path: "/finances/payday",
      reason: null,
      recordId: paycheck.transactionId,
      title: `${oneLine(paycheck.name) ?? "Your paycheck"} arrived`,
      urgency: "due_today",
      workspace: "finances",
    },
  ];
}

/** `dueAt` is the linked task's own deadline: one line of context, never a second count. */
function decisionItem(
  proposal: ScheduleProposal,
  current: Date,
  timeZone: string,
  dueAt: string | null,
): TodayGlanceItem {
  const verb = proposal.workspace === "calendar" ? "Move" : "Schedule";
  const actBy = scheduleActBy(proposal, current);
  const context = [
    `${verb} to ${dateTimeLabel(proposal.scheduledAt, timeZone)}?`,
    ...(actBy === proposal.scheduledAt ? [] : [`Decide by ${dateTimeLabel(actBy, timeZone)}`]),
    ...(dueAt && proposal.workspace === "tasks" ? [`Due ${dateTimeLabel(dueAt, timeZone)}`] : []),
  ].join(" · ");
  return {
    action: "yes_no",
    // Preserve legacy reads so clients distinguish an unversioned receipt from a stale one.
    ...(proposal.decisionRevision === undefined
      ? {}
      : { decisionRevision: proposal.decisionRevision }),
    actBy,
    at: proposal.scheduledAt,
    context,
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

/**
 * Finance's own left-to-spend sentence ("$420 left until Friday", "You're $80 short until
 * Friday"). Today computes no money of its own; when Finance can't tell, there is no line.
 */
function moneyLine(
  glance: FinanceGlance | null,
  current: Date,
  timeZone: string,
): TodayGlanceMoney | null {
  if (!glance?.leftToSpend || !glance.reason) return null;
  const { amountCents, untilDate } = glance.leftToSpend;
  const today = dateIn(timeZone, current);
  const days = Math.round((Date.parse(untilDate) - Date.parse(today)) / 86_400_000);
  // Rounded down, so spending it every day never ends short.
  const each = days > 1 ? Math.floor(amountCents / days / 100) : 0;
  const amount = new Intl.NumberFormat("en-US", {
    currency: glance.currencyCode ?? "USD",
    maximumFractionDigits: 0,
    style: "currency",
  }).format(each);
  return {
    path: "/finances",
    text: glance.reason,
    ...(each > 0 && glance.currencyCode ? { daily: `${amount} a day until payday` } : {}),
    verdict: glance.headline,
  };
}

function oneLine(value: string | null): string | null {
  const line = value?.replace(/\s+/g, " ").trim();
  return line ? line : null;
}

/** Rank and count every commitment, but format only the tasks and reminders on screen. */
function withDueLabels(rows: TodayGlanceItem[], today: TodayGlanceRange, timeZone: string) {
  let date: Intl.DateTimeFormat | undefined;
  let time: Intl.DateTimeFormat | undefined;
  return rows.map((row) => {
    if ((row.kind !== "task" && row.kind !== "reminder") || !row.at) return row;
    const due = Date.parse(row.at);
    if (due < Date.parse(today.from)) {
      date ??= new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone });
      return { ...row, context: `Was due ${date.format(due)}` };
    }
    time ??= new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone });
    const label = time.format(due).replace(/\u202f/g, " ");
    return { ...row, context: row.urgency === "overdue" ? `Was due ${label}` : `Due ${label}` };
  });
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
