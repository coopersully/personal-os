import { ApiClientError } from "@personal-os/api-client";
import {
  applyFinanceDecision,
  applyMailDecision,
  applyScheduleDecision,
  composeWorkspaceDecisions,
  type FinanceDecisionReply,
  readFinanceDecisions,
  type WorkspaceDecision,
} from "@personal-os/api-client/decisions";
import {
  isPreparedManagedReply,
  type MailRule,
  type ManagedMailDecision,
  type WorkspaceDecisionRef,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Text } from "react-native";
import {
  actionToast,
  confirmWithUndo,
  dismissToast,
  type UndoOutcome,
} from "../../components/action-toast";
import { isReadFailureOwned } from "../../components/read-feedback-scope";
import type { RowAction } from "../../components/row-action-button";
import { dayAndTimeInSentence } from "../../components/when";
import { useShown, useShownInterval } from "../../navigation/shown";
import { workspaceApp } from "../../navigation/workspace-app";
import { useTheme, workspaceColor } from "../../theme";
import { categoryLabel } from "../finances/category-presentation";
import { useFinance } from "../finances/data";
import { ReadState } from "../finances/ui";
import { managedMailKey, useMail } from "../mail/data";
import { useHeldSends } from "../mail/held-send";
import { MailLoading } from "../mail/loading";
import type { DecisionFace, WaitingCard } from "./decision-card";
import { DecisionsDone, useFinish } from "./decision-finish";
import { FilingPicture } from "./decision-pictures";
import { DecisionStack } from "./decision-stack";
import { AllDecided } from "./decisions-page";
import { useFinanceCards } from "./finance-cards";
import { InboxReview } from "./inbox-review";
import { askFace, asksForReply, MailAskCard } from "./mail-ask-card";
import { heldReply } from "./mail-asking";
import { refId, useMailQueue } from "./mail-queue";
import { firstReply, MailReplyCard, type ReplyConfiguration, replyFace } from "./mail-reply-card";
import { RuleEvidence, ruleWords } from "./mail-rule";
import { scheduleFace } from "./schedule-card";
import { decisionSourceFailure, sourceSettled } from "./source-feedback";
import { undoOutcome } from "./undo-outcome";

export {
  answerFinanceDecisionReply,
  type FinanceDecisionReply,
} from "@personal-os/api-client/decisions";

type Decision = WorkspaceDecision;
export type DecisionContext = { key: string; label: string; color: string; count: number };
/** `failed` is never an all-clear: what couldn’t be read may still be asking. */
export type QueueState = "loading" | "empty" | "asking" | "failed";
type ReplyTarget = { thread: string; revision?: string | undefined };
type Props = {
  /** Whether anything waits here, once that is known. */
  onState?: (state: QueueState) => void;
  onDecision?: (value: DecisionContext | null) => void;
  /** Reads and reports as always, while another owner's question is the one in front. */
  hidden?: boolean;
  /** The page says that nothing waits. */
  quietEmpty?: boolean;
  /** False when the page says itself that the last question is answered. */
  finishes?: boolean;
  /** Questions this queue doesn't draw, which come after its own. */
  behind?: readonly WaitingCard[];
  replyRef?: Ref<FinanceDecisionReply>;
  preferredMailThread?: string | undefined;
  requestedMailReply?: ReplyTarget;
  /** A Mail rule a review link named: shown and focused even when deferred until tomorrow. */
  requestedMailRule?: string | undefined;
  workspace?: WorkspaceDecisionRef["workspace"] | undefined;
};
/** One card through all its versions, so an edit never makes it another card. */
const cardKey = (row: Decision) => ("managed" in row ? `managed:${row.id}` : refId(row));
/** What the queue tells every card it draws. */
export type QueuedCard = {
  /** It was answered and is out of sight. */
  away?: boolean | undefined;
  onLeave?: (() => void) | undefined;
  /** It is asked again. Says whether another question stays in front of it. */
  onReturn?: ((undone?: boolean) => boolean) | undefined;
  behind?: readonly WaitingCard[] | undefined;
  enters?: boolean | undefined;
};
/** The same for the stack of one that draws it. The queue says when the last one is answered. */
export const queueProps = ({ away, behind, enters, onLeave, onReturn }: QueuedCard) => ({
  finishes: false,
  onLeave,
  onReturn: (_: string, undone: boolean) => onReturn?.(undone),
  ...(behind ? { behind } : {}),
  ...(enters ? { enters } : {}),
  ...(away ? { frame: nothing } : {}),
});
/** A card that is away draws nothing, and its sheets and its save go on. */
export const nothing = () => null;
const timeLabel = (value: string, zone: string) => dayAndTimeInSentence(value, Date.now(), zone);
function title(card: Decision) {
  if ("managed" in card) return card.managed.title;
  if ("schedule" in card)
    return `${card.workspace === "calendar" ? "Move to" : "Schedule for"} ${timeLabel(card.schedule.scheduledAt, card.schedule.timezone)}?`;
  return card.workspace === "mail"
    ? `Turn on ${card.rule.name}?`
    : `File this under ${categoryLabel(card.review.category)}?`;
}
export function FinanceDecisions(props: Props) {
  return <WorkspaceDecisions {...props} />;
}

export function WorkspaceDecisions(props: Props) {
  const { owner } = useFinance();
  return <DecisionQueue key={owner} {...props} />;
}
function DecisionQueue({
  replyRef,
  preferredMailThread,
  requestedMailReply,
  requestedMailRule,
  quietEmpty = false,
  finishes = !requestedMailReply,
  hidden = false,
  behind = [],
  workspace,
  onState,
  onDecision,
}: Props) {
  const { api, owner } = useFinance();
  const { timeZone: zone } = useMail();
  const client = useQueryClient(),
    t = useTheme();
  const show = (w: WorkspaceDecisionRef["workspace"]) => !workspace || workspace === w;
  const settings = {
    enabled: Boolean(owner),
    refetchInterval: useShownInterval(15_000),
    meta: { scopedReadFeedback: true },
  };
  const finance = useQuery({
    ...settings,
    enabled: !!owner && show("finances"),
    queryKey: ["decisions", owner, "finances"],
    queryFn: () => readFinanceDecisions(api),
  });
  const { mail, managed, deferrals } = useMailQueue(
    { api, owner },
    show("mail"),
    !!requestedMailReply,
  );
  const [legacyHost, setLegacyHost] = useState(false);
  const missingRoute =
    managed.error instanceof ApiClientError &&
    managed.error.status === 404 &&
    managed.error.code === "not_found" &&
    managed.error.message === "The requested endpoint does not exist.";
  useEffect(() => {
    if (managed.isSuccess || managed.isError) setLegacyHost(missingRoute);
  }, [managed.isSuccess, managed.isError, missingRoute]);
  const unavailable = missingRoute || (managed.isPending && legacyHost);
  // Only the page on screen says what failed. Opened again, it says so then.
  const shown = useShown();
  useEffect(() => {
    if (shown && managed.isError && !unavailable && !isReadFailureOwned(managed.error))
      actionToast("Couldn’t load Mail decisions.").problem({
        id: `managed-mail-load-${owner}`,
        action: { label: "Retry", onClick: () => void managed.refetch() },
      });
  }, [managed.isError, managed.error, managed.refetch, owner, unavailable, shown]);
  const calendar = useQuery({
    ...settings,
    enabled: !!owner && show("calendar"),
    queryKey: ["decisions", owner, "calendar"],
    queryFn: () => api.listScheduleProposals("calendar"),
  });
  const tasks = useQuery({
    ...settings,
    enabled: !!owner && show("tasks"),
    queryKey: ["decisions", owner, "tasks"],
    queryFn: () => api.listScheduleProposals("tasks"),
  });
  const sources = [
    ...(show("calendar") ? [{ workspace: "calendar" as const, query: calendar }] : []),
    ...(show("tasks") ? [{ workspace: "tasks" as const, query: tasks }] : []),
    ...(show("finances") ? [{ workspace: "finances" as const, query: finance }] : []),
  ];
  const sourceFailure = decisionSourceFailure(
    sources.map(({ workspace, query }) => ({ workspace, ...query })),
  );
  const retrySources = useRef<() => void>(() => {});
  retrySources.current = () => {
    for (const { workspace, query } of sources)
      if (sourceFailure.retryable.includes(workspace)) void query.refetch();
  };
  useEffect(() => {
    if (!shown) return;
    if (!sourceFailure.signature) {
      dismissToast(`decisions-sources-${owner}`);
      return;
    }
    if (sourceFailure.announced) return;
    actionToast(sourceFailure.message).problem({
      id: `decisions-sources-${owner}`,
      ...(sourceFailure.retryable.length
        ? { action: { label: "Retry", onClick: () => retrySources.current() } }
        : {}),
    });
  }, [
    owner,
    sourceFailure.signature,
    sourceFailure.announced,
    sourceFailure.message,
    sourceFailure.retryable.length,
    shown,
  ]);
  const [drafts] = useState(() => new Map<string, ReplyConfiguration>());
  const [replyPending, setReplyPending] = useState(false);
  const mailDeck = workspace === "mail";
  const held = useHeldSends();
  // Answered on a page that shows one reply, which then has nothing left to ask.
  const [answered, setAnswered] = useState(false);
  const [localReply, setLocalReply] = useState<ReplyTarget>();
  const [selected, setSelected] = useState("");
  useEffect(() => {
    const preferred = requestedMailRule ?? preferredMailThread;
    if (preferred) setSelected(preferred);
  }, [requestedMailRule, preferredMailThread]);
  const [deferring, setDeferring] = useState(false);
  useEffect(() => {
    if (!owner || typeof BroadcastChannel !== "function") return;
    const channel = new BroadcastChannel("personal-os.decisions");
    channel.onmessage = ({ data }) => {
      if (data === owner) {
        void client.invalidateQueries({ queryKey: ["decisions", owner] });
        void client.invalidateQueries({ queryKey: managedMailKey(owner) });
      }
    };
    return () => channel.close();
  }, [client, owner]);
  async function refresh() {
    if (typeof BroadcastChannel === "function") {
      const c = new BroadcastChannel("personal-os.decisions");
      c.postMessage(owner);
      c.close();
    }
    await Promise.all([
      client.invalidateQueries({ queryKey: ["decisions", owner] }),
      client.invalidateQueries({ queryKey: ["today", owner] }),
      client.invalidateQueries({ queryKey: ["mail", owner] }),
      client.invalidateQueries({ queryKey: ["finances", owner] }),
      client.invalidateQueries({ queryKey: ["calendar", owner] }),
      client.invalidateQueries({ queryKey: ["tasks"] }),
    ]);
  }
  // A focused link waits for its own authorized read. A cached card must not
  // substitute for a failed read or an absent, closed or superseded target.
  // A refresh that failed on the way keeps the questions already here; one that was refused doesn't.
  const readable =
    managed.isSuccess ||
    (!requestedMailReply &&
      !(managed.error instanceof ApiClientError && managed.error.status < 500));
  const replies =
    show("mail") && managed.data && readable && (!requestedMailReply || managed.isFetchedAfterMount)
      ? managed.data.decisions.filter(
          (row) => row.state === "open" && !held.has(heldReply(row.threadId)),
        )
      : [];
  const prepared = replies.filter(isPreparedManagedReply);
  const queued = composeWorkspaceDecisions({
    managed: replies,
    finance: show("finances") ? finance.data : undefined,
    rules: show("mail") ? mail.data : undefined,
    calendar: show("calendar") ? calendar.data : undefined,
    tasks: show("tasks") ? tasks.data : undefined,
    // A rule the person explicitly asked to review is not hidden by an earlier "tomorrow".
    deferred: deferrals.data?.deferred.filter(
      (ref) => !(requestedMailRule && ref.workspace === "mail" && ref.id === requestedMailRule),
    ),
  });
  const asReply = (managed: ManagedMailDecision): Decision => ({
    workspace: "mail",
    id: managed.threadId,
    revision: String(managed.version),
    managed,
  });
  // A reply the person already wrote only waits to be sent, so it comes first in Mail.
  // Elsewhere only one finished right here stays, so saving its words doesn't take it away.
  const arrived: Decision[] = [
    ...prepared
      .filter((row) => (mailDeck && !replyRef) || row.threadId === localReply?.thread)
      .map(asReply),
    ...queued,
  ];
  // Answered cards leave at once. They stay mounted, out of sight, until a read no longer has
  // them, so one that wasn't saved comes back as it was.
  const [left, setLeft] = useState<ReadonlyMap<string, Decision>>(() => new Map());
  const hasLeft = (row: Decision) => {
    const was = left.get(cardKey(row));
    if (!was) return false;
    // Sending a reply saves its words first, which is one version. Any later one is a new question.
    return !("managed" in row && "managed" in was && row.managed.version > was.managed.version + 1);
  };
  const offered = [...arrived, ...replies.map(asReply)].map(cardKey).join("\n");
  useEffect(() => {
    const live = new Set(offered.split("\n"));
    setLeft((rows) => {
      const kept = [...rows].filter(([key]) => live.has(key));
      return kept.length === rows.size ? rows : new Map(kept);
    });
  }, [offered]);
  const inFront = useRef<string>(undefined);
  const going = (row: Decision) => ({
    onLeave: () => setLeft((rows) => new Map(rows).set(cardKey(row), row)),
    onReturn: (undone = false) => {
      const another = inFront.current !== undefined && inFront.current !== cardKey(row);
      setLeft((rows) => {
        const next = new Map(rows);
        next.delete(cardKey(row));
        return next;
      });
      if (undone || !another) setSelected(row.id);
      return another && !undone;
    },
  });
  const present = arrived.filter((row) => !hasLeft(row));
  // The card that loaded first stays in front of the ones that arrive after it, and counts as first.
  const [front, setFront] = useState<string>();
  const ahead = present.find((row) => row.id === front);
  const rows = ahead ? [ahead, ...present.filter((row) => row !== ahead)] : present;
  // A refresh can rank a new choice first. Keep the card being read until it is answered.
  const reading = useRef<string>(undefined);
  const chosen = rows.findIndex((row) => row.id === selected);
  const index = Math.max(
    0,
    chosen >= 0 ? chosen : rows.findIndex((row) => row.id === reading.current),
  );
  // Only a page or a chat about one reply keeps to it; the stack finds its place by thread.
  const target = requestedMailReply && (localReply ?? requestedMailReply);
  const focused = target
    ? replies.find(
        (row) =>
          row.threadId === target.thread &&
          (!target.revision || String(row.version) === target.revision),
      )
    : undefined;
  const top: Decision | undefined = focused
    ? hasLeft(asReply(focused))
      ? undefined
      : asReply(focused)
    : requestedMailReply
      ? undefined
      : rows[index];
  // Mail's reads show together: the card being read keeps its place, so whichever read finished
  // first would otherwise end up in front.
  const gathering =
    mailDeck &&
    !replyRef &&
    [mail, managed, deferrals].some((q) => q.isPending) &&
    ![mail, managed, deferrals].some((q) => q.isError);
  const topId = focused || gathering ? undefined : top?.id;
  useLayoutEffect(() => {
    reading.current = topId;
    if (topId && !ahead && !selected) setFront(topId);
  }, [topId, ahead, selected]);
  const next =
    !focused && !requestedMailReply && rows.length > 1
      ? rows[(index + 1) % rows.length]
      : undefined;
  const key = top ? refId(top) : undefined;
  const label =
    top &&
    [
      title(top),
      "schedule" in top
        ? top.schedule.title
        : "review" in top
          ? top.review.transaction.merchant
          : "",
    ]
      .filter(Boolean)
      .join(" · ");
  const color = top && workspaceColor(t, top.workspace);
  useLayoutEffect(() => {
    onDecision?.(key && label && color ? { key, label, color, count: rows.length } : null);
    return () => onDecision?.(null);
  }, [onDecision, key, label, color, rows.length]);
  const empty =
    !top &&
    !rows.length &&
    deferrals.isSuccess &&
    (!show("finances") || sourceSettled(finance)) &&
    (!show("tasks") || sourceSettled(tasks)) &&
    (!show("calendar") || sourceSettled(calendar)) &&
    (!show("mail") || (mail.isSuccess && (managed.isSuccess || unavailable)));
  const failed = [
    deferrals,
    ...(show("mail") ? [mail, ...(unavailable ? [] : [managed])] : []),
    ...sources.map(({ query }) => query),
  ].some((query) => query.isError);
  const state: QueueState = top ? "asking" : empty ? "empty" : failed ? "failed" : "loading";
  useEffect(() => {
    onState?.(state);
  }, [onState, state]);
  async function defer(card: Decision) {
    if (deferring || !deferrals.data) return;
    setDeferring(true);
    going(card).onLeave();
    const id = actionToast("Scheduling reminder…").loading();
    try {
      await api.deferWorkspaceDecision({
        workspace: card.workspace,
        id: card.id,
        revision: card.revision,
        date: deferrals.data.date,
      });
      void refresh();
      actionToast("Hidden until tomorrow").success({ id });
    } catch {
      going(card).onReturn();
      actionToast("Couldn’t confirm the reminder. Refresh and try again.").error({ id });
      void refresh();
    } finally {
      setDeferring(false);
    }
  }
  const finish = useFinish(rows.length + behind.length, finishes);
  const seen = useRef<string>(undefined);
  const frontKey = top && !gathering && !hidden ? cardKey(top) : undefined;
  const enters = seen.current !== undefined && seen.current !== frontKey;
  useLayoutEffect(() => {
    if (frontKey) seen.current = frontKey;
    inFront.current = frontKey;
  }, [frontKey]);
  // What the card behind the front one asks, so it is there as soon as that one moves.
  const under = focused ? undefined : rows.find((row) => row !== top);
  const [filing] = useFinanceCards({
    owner,
    reviews: under && "review" in under ? [under.review] : [],
    refresh,
  });
  const underFace =
    under &&
    ("managed" in under
      ? asksForReply(under.managed)
        ? replyFace(under.managed, firstReply(under.managed), zone)
        : askFace(under.managed, zone)
      : "schedule" in under
        ? plannedFace(under)
        : "rule" in under
          ? ruleFace(under.rule)
          : filing);
  if (requestedMailReply && !focused) {
    if (managed.isPending || !managed.isFetchedAfterMount)
      return <MailLoading kind="decision" label="Loading reply" />;
    if (
      answered ||
      left.has(`managed:${requestedMailReply.thread}`) ||
      held.has(heldReply(requestedMailReply.thread))
    )
      return <AllDecided />;
    return <Text style={{ color: t.secondary }}>This reply is no longer available.</Text>;
  }
  if (empty && !hidden && mailDeck && !replyRef && unavailable) return <InboxReview />;
  if (gathering && !hidden) {
    return <MailLoading kind="decision" label="Loading decisions" />;
  }
  // The newest of each card that left, since sending a reply saves its words first.
  const latest = [...arrived, ...replies.map(asReply)];
  const shownRows = [
    ...(top && frontKey ? [top] : []),
    ...[...left].flatMap(([key, row]) =>
      key === frontKey ? [] : [latest.find((other) => cardKey(other) === key) ?? row],
    ),
  ];
  const waiting: WaitingCard[] = [
    ...(focused ? [] : rows.filter((row) => row !== top)).map((row) => ({
      key: refId(row),
      workspace: row.workspace,
      ...(row === under && { face: underFace }),
    })),
    ...(focused ? [] : behind),
  ];
  const skip: RowAction[] = next
    ? [
        {
          id: "next",
          label: "Next one",
          icon: "chevron",
          disabled: replyPending,
          onPress: () => setSelected(next.id),
        },
      ]
    : [];
  return (
    <ReadState query={{ ...deferrals, feedbackKey: `decisions-deferred-${owner}` }}>
      {show("mail") && (
        <ReadState query={{ ...mail, feedbackKey: `decisions-mail-${owner}` }}>{null}</ReadState>
      )}
      {shownRows.map((row) => {
        const key = cardKey(row);
        const away = key !== frontKey;
        // What the queue tells each of its cards. One that left only waits to hear that it was saved.
        const shared = {
          ...going(row),
          away,
          refresh,
          replyRef: away ? undefined : replyRef,
          behind: waiting,
          enters,
        };
        if (!("managed" in row))
          return (
            <QueueCard
              key={key}
              {...shared}
              card={row}
              actions={[
                {
                  id: "tomorrow",
                  label: "Remind me tomorrow",
                  icon: "clock",
                  disabled: deferring,
                  onPress: () => void defer(row),
                },
                ...skip,
              ]}
            />
          );
        return asksForReply(row.managed) ? (
          <MailReplyCard
            key={key}
            {...shared}
            decision={row.managed}
            onEdited={(updated) => {
              setSelected(updated.threadId);
              setLocalReply({ thread: updated.threadId, revision: String(updated.version) });
            }}
            onAnswered={() => setAnswered(true)}
            configurations={drafts}
            onPending={setReplyPending}
            actions={skip}
          />
        ) : (
          <MailAskCard
            key={key}
            {...shared}
            decision={row.managed}
            onAnswered={() => setAnswered(true)}
            actions={skip}
          />
        );
      })}
      {finish.showing && !hidden && <DecisionsDone {...finish} />}
      {requestedMailReply && !top && <AllDecided />}
      {empty && !hidden && !replyRef && !quietEmpty && !finish.showing && (
        <Text style={{ color: t.secondary, padding: 8 }}>No decisions waiting.</Text>
      )}
    </ReadState>
  );
}

/** What a rule would do, in the two or three words a picture has room for. */
const ruleEnds = {
  archive: { where: "Archive", icon: "archive" },
  mark_read: { where: "Read", icon: "check" },
  star: { where: "Starred", icon: "star" },
  trash: { where: "Trash", icon: "trash" },
  add_label: { where: "A label", icon: "views" },
} as const;

/** One question from the queue on the shared card, answered here or by a typed reply in chat. */
/** A rule Mail proposes, before what it would match has been read. */
const ruleFace = (rule: MailRule): DecisionFace => ({
  workspace: "mail",
  question: `Turn on “${rule.name}”?`,
  picture: (
    <FilingPicture
      who={rule.condition.value}
      {...(ruleEnds[rule.actions[0]?.type ?? "archive"] ?? ruleEnds.archive)}
    />
  ),
  yesLabel: "Turn on",
  noLabel: "Leave off",
});
const plannedFace = (card: Extract<Decision, { schedule: unknown }>): DecisionFace => ({
  workspace: card.workspace,
  ...scheduleFace({
    workspace: card.workspace,
    title: card.schedule.title,
    at: card.schedule.scheduledAt,
    endsAt: card.schedule.endsAt,
    from: card.schedule.previousAt,
    timeZone: card.schedule.timezone,
  }),
  reason: card.schedule.reason,
});

function QueueCard({
  card,
  replyRef,
  actions,
  refresh,
  ...queued
}: QueuedCard & {
  card: Exclude<Decision, { managed: ManagedMailDecision }>;
  actions: readonly RowAction[];
  replyRef: Ref<FinanceDecisionReply> | undefined;
  refresh: () => Promise<void>;
}) {
  const { api, owner, currentSession } = useFinance();
  const rule = card.workspace === "mail" ? card.rule : undefined;
  const preview = useQuery({
    queryKey: ["decisions", owner, "preview", card.id, card.revision],
    enabled: !!rule,
    queryFn: () => api.previewSavedMailRule(card.id),
    staleTime: 120_000,
    refetchInterval: 240_000,
  });
  const mailSetup = useQuery({
    queryKey: ["decisions", owner, "mail-setup"],
    enabled: !!rule,
    queryFn: () => api.getMailSetupContext(),
    staleTime: 60_000,
  });
  const profile = useQuery({
    queryKey: ["decisions", owner, "setup"],
    enabled: !!rule,
    queryFn: () => api.getAssistantSetupStatus(),
    staleTime: 60_000,
  });
  const canAccept =
    !rule ||
    !!(
      preview.data &&
      preview.data.ruleVersion === rule.version &&
      !preview.isError &&
      mailSetup.isSuccess &&
      profile.data?.domains.find((d) => d.domain === "mail")?.profileStatus === "active"
    );
  const busy = useRef(false);
  const scope = useRef(owner);
  useEffect(() => {
    scope.current = owner;
    return () => {
      scope.current = undefined;
    };
  }, [owner]);
  /** Turns the rule off again, as Settings does. That makes it a proposal, so its card comes back. */
  async function turnOff({ id, version }: MailRule): Promise<UndoOutcome> {
    try {
      // Turning it on advanced the version once.
      await api.updateMailRule(id, { enabled: false, expectedVersion: version + 1 });
      return "undone";
    } catch (error) {
      return undoOutcome(error);
    } finally {
      if (currentSession()) await refresh();
    }
  }
  async function run(side: "accept" | "decline") {
    if (
      !owner ||
      scope.current !== owner ||
      !currentSession() ||
      busy.current ||
      (side === "accept" && !canAccept)
    )
      return "unconfirmed" as const;
    busy.current = true;
    const id = actionToast("Saving decision…").loading();
    try {
      const outcome =
        card.workspace === "finances"
          ? await applyFinanceDecision(api, card.review, side)
          : card.workspace === "mail"
            ? await applyMailDecision(api, card.rule, preview.data, side)
            : await applyScheduleDecision(api, card, side);
      // The card or its page can be gone by now. The person who answered still hears what happened.
      if (!currentSession()) {
        dismissToast(id);
        return "unconfirmed" as const;
      }
      if (outcome === "applied" && rule && side === "accept")
        confirmWithUndo(
          "Rule turned on",
          { id },
          {
            current: currentSession,
            revert: () => turnOff(rule),
          },
        );
      else if (outcome === "applied")
        actionToast(
          side === "decline"
            ? rule
              ? "Rule left off"
              : "Left as it was"
            : "schedule" in card
              ? `${card.workspace === "calendar" ? "Moved to" : "Scheduled for"} ${timeLabel(card.schedule.scheduledAt, card.schedule.timezone)}`
              : "review" in card
                ? `Filed under ${categoryLabel(card.review.category)}`
                : "Saved",
        ).success({ id });
      else if (outcome === "denied")
        actionToast("Decision access required").error({
          id,
          description: workspaceApp
            ? "Check your signed-in account and its permissions."
            : "Check your signed-in account and workspace permissions.",
        });
      else if (outcome === "stale")
        actionToast("The decision changed. Check the latest proposal.").info({ id });
      else actionToast("Couldn’t confirm this decision. You can retry.").error({ id });
      if (outcome === "applied") {
        void refresh();
        return outcome;
      }
      // The card comes back as it stands now.
      await refresh();
      if (!currentSession()) {
        dismissToast(id);
        return "unconfirmed" as const;
      }
      return outcome;
    } finally {
      busy.current = false;
    }
  }
  // A reviewed candidate's evidence is part of a typed answer's target. Refreshing an
  // unchanged preview only renews its signed timestamp and does not invalidate a draft.
  useImperativeHandle(replyRef, () => ({
    id: JSON.stringify([
      owner,
      refId(card),
      "review" in card ? card.review.transaction.revision : null,
      preview.data?.candidates,
    ]),
    ...("schedule" in card
      ? { verb: card.workspace === "calendar" ? ("move" as const) : ("schedule" as const) }
      : {}),
    run,
  }));
  const [finance] = useFinanceCards({
    owner,
    reviews: "review" in card ? [card.review] : [],
    refresh,
  });
  const checked = profile.isSuccess && preview.isSuccess && mailSetup.isSuccess;
  const face: DecisionFace | undefined =
    "schedule" in card
      ? plannedFace(card)
      : rule
        ? {
            ...ruleFace(rule),
            detail: ruleWords(rule, mailSetup.data),
            reason:
              checked && !canAccept
                ? "Check the Mail profile and rule preview before enabling."
                : preview.data
                  ? `${preview.data.matchedCount} of ${preview.data.scannedCount} recent conversations match.`
                  : null,
            more: "See the rule",
            body: (
              <>
                <RuleEvidence rule={rule} preview={preview.data} setup={mailSetup.data} />
                <ReadState query={preview}>{null}</ReadState>
                <ReadState query={mailSetup}>{null}</ReadState>
                <ReadState query={profile}>{null}</ReadState>
              </>
            ),
          }
        : finance;
  if (!face) return null;
  return (
    <DecisionStack
      decisions={[{ ...face, key: refId(card), canYes: canAccept, actions, quiet: true }]}
      current={() => scope.current === owner}
      {...queueProps(queued)}
      decide={async (_, side) =>
        // `run` says what happened; an answer that didn't land brings the card back.
        (await run(side === "yes" ? "accept" : "decline")) === "applied"
          ? { outcome: "applied", title: "" }
          : { outcome: "abandoned" }
      }
    />
  );
}
