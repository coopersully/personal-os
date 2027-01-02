import { daysBetween, PROGRESS_OLD_TASK_DAYS, type Task } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { getItemAsync, setItemAsync } from "../../components/device-storage";
import { Action } from "../../components/forms/form-rows";
import { Placeholder } from "../../components/placeholder";
import { useAuth } from "../auth/context";
import {
  type DecisionResult,
  type DecisionSide,
  DecisionStack,
  type StackDecision,
} from "../decisions/decision-stack";
import { undoOutcome } from "../decisions/undo-outcome";
import { refreshTaskReads } from "../tasks/data";
import { ProgressSubpage } from "./frame";

const dayMs = 86_400_000;
/** A task that was kept isn't asked about again for this long. */
const keptDays = 60;
const keptKey = (owner: string) => `personal-os.progress-kept.v1.${owner}`;

/** Open tasks that have waited, oldest first. One that repeats makes its own next, so it's left out. */
export const oldTasks = (tasks: readonly Task[], now: Date) =>
  tasks
    .filter(
      (task) =>
        !task.recurrence &&
        now.getTime() - Date.parse(task.createdAt) >= PROGRESS_OLD_TASK_DAYS * dayMs,
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

/** What was kept lately, by task, with the day it was kept. */
type Kept = Record<string, string>;
export function readKept(saved: string | null, today: string): Kept {
  try {
    const all = JSON.parse(saved ?? "{}") as Kept;
    return Object.fromEntries(
      Object.entries(all).filter(([, day]) => daysBetween(day, today) < keptDays),
    );
  } catch {
    return {};
  }
}

/** The old tasks one at a time: keep it, or remove it with Undo. */
export function SortOldTasksPage() {
  const { session, state } = useAuth();
  const api = session.api();
  const client = useQueryClient();
  const owner = state.user?.id;
  const scope = useRef(owner);
  scope.current = owner;
  const today = new Date().toISOString().slice(0, 10);
  const query = useQuery({
    queryKey: ["tasks", "old", owner],
    queryFn: async () => {
      const tasks: Task[] = [];
      let cursor: string | null = null;
      do {
        const page = await api.listTasks({
          lifecycle: "open",
          limit: 100,
          ...(cursor ? { cursor } : {}),
        });
        tasks.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      return oldTasks(tasks, new Date());
    },
    enabled: !!owner,
  });
  const [kept, setKept] = useState<Kept | null>(null);
  useEffect(() => {
    if (!owner) return;
    let current = true;
    void getItemAsync(keptKey(owner))
      .catch(() => null)
      .then((saved) => {
        if (current) setKept(readKept(saved, today));
      });
    return () => {
      current = false;
    };
  }, [owner, today]);
  const keep = (next: Kept) => {
    setKept(next);
    // A device that can't save it asks again next time.
    if (owner)
      void Promise.resolve(setItemAsync(keptKey(owner), JSON.stringify(next))).catch(() => {});
  };
  const tasks = kept && query.data?.filter(({ id }) => !kept[id]);
  const reread = () =>
    Promise.all([refreshTaskReads(client), client.invalidateQueries({ queryKey: ["progress"] })]);

  // Once every one is answered the page stops offering it for four weeks. Its numbers are last
  // week's, so they can't show it yet.
  const [answered, setAnswered] = useState(false);
  const finished = answered && !!tasks && !tasks.length;
  useEffect(() => {
    if (!finished) return;
    void session
      .api()
      .restProgress({ kind: "sort_old_tasks", resting: true })
      .then(() => client.invalidateQueries({ queryKey: ["progress"] }))
      .catch(() => {});
  }, [finished, session, client]);

  async function decide({ task }: { task: Task }, side: DecisionSide): Promise<DecisionResult> {
    const before = kept ?? {};
    if (side === "yes") {
      keep({ ...before, [task.id]: today });
      setAnswered(true);
      return {
        outcome: "applied",
        title: "Kept",
        undo: async () => {
          keep(before);
          return "undone";
        },
      };
    }
    const started = owner;
    const removed = await api.trashTask(task.id, { expectedRevision: task.revision });
    if (scope.current !== started) return { outcome: "abandoned" };
    setAnswered(true);
    await reread();
    return {
      outcome: "applied",
      title: `${task.title} removed`,
      undo: async () => {
        if (scope.current !== started) return "refused";
        try {
          await api.restoreTask(task.id, { expectedRevision: removed.revision });
          return "undone";
        } catch (error) {
          return undoOutcome(error);
        } finally {
          await reread();
        }
      },
    };
  }
  const decisions = (tasks ?? []).map((task): StackDecision & { task: Task } => ({
    key: `${task.id}:${task.revision}`,
    workspace: "tasks",
    question: `Keep “${task.title}”?`,
    reason: `Added ${daysBetween(task.createdAt, today)} days ago${task.dueAt ? "" : ", with no date"}.`,
    yesLabel: "Keep task",
    noLabel: "Remove task",
    task,
  }));
  return (
    <ProgressSubpage
      title="Old tasks"
      parent="/tasks/progress"
      heading={!tasks ? "Old tasks" : tasks.length ? "Still want to do these?" : "All sorted"}
      {...(tasks
        ? {
            detail: tasks.length
              ? "Removed tasks go to Trash, where you can get them back."
              : "Nothing else has waited over 60 days.",
          }
        : {})}
    >
      {query.isPending && <Placeholder label="Finding your oldest tasks" shape="card" />}
      {query.isError && !query.data && (
        <Action label="Try again" onPress={() => void query.refetch()} />
      )}
      <DecisionStack decisions={decisions} decide={decide} />
    </ProgressSubpage>
  );
}
