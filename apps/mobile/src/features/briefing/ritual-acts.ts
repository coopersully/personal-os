import {
  createTaskInputSchema,
  type KnowledgeMutationInput,
  localClockAt,
  localDateTimeToUtc,
  parseLocalDate,
  type TaskWorkspaceItem,
  type TodayGlanceTomorrowItem,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useRef, useState } from "react";
import { useAuth } from "../auth/context";
import { sentenceTitle } from "../knowledge/presentation";
import {
  actWithUndo,
  allPages,
  itemKey,
  planWithUndo,
  refreshTaskReads,
  uniqueItems,
  useTaskAction,
  useTaskApi,
} from "../tasks/data";
import { useLocalDay } from "../tasks/today-data";
import { dayAhead, dueWords, type LocalDay, splitToday } from "../tasks/today-items";
import { glanceKey } from "./live-data";

/** Where a written line can also go. */
export type WriteTo = "keep" | "todo" | "memory";
/** What happens to something left at the end of the day. Anything untouched moves to tomorrow. */
export type SortChoice = "done" | "drop";

type Undo = () => Promise<unknown>;
const undoAll = async (undos: readonly Undo[]) => {
  let refused: unknown;
  // Last first, so a change made on top of another comes off before it. One that is refused, because
  // the item changed since, doesn't keep the others from going back.
  for (const undo of [...undos].reverse()) await undo().catch((error) => (refused ??= error));
  if (refused) throw refused;
};

/** "3 done, 1 moved": what sorting the day did, as its saved answer. */
export function sortedLine(count: { done: number; moved: number; dropped: number }) {
  return (
    [
      count.done && `${count.done} done`,
      count.moved && `${count.moved} moved`,
      count.dropped && `${count.dropped} dropped`,
    ]
      .filter(Boolean)
      .join(", ") || "Nothing left"
  );
}

/** Tomorrow for a task or reminder. Time already reserved today keeps its hour. */
export function tomorrowPlan(item: TaskWorkspaceItem, day: LocalDay) {
  const target = dayAhead(day, 1);
  const reserved = item.kind === "task" ? item.record.scheduledAt : null;
  // The same time on the clock, also when the clocks change overnight.
  const kept = (at: string) => {
    const clock = localClockAt(new Date(at), day.timeZone);
    return clock
      ? localDateTimeToUtc(parseLocalDate(target.date), clock.minute, day.timeZone).toISOString()
      : target.at;
  };
  const today = (at: string | null) => !!at && at >= day.from && at < day.to;
  const { dueAt } = item.record;
  return {
    task: {
      workDay: target.date,
      ...(reserved && today(reserved) && { scheduledAt: kept(reserved) }),
    },
    reminder: { dueAt: dueAt && today(dueAt) ? kept(dueAt) : target.at },
  };
}

/** Open To-do items for a ritual: today's own first, then the rest, most urgent first. */
export function useRitualTasks(wanted: "pick" | "sort") {
  const api = useTaskApi();
  const day = useLocalDay();
  const query = useQuery({
    // Under the tasks root, so every task change rereads it.
    queryKey: ["tasks", "ritual", wanted, day.date],
    meta: { scopedReadFeedback: true },
    queryFn: async () => {
      const open = { sort: "auto", status: "open" } as const;
      const today = uniqueItems(
        await allPages<TaskWorkspaceItem>((cursor) =>
          api.listTaskWorkspace({ ...open, view: "today", limit: 100, cursor }),
        ),
      );
      const split = splitToday(today, day);
      const due = [...split.today, ...split.older];
      if (wanted === "sort" || due.length >= pickRows) return due;
      const rest = await api.listTaskWorkspace({ ...open, view: "all", limit: 20 });
      const shown = new Set(due.map(itemKey));
      return [...due, ...rest.items.filter((item) => !shown.has(itemKey(item)))];
    },
  });
  const items = query.data?.filter((item) => !item.readOnly);
  return {
    day,
    failed: query.isError && !query.data,
    items: wanted === "pick" ? items?.slice(0, pickRows) : items,
  };
}
const pickRows = 6;

/** The quiet line under an item: when it is due or planned. */
export function itemLine(item: TaskWorkspaceItem, day: LocalDay): string | null {
  const due = dueWords(item.record.dueAt, day, true);
  if (due) return due;
  return item.kind === "task" && item.record.workDay === day.date ? "Planned today" : null;
}

/**
 * What a step does outside the ritual. Each act is one toast from start to outcome with an Undo,
 * and resolves to whether it happened, so a step is never ticked for something that failed.
 */
export function useRitualActs() {
  const api = useTaskApi();
  const day = useLocalDay();
  const client = useQueryClient();
  const owner = useAuth().state.user?.id;
  const { run, pending } = useTaskAction();
  // What was set for tomorrow during this visit, by record, so it can't be set twice.
  const [set, setSet] = useState<Record<string, string>>({});
  const reread = () => client.invalidateQueries({ queryKey: glanceKey(owner) });
  const later = (undo: Undo) => async () => {
    await undo();
    void reread();
  };
  // A try whose answer got lost may still have been saved. Trying the same thing again reuses its
  // key, so it can't be added twice; once it is confirmed, the same words are something new.
  const keys = useRef(new Map<string, string>());
  async function once<T>(body: object, save: (key: string) => Promise<T>) {
    const words = JSON.stringify(body);
    const key = keys.current.get(words) ?? randomUUID();
    keys.current.set(words, key);
    const saved = await save(key);
    keys.current.delete(words);
    return saved;
  }
  const newTask = (title: string, extra: object = {}) => {
    const body = {
      title: title.slice(0, 240),
      // A long thought keeps every word in the task's notes.
      ...(title.length > 240 && { notes: title }),
      ...extra,
    };
    return once(body, (idempotencyKey) =>
      api.createTask(createTaskInputSchema.parse({ ...body, idempotencyKey })),
    );
  };

  async function put(items: readonly TaskWorkspaceItem[], added: string) {
    const undos: Undo[] = [];
    const count = items.length + (added ? 1 : 0);
    return run(
      "Updating To-do…",
      async () => {
        const first = { priority: "high" } as const;
        try {
          for (const item of items)
            undos.push(await planWithUndo(api, item, { ...first, workDay: day.date }, first));
          if (added) {
            const task = await newTask(added, { ...first, workDay: day.date });
            undos.push(() => api.trashTask(task.id, { expectedRevision: task.revision }));
          }
        } catch (error) {
          // All or none: what was already moved up goes back before the step says it failed.
          await undoAll(undos).catch(() => {});
          // Those items have new revisions now, which the next try needs.
          await refreshTaskReads(client);
          throw error;
        }
      },
      () => void reread(),
      undefined,
      () => ({ message: count === 1 ? "First in To-do" : `${count} first in To-do` }),
      later(() => undoAll(undos)),
    );
  }

  async function sort(
    items: readonly TaskWorkspaceItem[],
    choices: Readonly<Record<string, SortChoice>>,
  ): Promise<string | null> {
    const undos: Undo[] = [];
    const count = { done: 0, moved: 0, dropped: 0 };
    let failed = 0;
    await run(
      "Sorting your day…",
      async () => {
        for (const item of items) {
          const choice = choices[itemKey(item)];
          try {
            if (choice === "done") {
              undos.push((await actWithUndo(api, item, "complete")).undo);
              count.done++;
            } else if (choice === "drop") {
              undos.push(await drop(item));
              count.dropped++;
            } else {
              const plan = tomorrowPlan(item, day);
              undos.push(await planWithUndo(api, item, plan.task, plan.reminder));
              count.moved++;
            }
          } catch {
            failed++;
          }
        }
      },
      () => void reread(),
      undefined,
      () =>
        failed
          ? {
              message: `${failed} of ${items.length} couldn’t be changed. Try ${failed === 1 ? "it" : "them"} again.`,
              error: true,
            }
          : { message: sortedLine(count) },
      later(() => undoAll(undos)),
    );
    return failed || undos.length < items.length ? null : sortedLine(count);
  }
  /** One date of a repeating task is skipped; everything else goes where Undo can find it. */
  async function drop(item: TaskWorkspaceItem): Promise<Undo> {
    if (item.kind === "reminder") return (await actWithUndo(api, item, "trash")).undo;
    if (!item.record.recurrence) return (await actWithUndo(api, item, "cancel")).undo;
    const { id, revision } = item.record;
    const { task } = await api.skipTask(id, { expectedRevision: revision });
    return () => api.reopenTask(task.id, { expectedRevision: task.revision });
  }

  function send(text: string, to: Exclude<WriteTo, "keep">) {
    if (to === "todo")
      return run(
        "Adding to To-do…",
        () => newTask(text),
        () => void reread(),
        undefined,
        () => ({ message: "Added to To-do" }),
        (task) => api.trashTask(task.id, { expectedRevision: task.revision }),
      );
    return run(
      "Saving to memory…",
      () => {
        const memory: Omit<KnowledgeMutationInput, "mutationKey"> = {
          content: {
            kind: "fact",
            value: {
              subject: "owner",
              predicate: sentenceTitle(text),
              value: { type: "string", value: text },
            },
          },
          scope: { workspace: null },
          tags: ["personal"],
          evidence: [{ type: "statement", wording: text }],
        };
        return once(memory, (mutationKey) => api.saveKnowledge({ ...memory, mutationKey }));
      },
      undefined,
      undefined,
      () => ({ message: "Remembered" }),
      async (saved) => {
        if (saved.outcome === "readable")
          await api.updateKnowledge({
            action: "trash",
            recordId: saved.recordId,
            expectedRevision: saved.record.revision,
            mutationKey: randomUUID(),
          });
      },
    );
  }

  const mark = (recordId: string, words?: string) =>
    setSet(({ [recordId]: _old, ...rest }) => (words ? { ...rest, [recordId]: words } : rest));
  /** A reminder half an hour before something tomorrow. */
  const remind = (item: TodayGlanceTomorrowItem) =>
    run(
      "Adding a reminder…",
      () =>
        api.createReminder({
          title: item.title,
          notes: null,
          dueAt: new Date(Date.parse(item.at) - 30 * 60_000).toISOString(),
          timezone: day.timeZone,
          priority: "medium",
        }),
      () => mark(item.recordId, "Reminder on"),
      undefined,
      () => ({ message: "Reminder set for 30 minutes before" }),
      async (reminder) => {
        await api.trashReminder(reminder.id, reminder.updatedAt);
        mark(item.recordId);
      },
    );
  /** Moves a planned task an hour later. */
  const pushBack = (item: TodayGlanceTomorrowItem, clock: (at: string) => string) =>
    run(
      "Moving it later…",
      async () => {
        const { id, revision, scheduledAt } = await api.getTask(item.recordId);
        // An hour after when it is planned now, which can be newer than what the step shows.
        const at = new Date(Date.parse(scheduledAt ?? item.at) + 60 * 60_000).toISOString();
        const saved = await api.updateTask(id, { scheduledAt: at, expectedRevision: revision });
        const undo = () => api.updateTask(id, { scheduledAt, expectedRevision: saved.revision });
        return { at, undo };
      },
      ({ at }) => {
        mark(item.recordId, `Now ${clock(at)}`);
        void reread();
      },
      undefined,
      ({ at }) => ({ message: `Moved to ${clock(at)}` }),
      async ({ undo }) => {
        await undo();
        mark(item.recordId);
        void reread();
      },
    );
  return { pending, put, sort, send, remind, pushBack, set };
}
export type RitualActs = ReturnType<typeof useRitualActs>;
