import { addLocalDays, localDateAt, localDateTimeToUtc, type Task } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/api";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { SwipeDecisionCard } from "../reviews/swipe-decision-card.js";

export function WeeklyPlan({
  disabled,
  timeZone,
  occurrenceId,
}: {
  disabled: boolean;
  timeZone: string;
  occurrenceId: string;
}) {
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const lock = useRef(false);
  const now = new Date();
  const today = localDateAt(now, timeZone);
  const first = localDateTimeToUtc(today, 540, timeZone) <= now ? addLocalDays(today, 1) : today;
  const until = localDateTimeToUtc(addLocalDays(first, 7), 0, timeZone).toISOString();
  const key = ["weekly-plan", occurrenceId, until];
  const plan = useQuery({
    queryKey: key,
    enabled: !disabled,
    refetchInterval: 15000,
    queryFn: async () => {
      const { schedules } = await api.getTasksHostSetup();
      if (schedules.some((s) => s.state === "active")) {
        const [tasks, deferrals] = await Promise.all([
          api.listScheduleProposals("tasks"),
          api.listDecisionDeferrals(),
        ]);
        return {
          agent: true as const,
          card: tasks.find(
            (task) =>
              !deferrals.deferred.some(
                (d) => d.workspace === "tasks" && d.id === task.id && d.revision === "1",
              ),
          ),
        };
      }
      const page = await api.listTaskWorkspace({
        view: "all",
        kind: "task",
        status: "open",
        reserved: "none",
        sort: "auto",
        limit: 50,
        dueBefore: until,
      });
      return {
        agent: false as const,
        tasks: page.items.flatMap((item) =>
          item.kind === "task" && !item.readOnly ? [item.record] : [],
        ),
      };
    },
  });
  type Undo = () => Promise<unknown>;
  async function run(label: string, action: () => Promise<Undo | undefined>) {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    const id = toast.loading("Updating plan…");
    try {
      const undo = await action();
      toast.success(label, {
        id,
        ...(undo
          ? {
              duration: 10000,
              action: {
                label: "Undo",
                onClick: () =>
                  void run("Undone", async () => {
                    await undo();
                    return undefined;
                  }),
              },
            }
          : {}),
      });
    } catch {
      toast.error("Couldn’t update the plan. Review the latest times and try again.", { id });
    } finally {
      await Promise.all(
        ["weekly-plan", "workspace-decisions", "tasks", "calendar", "today"].map((name) =>
          client.invalidateQueries({ queryKey: [name] }),
        ),
      );
      lock.current = false;
      setPending(false);
    }
  }
  if (plan.isError)
    return (
      <Button variant="outline" onClick={() => void plan.refetch()}>
        Retry loading plan
      </Button>
    );
  if (!plan.data) return <Spinner aria-label="Loading plan" />;
  const busy = disabled || pending;
  if (plan.data.agent) {
    const card = plan.data.card;
    if (!card) return <p>Nothing left to plan.</p>;
    const answer = (choice: "accept" | "decline") =>
      void run(choice === "accept" ? "Task scheduled" : "Skipped", async () => {
        await api.answerScheduleProposal("tasks", card.id, choice);
        return () => api.undoScheduleProposal("tasks", card.id);
      });
    const format = new Intl.DateTimeFormat(undefined, {
      timeZone,
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    return (
      <SwipeDecisionCard
        key={card.id}
        domain="tasks"
        title={card.title}
        summary={`${format.format(new Date(card.scheduledAt))}${card.endsAt ? ` – ${format.format(new Date(card.endsAt))}` : ""} · ${card.reason}`}
        disabled={busy}
        primary={{ label: "Schedule", run: () => answer("accept") }}
        secondary={{ label: "Skip", run: () => answer("decline") }}
      >
        <Link to={`/tasks?task=${encodeURIComponent(card.sourceId)}`}>
          Edit task or pick another time
        </Link>
      </SwipeDecisionCard>
    );
  }
  function reserve(task: Task, scheduledAt: string) {
    void run("Task scheduled", async () => {
      const updated = await api.updateTask(task.id, {
        scheduledAt,
        expectedRevision: task.revision,
      });
      return () =>
        api.updateTask(task.id, {
          scheduledAt: task.scheduledAt,
          expectedRevision: updated.revision,
        });
    });
  }
  if (!plan.data.tasks.length) return <p>Nothing left to plan.</p>;
  return (
    <>
      <p>Choose a morning to reserve 9 AM. Check your calendar for conflicts.</p>
      {plan.data.tasks.map((task) => (
        <fieldset key={task.id} disabled={busy} className="flex flex-wrap gap-2">
          <legend>{task.title}</legend>
          {Array.from({ length: 7 }, (_, index) => {
            const date = localDateTimeToUtc(addLocalDays(first, index), 540, timeZone);
            return (
              <Button
                type="button"
                variant="outline"
                size="sm"
                key={date.toISOString()}
                onClick={() => reserve(task, date.toISOString())}
              >
                {date.toLocaleDateString(undefined, { weekday: "short", timeZone })}
              </Button>
            );
          })}
        </fieldset>
      ))}
    </>
  );
}
