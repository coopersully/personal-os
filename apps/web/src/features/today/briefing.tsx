import {
  TODAY_GLANCE_NEEDS_YOU_LIMIT,
  type TodayGlance,
  type TodayGlanceChecklistItem,
  type TodayGlanceItem,
  type TodayGlanceMoney,
  type TodayGlanceNextEvent,
  type TodayGlanceSource,
  todayGlanceVerdictLine,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type * as React from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/api";
import { InlineError, PageLoading, QueryFeedback } from "@/components/async-state";
import { CalendarIcon, CircleCheckIcon, WalletIcon } from "@/components/icons";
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
import { useTaskOrReminderToggle } from "@/features/tasks/record-toggle";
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

export function TodayBriefing({
  glance,
  now = new Date(),
}: {
  glance: TodayGlance;
  /** The moment the verdict is read at; a last check on an earlier day names that day. */
  now?: Date;
}) {
  const { agentConnected, timeZone } = glance;
  // Decision rows and per-row reasons are agent-only; the server sends none without an agent,
  // and the renderer keeps them hidden even if a stale payload carries one.
  const needsYou = (
    agentConnected ? glance.needsYou : glance.needsYou.filter((item) => item.kind !== "decision")
  ).slice(0, TODAY_GLANCE_NEEDS_YOU_LIMIT);
  const calendar = glance.sources.find((source) => source.workspace === "calendar");
  const verdictRef = useRef<HTMLHeadingElement>(null);
  const needsYouFocus = useRowFocusHandoff(needsYou, verdictRef);
  return (
    <section aria-label="Today briefing" className="today-briefing" data-page="today">
      <h2
        className="today-briefing__verdict"
        data-verdict={glance.verdict.kind}
        ref={verdictRef}
        tabIndex={-1}
      >
        {todayGlanceVerdictLine(glance.verdict, timeZone, now)}
      </h2>

      {needsYou.length > 0 ? (
        <NeedsYouSection agentConnected={agentConnected} focus={needsYouFocus} items={needsYou} />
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

      {glance.nextEvent || glance.money || calendar?.coverage === "covered" ? (
        <section aria-labelledby="today-coming-up" className="today-briefing__section">
          <h3 id="today-coming-up" className="today-briefing__label">
            Coming up
          </h3>
          {glance.nextEvent ? (
            <NextEventRow event={glance.nextEvent} timeZone={timeZone} />
          ) : calendar?.coverage === "covered" ? (
            <p className="today-briefing__quiet">Nothing else on your calendar today.</p>
          ) : null}
          {glance.money ? <MoneyRow money={glance.money} /> : null}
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

type RowFocus = ReturnType<typeof useRowFocusHandoff>;

/**
 * Completing a "needs you" row in place removes it once the glance refetches. When the row that
 * held focus leaves, focus moves to the next row's first control, to the section heading when no
 * later row remains, or to the verdict when the section itself is gone, so keyboard and
 * screen-reader users never fall back to the document body.
 */
function useRowFocusHandoff(
  items: TodayGlanceItem[],
  verdict: React.RefObject<HTMLHeadingElement | null>,
) {
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const focusedRow = useRef<string | null>(null);
  const ids = items.map((item) => item.id);
  const previousIds = useRef(ids);
  const idsKey = ids.join("\n");

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the row set changes.
  useLayoutEffect(() => {
    const before = previousIds.current;
    previousIds.current = ids;
    const left = focusedRow.current;
    if (!left || ids.includes(left)) return;
    focusedRow.current = null;
    // Focus that already moved elsewhere (a toast's Undo, another control) stays where it is.
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const next = before.slice(before.indexOf(left) + 1).find((id) => ids.includes(id));
    const row = next
      ? list.current?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(next)}"]`)
      : null;
    const control = row?.querySelector<HTMLElement>("button, a[href]");
    (control ?? heading.current ?? verdict.current)?.focus();
  }, [idsKey]);

  return {
    heading,
    list,
    onFocus: (event: React.FocusEvent) => {
      const row = (event.target as HTMLElement).closest<HTMLElement>("[data-row-id]");
      focusedRow.current = row?.dataset.rowId ?? null;
    },
  };
}

function NeedsYouSection({
  agentConnected,
  focus,
  items,
}: {
  agentConnected: boolean;
  focus: RowFocus;
  items: TodayGlanceItem[];
}) {
  return (
    <section aria-labelledby="today-needs-you" className="today-briefing__section">
      <h3 id="today-needs-you" className="today-briefing__label" ref={focus.heading} tabIndex={-1}>
        Needs you
      </h3>
      <ItemGroup
        aria-label="Needs you"
        className="today-briefing__list"
        onFocus={focus.onFocus}
        ref={focus.list}
      >
        {items.map((item) => (
          <NeedsYouRow agentConnected={agentConnected} item={item} key={item.id} />
        ))}
      </ItemGroup>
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
      data-row-id={item.id}
      data-urgency={item.urgency}
      data-workspace={item.workspace}
      role="listitem"
      size="sm"
      variant="outline"
    >
      {completable ? (
        <ItemMedia>
          <CompleteControl
            kind={item.kind as "task" | "reminder"}
            recordId={item.recordId}
            title={item.title}
          />
        </ItemMedia>
      ) : null}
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
      {decision ? (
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
  const record = useTaskOrReminderToggle();
  return (
    <RecordCheckbox
      checked={false}
      label={`Complete ${title}`}
      onToggle={() => record.toggle({ kind, recordId, done: true })}
      pending={record.pending}
    />
  );
}

/**
 * A completion checkbox that stays focusable while its write is pending: it is marked
 * aria-disabled and ignores further toggles instead of becoming disabled, which would drop focus.
 */
function RecordCheckbox({
  checked,
  label,
  onToggle,
  pending,
}: {
  checked: boolean;
  label: string;
  onToggle: (checked: boolean) => void;
  pending: boolean;
}) {
  return (
    <Checkbox
      aria-disabled={pending || undefined}
      aria-label={label}
      checked={checked}
      className="aria-disabled:cursor-progress aria-disabled:opacity-50"
      onCheckedChange={(next) => {
        if (pending) return;
        onToggle(next === true);
      }}
    />
  );
}

function ChecklistRow({ item }: { item: TodayGlanceChecklistItem }) {
  const record = useTaskOrReminderToggle();
  return (
    <Item data-done={item.done} role="listitem" size="sm" variant="outline">
      <ItemMedia>
        <RecordCheckbox
          checked={item.done}
          label={item.done ? `Mark ${item.title} not done` : `Complete ${item.title}`}
          onToggle={(done) => record.toggle({ kind: item.kind, recordId: item.recordId, done })}
          pending={record.pending}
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

function MoneyRow({ money }: { money: TodayGlanceMoney }) {
  return (
    <Item asChild size="sm" variant="outline">
      <Link to={money.path}>
        <ItemMedia variant="icon">
          <WalletIcon aria-hidden="true" />
        </ItemMedia>
        <ItemContent>
          <ItemTitle>{money.text}</ItemTitle>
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
        // First-party Tasks has no connection to repair; its page is where the person recovers.
        return [
          "Couldn’t check",
          {
            label: source.workspace === "tasks" ? `Open ${label}` : `Reconnect ${label}`,
            to: repairPath(source),
          },
        ];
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
        <Button asChild className="today-briefing__repair" size="sm" variant="ghost">
          <Link to={repair.to}>{repair.label}</Link>
        </Button>
      ) : null}
    </li>
  );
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
