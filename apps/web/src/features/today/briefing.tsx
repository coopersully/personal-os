import {
  type TodayGlance,
  type TodayGlanceChecklistItem,
  type TodayGlanceItem,
  type TodayGlanceNextEvent,
  type TodayGlanceSource,
  todayGlanceVerdictLine,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/api";
import { InlineError, PageLoading, QueryFeedback } from "@/components/async-state";
import { CalendarIcon, CircleCheckIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { WorkspaceIcon, workspaceIdentities } from "@/components/workspace-identity";
import { useTaskCompletion } from "@/features/tasks/task-completion";
import { classifyMutationError } from "@/lib/feedback";
import { invalidateMaterial } from "@/lib/material-queries";

/**
 * Today's verdict-first briefing (December 7, 2026 contract). The server's glance is the single
 * source: this renderer never re-derives the verdict, the order or the coverage. Today owns no
 * records; every row links to its workspace record and every in-place write goes through that
 * workspace's own API.
 */
export const todayGlanceQueryKey = ["today-glance"] as const;

export const todayGlanceQuery = {
  queryFn: () => api.getTodayGlance(),
  queryKey: todayGlanceQueryKey,
  refetchInterval: 60_000,
};

export function TodayPage() {
  const glance = useQuery(todayGlanceQuery);
  if (glance.isError && !glance.data)
    return (
      <InlineError
        error={glance.error}
        retry={glance.refetch}
        title="Couldn’t load today’s briefing."
      />
    );
  if (glance.isPending || !glance.data) return <PageLoading workspace="today" />;
  return (
    <>
      <QueryFeedback query={glance} title="Couldn’t refresh today’s briefing." staleOnly />
      <TodayBriefing glance={glance.data} />
    </>
  );
}

export function TodayBriefing({ glance }: { glance: TodayGlance }) {
  const { agentConnected, timeZone } = glance;
  // Decision rows and per-row reasons are agent-only; the server sends none without an agent,
  // and the renderer keeps them hidden even if a stale payload carries one.
  const needsYou = agentConnected
    ? glance.needsYou
    : glance.needsYou.filter((item) => item.kind !== "decision");
  const calendar = glance.sources.find((source) => source.workspace === "calendar");
  return (
    <section aria-label="Today briefing" className="today-briefing" data-page="today">
      <h2 className="today-briefing__verdict" data-verdict={glance.verdict.kind}>
        {todayGlanceVerdictLine(glance.verdict, timeZone)}
      </h2>

      {needsYou.length > 0 ? (
        <section aria-labelledby="today-needs-you" className="today-briefing__section">
          <h3 id="today-needs-you" className="today-briefing__label">
            Needs you
          </h3>
          <ItemGroup aria-label="Needs you" className="today-briefing__list">
            {needsYou.map((item) => (
              <NeedsYouRow agentConnected={agentConnected} item={item} key={item.id} />
            ))}
          </ItemGroup>
        </section>
      ) : null}

      {/*
       * Daily checklist seam. The glance carries up to three Tasks items; the real Tasks daily
       * checklist lands separately (draft PR 470) and changes only what the server selects here.
       */}
      {glance.checklist.length > 0 ? (
        <section aria-labelledby="today-checklist" className="today-briefing__section">
          <h3 id="today-checklist" className="today-briefing__label">
            Daily checklist
          </h3>
          <ItemGroup aria-label="Daily checklist" className="today-briefing__list">
            {glance.checklist.map((item) => (
              <ChecklistRow item={item} key={item.id} />
            ))}
          </ItemGroup>
        </section>
      ) : null}

      {glance.nextEvent || calendar?.coverage === "covered" ? (
        <section aria-labelledby="today-coming-up" className="today-briefing__section">
          <h3 id="today-coming-up" className="today-briefing__label">
            Coming up
          </h3>
          {glance.nextEvent ? (
            <NextEventRow event={glance.nextEvent} timeZone={timeZone} />
          ) : (
            <p className="today-briefing__quiet">Nothing else on your calendar today.</p>
          )}
        </section>
      ) : null}

      {glance.handledCount > 0 ? (
        <section aria-labelledby="today-handled" className="today-briefing__section">
          <h3 id="today-handled" className="today-briefing__label">
            Handled for you
          </h3>
          <Item asChild size="sm" variant="outline">
            <Link to="/activity">
              <ItemMedia variant="icon">
                <CircleCheckIcon aria-hidden="true" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>
                  {glance.handledCount === 1
                    ? "1 thing handled today"
                    : `${glance.handledCount} things handled today`}
                </ItemTitle>
              </ItemContent>
            </Link>
          </Item>
        </section>
      ) : null}

      {/*
       * Due ritual card seam. The resting ritual card is being rebuilt in features/tracking
       * (slice 3); Today renders it here once that component exists.
       */}

      <section aria-labelledby="today-coverage" className="today-briefing__coverage">
        <h3 id="today-coverage" className="today-briefing__label">
          Coverage
        </h3>
        <ul>
          {glance.sources.map((source) => (
            <CoverageRow key={source.workspace} source={source} timeZone={timeZone} />
          ))}
        </ul>
      </section>
    </section>
  );
}

function NeedsYouRow({ agentConnected, item }: { agentConnected: boolean; item: TodayGlanceItem }) {
  const completable =
    item.action === "complete" && (item.kind === "task" || item.kind === "reminder");
  const decision =
    agentConnected &&
    item.action === "yes_no" &&
    (item.workspace === "tasks" || item.workspace === "calendar");
  return (
    <Item
      data-urgency={item.urgency}
      data-workspace={item.workspace}
      role="listitem"
      size="sm"
      variant="outline"
    >
      <ItemMedia>
        <WorkspaceIcon size="sm" workspace={item.workspace} />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>
          <Link className="today-briefing__record" to={item.path}>
            {item.title}
          </Link>
        </ItemTitle>
        {item.context ? <ItemDescription>{item.context}</ItemDescription> : null}
        {agentConnected && item.reason ? (
          <p className="today-briefing__reason">{item.reason}</p>
        ) : null}
      </ItemContent>
      {completable ? (
        <ItemActions>
          <CompleteControl
            kind={item.kind as "task" | "reminder"}
            recordId={item.recordId}
            title={item.title}
          />
        </ItemActions>
      ) : decision ? (
        <ItemActions>
          <DecisionControls item={item as TodayGlanceItem & { workspace: "tasks" | "calendar" }} />
        </ItemActions>
      ) : null}
    </Item>
  );
}

function CompleteControl({
  kind,
  recordId,
  title,
}: {
  kind: "task" | "reminder";
  recordId: string;
  title: string;
}) {
  const record = useTodayRecordToggle();
  return (
    <Checkbox
      aria-label={`Complete ${title}`}
      checked={false}
      disabled={record.pending}
      onCheckedChange={() => void record.toggle({ kind, recordId, done: true })}
    />
  );
}

function ChecklistRow({ item }: { item: TodayGlanceChecklistItem }) {
  const record = useTodayRecordToggle();
  return (
    <Item data-done={item.done} role="listitem" size="sm" variant="outline">
      <ItemMedia>
        <Checkbox
          aria-label={item.done ? `Mark ${item.title} not done` : `Complete ${item.title}`}
          checked={item.done}
          disabled={record.pending}
          onCheckedChange={(checked) =>
            void record.toggle({ kind: item.kind, recordId: item.recordId, done: checked === true })
          }
        />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>
          <Link className="today-briefing__record" to={item.path}>
            {item.title}
          </Link>
        </ItemTitle>
      </ItemContent>
    </Item>
  );
}

function NextEventRow({ event, timeZone }: { event: TodayGlanceNextEvent; timeZone: string }) {
  const when = event.leaveBy
    ? `Leave by ${clock(event.leaveBy, timeZone, true)}`
    : `Starts ${clock(event.startsAt, timeZone, true)}`;
  return (
    <Item asChild size="sm" variant="outline">
      <Link to={event.path}>
        <ItemMedia variant="icon">
          <CalendarIcon aria-hidden="true" />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{event.title}</ItemTitle>
          <ItemDescription>{event.location ? `${when} · ${event.location}` : when}</ItemDescription>
        </ItemContent>
      </Link>
    </Item>
  );
}

function DecisionControls({
  item,
}: {
  item: TodayGlanceItem & { workspace: "tasks" | "calendar" };
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  // A schedule answer has no faithful inverse, so its result offers no Undo.
  async function answer(choice: "accept" | "decline") {
    if (busy) return;
    setBusy(true);
    const id = toast.loading("Saving your answer…");
    try {
      await api.answerScheduleProposal(item.workspace, item.recordId, choice);
    } catch (error) {
      toast.error(
        classifyMutationError(error, { action: "answer this decision", safeToRetry: false })
          .message,
        { id },
      );
      setBusy(false);
      return;
    }
    await invalidateMaterial(queryClient);
    toast.success(choice === "accept" ? "Schedule updated." : "Proposal declined.", { id });
    setBusy(false);
  }
  return (
    <div className="today-briefing__decision">
      <Button
        aria-label={`Yes, ${item.title}`}
        disabled={busy}
        onClick={() => void answer("accept")}
        size="sm"
      >
        Yes
      </Button>
      <Button
        aria-label={`No, ${item.title}`}
        disabled={busy}
        onClick={() => void answer("decline")}
        size="sm"
        variant="outline"
      >
        No
      </Button>
    </div>
  );
}

const connectionsPath = "/settings?page=connections";

function repairPath(source: TodayGlanceSource): string {
  if (source.workspace === "finances") return "/finances/accounts";
  if (source.workspace === "tasks") return "/tasks";
  return connectionsPath;
}

function setupPath(source: TodayGlanceSource): string {
  return source.workspace === "finances" ? "/finances" : connectionsPath;
}

function CoverageRow({ source, timeZone }: { source: TodayGlanceSource; timeZone: string }) {
  const label = workspaceIdentities[source.workspace].label;
  const checked = source.checkedAt ? clock(source.checkedAt, timeZone) : null;
  const [status, repair] = ((): [string, { label: string; to: string } | null] => {
    switch (source.coverage) {
      case "covered":
        return [checked ? `Checked ${checked}` : "Checked", null];
      case "stale":
        return [checked ? `Last checked ${checked}` : "Not checked yet", null];
      case "failed":
        return ["Couldn’t check", { label: `Reconnect ${label}`, to: repairPath(source) }];
      case "not_connected":
        return ["Not connected", { label: `Add ${label}`, to: setupPath(source) }];
      case "no_access":
        return ["No access", null];
    }
  })();
  return (
    <li data-coverage={source.coverage} data-workspace={source.workspace}>
      <WorkspaceIcon size="sm" workspace={source.workspace} />
      <span className="today-briefing__source">{label}</span>
      <span className="today-briefing__source-status">{status}</span>
      {repair ? (
        <Link className="today-briefing__repair" to={repair.to}>
          {repair.label}
        </Link>
      ) : null}
    </li>
  );
}

/**
 * Checks or unchecks a Task or Reminder in place through its own workspace API, with one Sonner
 * toast from loading to the confirmed result. Task completion runs the shared compare-and-set
 * contract and offers Undo on an acknowledged write; reminders offer Undo after completing.
 */
function useTodayRecordToggle() {
  const queryClient = useQueryClient();
  const completion = useTaskCompletion({ offerUndo: true });
  const [busy, setBusy] = useState(false);

  async function readTask(recordId: string) {
    try {
      return await api.getTask(recordId);
    } catch (error) {
      toast.error(
        classifyMutationError(error, { action: "load this task", safeToRetry: true }).message,
      );
      return null;
    }
  }

  async function reopenTask(recordId: string) {
    const task = await readTask(recordId);
    if (!task) return;
    const id = toast.loading("Reopening task…");
    try {
      await api.reopenTask(task.id, { expectedRevision: task.revision });
    } catch (error) {
      toast.error(
        classifyMutationError(error, { action: "reopen this task", safeToRetry: false }).message,
        { id },
      );
      return;
    }
    await invalidateMaterial(queryClient);
    toast.success("Task reopened.", { id });
  }

  async function setReminder(recordId: string, done: boolean, undo = true) {
    const id = toast.loading(done ? "Completing reminder…" : "Reopening reminder…");
    try {
      await api.completeReminder(recordId, done);
    } catch (error) {
      toast.error(
        classifyMutationError(error, {
          action: done ? "complete this reminder" : "reopen this reminder",
          safeToRetry: false,
        }).message,
        { id },
      );
      return;
    }
    await invalidateMaterial(queryClient);
    toast.success(done ? "Reminder completed." : "Reminder reopened.", {
      id,
      ...(undo
        ? {
            action: {
              label: "Undo",
              onClick: () => void setReminder(recordId, !done, false),
            },
          }
        : {}),
    });
  }

  async function toggle(input: { kind: "task" | "reminder"; recordId: string; done: boolean }) {
    if (busy) return;
    setBusy(true);
    try {
      if (input.kind === "reminder") await setReminder(input.recordId, input.done);
      else if (!input.done) await reopenTask(input.recordId);
      else {
        const task = await readTask(input.recordId);
        if (task) await completion.complete(task);
      }
    } finally {
      setBusy(false);
    }
  }

  return { pending: busy || completion.pending, toggle };
}

/** "6:10", or "6:10 AM" with a meridiem, in the person's planning time zone. */
function clock(iso: string, timeZone: string, meridiem = false): string {
  const time = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(iso));
  return meridiem ? time : time.replace(/\s?[AP]M$/, "");
}
