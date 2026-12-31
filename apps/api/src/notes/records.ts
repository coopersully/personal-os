import {
  calendarEvents,
  calendars,
  type Database,
  financeAccounts,
  goals,
  mailThreads,
  notePages,
  reminders,
  taskLists,
  taskProjects,
  users,
} from "@personal-os/database";
import {
  type AccessScope,
  type NoteRecord,
  type NoteRecordKind,
  type NoteRecordRef,
  noteRecordKindSchema,
} from "@personal-os/domain";
import { and, asc, desc, eq, inArray, isNull, type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { Principal } from "../types.js";

type Reader = Pick<Database, "select">;
type Found = Omit<Extract<NoteRecord, { state: "ok" }>, "kind" | "state">;
/** Which rows to read: the ones a page points at, or the ones whose title has these words. */
type RecordPick = { ids: string[] } | { terms: string[] };

/** A record block shows nothing the caller could not already read in the record's workspace. */
const readScopes: Record<NoteRecordKind, AccessScope> = {
  page: "notes:read",
  task: "tasks:read",
  project: "tasks:read",
  goal: "goals:read",
  event: "calendar:read",
  mail: "mail:read",
  account: "finances:read",
};
const perKind = 6;

/** `%` and `_` in the person's words are words. */
export const likePattern = (term: string) => `%${term.replace(/[\\%_]/g, "\\$&")}%`;

/** Agents never see a private page: not its title, and not that it is there. */
export const visiblePages = (principal: Principal): SQL | undefined =>
  and(
    eq(notePages.userId, principal.userId),
    principal.actorType === "user" ? undefined : eq(notePages.private, false),
  );

const perDay = 20;
/** What a day already holds: its events in order, then the open tasks due on it. */
export async function dayRecords(
  db: Reader,
  { userId, scopes }: Principal,
  day: string,
): Promise<NoteRecordRef[]> {
  const zone = sql`case when ${calendarEvents.allDay} and ${calendarEvents.provider} <> 'local' then 'UTC' else ${users.planningTimezone} end`;
  const from = sql`(${day}::date)::timestamp at time zone (${zone})`;
  const to = sql`(${day}::date + 1)::timestamp at time zone (${zone})`;
  const events = scopes.has("calendar:read")
    ? await db
        .select({ id: calendarEvents.id })
        .from(calendarEvents)
        .innerJoin(users, eq(users.id, calendarEvents.userId))
        .innerJoin(
          calendars,
          and(
            eq(calendars.id, calendarEvents.calendarId),
            eq(calendars.userId, calendarEvents.userId),
          ),
        )
        .where(
          and(
            eq(calendarEvents.userId, userId),
            isNull(calendarEvents.deletedAt),
            isNull(calendars.deletedAt),
            eq(calendars.isSelected, true),
            // Time held on another calendar for an event is that event again.
            isNull(calendarEvents.blockSourceEventId),
            sql`${calendarEvents.status} <> 'cancelled'`,
            sql`${calendarEvents.startsAt} < ${to}`,
            sql`(${calendarEvents.endsAt} > ${from} or ${calendarEvents.startsAt} >= ${from})`,
          ),
        )
        .orderBy(desc(calendarEvents.allDay), asc(calendarEvents.startsAt), asc(calendarEvents.id))
        .limit(perDay)
    : [];
  const tasks = scopes.has("tasks:read")
    ? await db
        .select({ id: reminders.id })
        .from(reminders)
        .innerJoin(users, eq(users.id, reminders.userId))
        .where(
          and(
            eq(reminders.userId, userId),
            eq(reminders.kind, "task"),
            isNull(reminders.deletedAt),
            eq(reminders.taskLifecycle, "open"),
            sql`(${reminders.dueAt} at time zone ${users.planningTimezone})::date = ${day}::date`,
          ),
        )
        .orderBy(asc(reminders.dueAt), asc(reminders.id))
        .limit(perDay)
    : [];
  return [
    ...events.map(({ id }) => ({ kind: "event" as const, id })),
    ...tasks.map(({ id }) => ({ kind: "task" as const, id })),
  ];
}

export function createNoteRecords(db: Reader) {
  async function read(
    principal: Principal,
    kind: NoteRecordKind,
    pick: RecordPick,
  ): Promise<Found[]> {
    const { userId } = principal;
    const picks = (id: AnyPgColumn, title: SQL) =>
      "ids" in pick
        ? inArray(id, pick.ids)
        : and(...pick.terms.map((term) => sql`${title} ilike ${likePattern(term)}`));
    const limit = "ids" in pick ? pick.ids.length : perKind;
    const plain = { icon: null, color: null };
    switch (kind) {
      case "page": {
        const rows = await db
          .select({
            id: notePages.id,
            title: notePages.title,
            kind: notePages.kind,
            icon: notePages.icon,
            color: notePages.color,
          })
          .from(notePages)
          .where(
            and(
              visiblePages(principal),
              isNull(notePages.trashedAt),
              "ids" in pick ? undefined : eq(notePages.template, false),
              picks(notePages.id, sql`${notePages.title}`),
            ),
          )
          .orderBy(desc(notePages.updatedAt))
          .limit(limit);
        return rows.map((row) => ({
          id: row.id,
          title: row.title || "Untitled",
          detail: row.kind === "collection" ? "Collection" : null,
          done: false,
          icon: row.icon,
          color: row.color,
        }));
      }
      case "task": {
        const rows = await db
          .select({
            id: reminders.id,
            title: reminders.title,
            lifecycle: reminders.taskLifecycle,
            list: taskLists.name,
            due: sql<
              string | null
            >`to_char(${reminders.dueAt} at time zone ${users.planningTimezone}, 'FMMon FMDD')`,
          })
          .from(reminders)
          .innerJoin(users, eq(users.id, reminders.userId))
          .leftJoin(taskLists, eq(taskLists.id, reminders.taskListId))
          .where(
            and(
              eq(reminders.userId, userId),
              eq(reminders.kind, "task"),
              isNull(reminders.deletedAt),
              picks(reminders.id, sql`${reminders.title}`),
            ),
          )
          .orderBy(
            sql`${reminders.taskLifecycle} is distinct from 'open'`,
            desc(reminders.updatedAt),
          )
          .limit(limit);
        return rows.map((row) => ({
          id: row.id,
          title: row.title,
          detail: row.due ? `Due ${row.due}` : row.list,
          done: row.lifecycle === "completed",
          ...plain,
        }));
      }
      case "project": {
        const open = sql<number>`(select count(*)::int from ${reminders} t where t.user_id = "task_projects"."user_id" and t.task_project_id = "task_projects"."id" and t.kind = 'task' and t.deleted_at is null and t.task_lifecycle = 'open')`;
        const rows = await db
          .select({
            id: taskProjects.id,
            title: taskProjects.name,
            lifecycle: taskProjects.lifecycle,
            open,
          })
          .from(taskProjects)
          .where(
            and(
              eq(taskProjects.userId, userId),
              isNull(taskProjects.deletedAt),
              picks(taskProjects.id, sql`${taskProjects.name}`),
            ),
          )
          .orderBy(desc(taskProjects.updatedAt))
          .limit(limit);
        return rows.map((row) => ({
          id: row.id,
          title: row.title,
          detail: row.open ? `${row.open} open` : null,
          done: row.lifecycle === "completed",
          ...plain,
        }));
      }
      case "goal": {
        const rows = await db
          .select({
            id: goals.id,
            title: goals.title,
            progress: goals.progress,
            status: goals.status,
          })
          .from(goals)
          .where(and(eq(goals.userId, userId), picks(goals.id, sql`${goals.title}`)))
          .orderBy(desc(goals.updatedAt))
          .limit(limit);
        return rows.map((row) => ({
          id: row.id,
          title: row.title,
          detail: row.status === "paused" ? "Paused" : `${row.progress}%`,
          done: row.status === "completed",
          ...plain,
        }));
      }
      case "event": {
        // A provider's all-day event is a date at UTC midnight; a local one starts at home's.
        const zone = sql`case when ${calendarEvents.allDay} and ${calendarEvents.provider} <> 'local' then 'UTC' else ${users.planningTimezone} end`;
        const rows = await db
          .select({
            id: calendarEvents.id,
            title: calendarEvents.title,
            when: sql<string>`to_char(${calendarEvents.startsAt} at time zone (${zone}), case when ${calendarEvents.allDay} then 'Dy, FMMon FMDD' else 'Dy, FMMon FMDD, FMHH12:MI AM' end)`,
            over: sql<boolean>`${calendarEvents.endsAt} < now()`,
          })
          .from(calendarEvents)
          .innerJoin(users, eq(users.id, calendarEvents.userId))
          .innerJoin(
            calendars,
            and(
              eq(calendars.id, calendarEvents.calendarId),
              eq(calendars.userId, calendarEvents.userId),
            ),
          )
          .where(
            and(
              eq(calendarEvents.userId, userId),
              isNull(calendarEvents.deletedAt),
              isNull(calendars.deletedAt),
              "ids" in pick ? undefined : sql`${calendarEvents.status} <> 'cancelled'`,
              picks(calendarEvents.id, sql`${calendarEvents.title}`),
            ),
          )
          // Nearest to now first: a note is usually about what just happened or is next.
          .orderBy(sql`abs(extract(epoch from ${calendarEvents.startsAt} - now()))`)
          .limit(limit);
        return rows.map((row) => ({
          id: row.id,
          title: row.title,
          detail: row.when,
          done: row.over,
          ...plain,
        }));
      }
      case "mail": {
        const rows = await db
          .select({
            id: mailThreads.id,
            title: mailThreads.subject,
            from: mailThreads.from,
          })
          .from(mailThreads)
          .where(
            and(
              eq(mailThreads.userId, userId),
              isNull(mailThreads.deletedAt),
              picks(mailThreads.id, sql`${mailThreads.subject}`),
            ),
          )
          .orderBy(desc(mailThreads.receivedAt))
          .limit(limit);
        return rows.map((row) => ({
          id: row.id,
          title: row.title || "No subject",
          detail: row.from?.name || row.from?.address || null,
          done: false,
          ...plain,
        }));
      }
      case "account": {
        const rows = await db
          .select({
            id: financeAccounts.id,
            title: sql<string>`coalesce(${financeAccounts.userAlias}, ${financeAccounts.name})`,
            institution: financeAccounts.institution,
          })
          .from(financeAccounts)
          .where(
            and(
              eq(financeAccounts.userId, userId),
              picks(
                financeAccounts.id,
                sql`concat(${financeAccounts.userAlias}, ' ', ${financeAccounts.name}, ' ', ${financeAccounts.institution})`,
              ),
            ),
          )
          .limit(limit);
        return rows.map((row) => ({
          id: row.id,
          title: row.title,
          detail: row.institution,
          done: false,
          ...plain,
        }));
      }
    }
  }

  return {
    /** Today's title and one line of detail for each record, in the order they were asked for. */
    async resolve(principal: Principal, refs: readonly NoteRecordRef[]): Promise<NoteRecord[]> {
      const found = new Map<string, NoteRecord>();
      for (const kind of noteRecordKindSchema.options) {
        const ids = [...new Set(refs.filter((ref) => ref.kind === kind).map(({ id }) => id))];
        if (!ids.length || !principal.scopes.has(readScopes[kind])) continue;
        for (const row of await read(principal, kind, { ids }))
          found.set(`${kind}/${row.id}`, { kind, state: "ok", ...row });
      }
      return refs.map(
        ({ kind, id }) =>
          found.get(`${kind}/${id}`) ?? {
            kind,
            id,
            state: principal.scopes.has(readScopes[kind]) ? "missing" : "no_access",
          },
      );
    },
    /** Records to put on a page. With no words, the ones used or due most recently. */
    async search(
      principal: Principal,
      query: { q: string; kind?: NoteRecordKind | undefined },
    ): Promise<NoteRecord[]> {
      const terms = query.q.split(/\s+/).filter(Boolean).slice(0, 12);
      const kinds = query.kind ? [query.kind] : noteRecordKindSchema.options;
      const results: NoteRecord[] = [];
      for (const kind of kinds)
        if (principal.scopes.has(readScopes[kind]))
          for (const row of await read(principal, kind, { terms }))
            results.push({ kind, state: "ok", ...row });
      return results;
    },
  };
}
