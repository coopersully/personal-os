import {
  TODAY_GLANCE_NEEDS_YOU_LIMIT,
  type TodayGlance,
  type TodayGlanceChecklistItem,
  type TodayGlanceItem,
  type TodayGlanceMoney,
  type TodayGlanceNextEvent,
  todayGlanceVerdictLine,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type * as React from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
import { WorkspaceIcon } from "@/components/workspace-identity";
import { useTaskOrReminderToggle } from "@/features/tasks/record-toggle";
import { useTaskQueryScope } from "@/features/tasks/task-query";
import { DueRitualCard } from "@/features/tracking/due-ritual-card";
import { classifyMutationError } from "@/lib/feedback";
import { invalidateMaterial } from "@/lib/material-queries";
import { CoverageSection } from "./coverage";
import { useTodayGlanceQuery } from "./glance-query";

/**
 * Today's verdict-first briefing (December 7, 2026 contract). The server's glance is the single
 * source: this renderer never re-derives the verdict, the order or the coverage. Today owns no
 * records; every row links to its workspace record and every in-place write goes through that
 * workspace's own API.
 */
export { useTodayGlanceQuery } from "./glance-query";

function focusTodayContent() {
  const verdict = document.querySelector<HTMLElement>(".today-briefing__verdict");
  if (verdict) return verdict.focus({ preventScroll: true });
  const main = document.getElementById("main-content");
  if (!main) return;
  main.tabIndex = -1;
  main.addEventListener("blur", () => main.removeAttribute("tabindex"), { once: true });
  main.focus({ preventScroll: true });
}

export function TodayPage() {
  const { scope, generation } = useTaskQueryScope();
  const userId = scope?.accountId;
  return (
    <div key={JSON.stringify([scope, generation])} className="today-briefing" data-page="today">
      {userId ? <DueRitualCard key={userId} userId={userId} onSettled={focusTodayContent} /> : null}
      <BriefingContent />
    </div>
  );
}

function BriefingContent() {
  const glance = useQuery(useTodayGlanceQuery());
  // Refresh day words even when polling returns identical data across midnight.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => setNow(new Date());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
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
      <TodayBriefing glance={glance.data} now={now} />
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
  const items = glance.needsYou.slice(0, TODAY_GLANCE_NEEDS_YOU_LIMIT);
  const needsYou = items.filter((item) => item.kind !== "decision");
  const decisions = agentConnected ? items.filter(isDecision) : [];
  const calendar = glance.sources.find((source) => source.workspace === "calendar");
  const verdictRef = useRef<HTMLHeadingElement>(null);
  const needsYouFocus = useRowFocusHandoff(needsYou, verdictRef);
  return (
    <section aria-label="Today briefing" className="today-briefing">
      <h2
        className="today-briefing__verdict"
        data-verdict={glance.verdict.kind}
        ref={verdictRef}
        tabIndex={-1}
      >
        {todayGlanceVerdictLine(glance.verdict, timeZone, now)}
      </h2>

      {agentConnected ? <DecisionStack items={decisions} verdict={verdictRef} /> : null}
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

      <CoverageSection now={now} sources={glance.sources} timeZone={timeZone} />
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

function NeedsYouRow({
  agentConnected,
  item,
  children,
}: {
  agentConnected: boolean;
  item: TodayGlanceItem;
  children?: React.ReactNode;
}) {
  const completable =
    item.action === "complete" && (item.kind === "task" || item.kind === "reminder");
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
      {children ? <ItemActions>{children}</ItemActions> : null}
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

type Decision = TodayGlanceItem & { workspace: "tasks" | "calendar" };

function isDecision(item: TodayGlanceItem): item is Decision {
  return (
    item.kind === "decision" &&
    item.action === "yes_no" &&
    (item.workspace === "tasks" || item.workspace === "calendar")
  );
}

function DecisionStack({
  items,
  verdict,
}: {
  items: Decision[];
  verdict: React.RefObject<HTMLHeadingElement | null>;
}) {
  const queryClient = useQueryClient();
  const { scope, isCurrent } = useTaskQueryScope();
  const [busy, setBusy] = useState(false);
  // An acknowledged answer stays retired even if the next glance fails or is stale.
  const [answered, setAnswered] = useState<string[]>([]);
  const remaining = items.filter((item) => !answered.includes(item.id));
  const top = remaining[0];
  const focus = useRowFocusHandoff(remaining.slice(0, 1), verdict);
  if (!top) return null;

  async function answer(item: Decision, choice: "accept" | "decline") {
    if (busy || !isCurrent()) return;
    setBusy(true);
    const id = toast.loading("Saving your answer…");
    try {
      await api.answerScheduleProposal(item.workspace, item.recordId, choice);
      if (!isCurrent()) return void toast.dismiss(id);
      setAnswered((previous) => [...previous, item.id]);
      await invalidateMaterial(queryClient);
      if (!isCurrent()) return void toast.dismiss(id);
      toast.success(choice === "accept" ? "Schedule updated." : "Proposal declined.", { id });
    } catch (error) {
      if (!isCurrent()) return void toast.dismiss(id);
      toast.error(
        classifyMutationError(error, { action: "answer this decision", safeToRetry: false })
          .message,
        { id },
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="today-decide" className="today-briefing__section">
      <h3 id="today-decide" className="today-briefing__label" ref={focus.heading} tabIndex={-1}>
        {remaining.length > 1 ? `Decide · 1 of ${remaining.length}` : "Decide"}
      </h3>
      <ItemGroup aria-label="Decide" ref={focus.list} onFocus={focus.onFocus}>
        <NeedsYouRow agentConnected item={top} key={top.id}>
          <div className="today-briefing__decision">
            <Button
              aria-label={`Yes, ${top.title}`}
              aria-disabled={busy || !scope}
              onClick={() => void answer(top, "accept")}
              size="sm"
            >
              Yes
            </Button>
            <Button
              aria-label={`No, ${top.title}`}
              aria-disabled={busy || !scope}
              onClick={() => void answer(top, "decline")}
              size="sm"
              variant="outline"
            >
              No
            </Button>
          </div>
        </NeedsYouRow>
      </ItemGroup>
    </section>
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
