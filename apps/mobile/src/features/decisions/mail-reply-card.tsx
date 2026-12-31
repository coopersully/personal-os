import type {
  MailThreadSummary,
  ManagedMailCandidate,
  ManagedMailDecision,
} from "@personal-os/domain";
import { isPreparedManagedReply, managedReplyText } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import type { RowAction } from "../../components/row-action-button";
import { inOwnApp } from "../../navigation/app-words";
import { useAuth } from "../auth/context";
import { useMail, useMailThreadRead } from "../mail/data";
import { sendingTo } from "../mail/held-send";
import { senderName } from "../mail/logic";
import { MailReader } from "../mail/reader";
import { SenderAvatar } from "../mail/sender-avatar";
import { mailChatDraft } from "../manager/conversation-draft";
import type { WaitingCard } from "./decision-card";
import { LetterPicture } from "./decision-pictures";
import {
  type DecisionResult,
  type DecisionSide,
  DecisionStack,
  type StackDecision,
} from "./decision-stack";
import type { FinanceDecisionReply } from "./finance-decisions";
import { matchesManagedReply, replyDelivery } from "./managed-reply-delivery";
import { ReplySheet } from "./reply-sheet";
import {
  deliveryState,
  ownId,
  ownReply,
  publishReply,
  replyTo,
  sendManagedReply,
  syncReplies,
} from "./send-managed-reply";

/** What a reply says so far, with each blank named where it goes. */
export function replyWords(candidate: ManagedMailCandidate) {
  return managedReplyText({
    ...candidate,
    segments: candidate.segments.map((part) =>
      part.value.trim() || part.kind === "text"
        ? part
        : { ...part, kind: "text", value: `[${part.label ?? part.kind}]` },
    ),
  }).trim();
}
export const replyComplete = (candidate: ManagedMailCandidate) =>
  !!managedReplyText(candidate).trim() &&
  candidate.segments.every((part) => part.kind === "text" || part.value.trim().length > 0);

/** The reply a card opens on: what the person wrote, then the agent's first draft. */
export const firstReply = (decision: ManagedMailDecision) =>
  (isPreparedManagedReply(decision) && decision.candidates.find(({ id }) => id === ownId)) ||
  decision.candidates[0] ||
  ownReply();

export function replyDeadline(decision: ManagedMailDecision, timeZone: string) {
  if (!decision.deadlineAt) return null;
  return `Reply by ${new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(decision.deadlineAt))}.`;
}

/** One reply as a card asks about it: the letter, who gets it and why now. */
export function replyFace(
  decision: ManagedMailDecision,
  reply: ManagedMailCandidate,
  zone: string,
) {
  const to = replyTo(decision);
  // Everyone who gets it is named before it can be sent.
  const who = sendingTo({ to });
  const all = to.map(senderName).join(", ");
  const complete = replyComplete(reply);
  const words = replyWords(reply);
  return {
    workspace: "mail" as const,
    helper: decision.title,
    picture: (
      <LetterPicture
        leading={<SenderAvatar from={to[0] ?? { address: "", name: null }} size={24} />}
        to={all || "No recipient"}
        words={words || "Nothing written yet."}
      />
    ),
    detail: `To ${all || "no one yet"}. ${words}`,
    question: complete ? `Send this reply to ${who}?` : `Finish this reply to ${who}?`,
    reason: [decision.summary, replyDeadline(decision, zone)].filter(Boolean).join(" "),
    yesLabel: complete ? "Send" : "Finish",
    noLabel: "Not now",
  };
}

export type ReplyConfiguration = {
  candidates: ManagedMailCandidate[];
  selected: string;
  dirty: boolean;
  revision: number;
};

type Answer = "save" | "snooze" | "dismiss" | "resolve" | "not_this_kind";

/**
 * A reply that waits for the person, on the shared card. The card shows the letter; tapping it opens
 * all of it, ready to edit. Send holds the exact words for ten seconds with Undo.
 */
export function MailReplyCard({
  decision,
  configurations,
  onEdited,
  onAnswered,
  onPending,
  replyRef,
  refresh,
  place,
  behind,
  enters,
  actions = [],
}: {
  decision: ManagedMailDecision;
  configurations: Map<string, ReplyConfiguration>;
  onEdited: (updated: ManagedMailDecision) => void;
  onAnswered?: (() => void) | undefined;
  onPending: (pending: boolean) => void;
  replyRef?: Ref<FinanceDecisionReply> | undefined;
  refresh: () => Promise<void>;
  place?: string | null | undefined;
  behind?: readonly WaitingCard[] | undefined;
  enters?: boolean | undefined;
  /** What the queue offers for every card, such as showing the next one. */
  actions?: readonly RowAction[] | undefined;
}) {
  const { api, timeZone, owner } = useMail();
  const { session } = useAuth();
  const epoch = session.epoch();
  const current = () => !!owner && session.epoch() === epoch;
  const client = useQueryClient();
  const access = { api, owner, client, current, refresh };
  const sync = () => syncReplies(access);
  function publishEdit(next: ManagedMailDecision) {
    if (next.threadId === decision.threadId && next.state === "open" && publishReply(access, next))
      onEdited(next);
  }
  const saved = configurations.get(decision.threadId);
  const initial = saved?.dirty || saved?.revision === decision.version ? saved : undefined;
  const [candidates, setCandidates] = useState(initial?.candidates ?? decision.candidates);
  const [selected, setSelected] = useState(initial?.selected ?? firstReply(decision).id);
  const [dirty, setDirty] = useState(initial?.dirty ?? false);
  const [revision, setRevision] = useState(initial?.revision ?? decision.version);
  const [pending, setPending] = useState(false);
  const [open, setOpen] = useState(false);
  const [thread, setThread] = useState<MailThreadSummary | null>(null);
  const readThread = useMailThreadRead();
  const busy = useRef(false);
  useEffect(() => {
    configurations.set(decision.threadId, { candidates, selected, dirty, revision });
  }, [configurations, decision.threadId, candidates, selected, dirty, revision]);
  const choices = candidates.some((c) => c.id === ownId) ? candidates : [...candidates, ownReply()];
  const active = choices.find((c) => c.id === selected) ?? choices[0] ?? ownReply();
  const body = managedReplyText(active).trim();
  const complete = replyComplete(active);
  const outdated = revision !== decision.version;
  const [recovery, setRecovery] = useState<{ revision: number; unclaimed: boolean } | null>(null);
  const delivery = replyDelivery(owner ?? "", decision.threadId, revision);

  /** One thing at a time, with every control off until it settles. */
  async function alone<T>(work: () => Promise<T>) {
    if (!current() || busy.current) return undefined;
    busy.current = true;
    setPending(true);
    onPending(true);
    try {
      return await work();
    } finally {
      busy.current = false;
      setPending(false);
      onPending(false);
    }
  }
  async function checkDelivery() {
    const state = await deliveryState(access, decision, body);
    if (!current()) return false;
    setRecovery(state === "ready" ? null : { revision, unclaimed: state === "unclaimed" });
    return state === "ready";
  }
  // A reply handed over earlier and never settled opens on that, not on another chance to send it.
  const marked = useRef(delivery.marked);
  marked.current = delivery.marked;
  const recheck = useRef(checkDelivery);
  recheck.current = checkDelivery;
  // biome-ignore lint/correctness/useExhaustiveDependencies: once for each saved revision.
  useEffect(() => {
    let shown = true;
    void marked
      .current()
      .then((mark) => (mark && shown ? recheck.current() : undefined))
      .catch(() => undefined);
    return () => {
      shown = false;
    };
  }, [decision.threadId, revision]);
  const checkAgain = () =>
    alone(async () => {
      const id = actionToast("Checking delivery…").loading();
      const ready = await checkDelivery();
      sync();
      if (!current()) return void dismissToast(id);
      if (ready) actionToast("Ready to send").success({ id });
      else
        actionToast("Check Mail").info({
          id,
          description: "Check Sent Mail and open Drafts to review delivery.",
        });
    });
  const cancelSend = () =>
    alone(async () => {
      const id = actionToast("Cancelling send…").loading();
      try {
        // A send may have acquired the claim since the last read. Mail's versioned
        // edit serializes with that claim and refuses a sending, uncertain or sent draft.
        const state = await delivery.check(await api.listMailDrafts(), body, decision.recipients);
        if (!current()) return void dismissToast(id);
        if (state !== "unclaimed") throw new Error("Mail changed");
        const next = await api.updateManagedMailDecision(decision.threadId, {
          action: "edit",
          expectedVersion: revision,
          candidates: decision.candidates,
        });
        if (!matchesManagedReply(decision, next, body, revision + 1, "open"))
          throw new Error("Revision not confirmed");
        await delivery.clear().catch(() => undefined);
        if (!current()) return void dismissToast(id);
        publishEdit(next);
        setRecovery(null);
        setRevision(next.version);
        // Never replace unsaved local fields with the server copy.
        if (!dirty) setCandidates(next.candidates);
        actionToast("Send cancelled").success({
          id,
          description: "Read your reply before sending it again.",
        });
      } catch {
        if (!current()) return void dismissToast(id);
        setRecovery({ revision, unclaimed: false });
        actionToast("Couldn’t confirm cancellation").error({
          id,
          description: "Check Sent Mail and Drafts before trying again.",
        });
      } finally {
        sync();
      }
    });
  useEffect(() => {
    if (dirty || pending || decision.version < revision) return;
    setCandidates(decision.candidates);
    setRevision(decision.version);
    if (decision.version !== revision) setSelected(firstReply(decision).id);
  }, [decision, dirty, pending, revision]);
  useImperativeHandle(replyRef, () => ({
    id: `managed-mail:${owner}:${decision.threadId}:${decision.version}`,
    run: async () => "unconfirmed",
  }));
  function change(index: number, value: string, freeform = false) {
    setDirty(true);
    setCandidates(
      choices.map((c) =>
        c.id === active.id
          ? {
              ...c,
              segments: c.segments.map((s, i) =>
                i === index
                  ? { ...s, value, ...(freeform ? { kind: "freeform" as const } : {}) }
                  : s,
              ),
            }
          : c,
      ),
    );
  }
  const ready =
    complete && decision.recipients.length > 0 && !outdated && decision.state === "open";
  /** Whether the reply is on its way. The card goes with it, and comes back if it can't leave. */
  const send = async () =>
    (await alone(async () => {
      if (!ready) return false;
      const outcome = await sendManagedReply(
        access,
        decision,
        body,
        (next) => {
          // A card that comes back opens on the saved words.
          setCandidates(next.candidates);
          setSelected(ownId);
          setRevision(next.version);
          setDirty(false);
          onEdited(next);
        },
        choices.find((candidate) => candidate.id === ownId),
      );
      if (!current()) return false;
      if (outcome === "failed") {
        if (await delivery.marked().catch(() => false)) await checkDelivery();
        return false;
      }
      setOpen(false);
      onAnswered?.();
      return true;
    })) === true;
  const answer = async (action: Answer, days = 1) =>
    (await alone(async () => {
      const id = actionToast("Saving decision…").loading();
      try {
        let version = revision;
        if (dirty) {
          const edited = await api.updateManagedMailDecision(decision.threadId, {
            action: "edit",
            expectedVersion: version,
            candidates,
          });
          if (!current()) return void dismissToast(id);
          publishEdit(edited);
          version = edited.version;
          setRevision(version);
          setDirty(false);
        }
        if (action !== "save")
          await api.updateManagedMailDecision(decision.threadId, {
            expectedVersion: version,
            action,
            ...(action === "snooze" && days !== 1 ? { days } : {}),
          });
        if (!current()) return void dismissToast(id);
        actionToast(
          {
            save: "Draft saved",
            snooze: days === 1 ? "Hidden until tomorrow" : `Hidden for ${days} days`,
            dismiss: "Decision dismissed",
            resolve: "Marked as handled",
            not_this_kind: "Won’t ask about this kind again",
          }[action],
        ).success(
          action === "not_this_kind"
            ? {
                id,
                description: `Change this under ${inOwnApp("mail", "Settings", "Mail settings")}, Learned preferences.`,
              }
            : { id },
        );
        if (action !== "save") onAnswered?.();
        return true;
      } catch (error) {
        if (!current()) return void dismissToast(id);
        actionToast(
          action === "not_this_kind" && error instanceof Error && error.message
            ? error.message
            : "Couldn’t save this decision. Check for updated mail.",
        ).error({ id });
        return false;
      } finally {
        sync();
      }
    })) === true;
  const readConversation = () => void readThread(decision.threadId).then(setThread);
  const openMail = () => router.push("/mail/mailboxes");

  const uncertain = recovery?.revision === decision.version;
  const face = replyFace(decision, active, timeZone);
  const key = `managed:${decision.threadId}:${decision.version}`;
  const card: StackDecision & { decide: (side: DecisionSide) => Promise<boolean> } = uncertain
    ? {
        ...face,
        key: `${key}:check`,
        question: "Did this reply go out?",
        reason: "nohmi lost track of it. Look in Sent and Drafts before sending it again.",
        more: "Open Sent and Drafts",
        onMore: openMail,
        yesLabel: "Check again",
        noLabel: recovery.unclaimed
          ? "Cancel send"
          : inOwnApp("mail", "Open mailboxes", "Open Mail"),
        quiet: true,
        still: true,
        actions,
        decide: async (side) => {
          if (side === "yes") await checkAgain();
          else if (recovery.unclaimed) await cancelSend();
          else openMail();
          return false;
        },
      }
    : {
        ...face,
        key,
        ...(outdated
          ? {
              question: "New mail changed this reply",
              reason: "Read the conversation again before using your words.",
              yesLabel: "Review",
            }
          : {}),
        more: "Read or edit it",
        onMore: () => setOpen(true),
        quiet: true,
        // A reply with blanks opens to be finished; only a finished one can be swiped away.
        still: !ready,
        ...(!replyRef && {
          onAsk: () => {
            mailChatDraft.forOwner(owner).link({
              key: `mail-decision:${decision.threadId}@${decision.version}`,
              id: `managed-mail:${owner}:${decision.threadId}:${decision.version}`,
              label: decision.title,
            });
            router.push("/mail/chat");
          },
        }),
        actions: (
          [
            {
              id: "source",
              label: "Conversation",
              icon: "mail",
              onPress: readConversation,
            },
            ...actions,
            { id: "week", label: "In a week", icon: "clock", onPress: () => answer("snooze", 7) },
            {
              id: "resolve",
              label: "Already handled",
              icon: "check",
              onPress: () => answer("resolve"),
            },
            {
              id: "dismiss",
              label: "Dismiss",
              icon: "trash",
              destructive: true,
              onPress: () => answer("dismiss"),
            },
            // Important decisions keep asking, so muting their kind is never offered.
            ...(decision.consequential || decision.urgency === "urgent"
              ? []
              : [
                  {
                    // Dismisses this card and remembers the kind and sender.
                    id: "not_this_kind",
                    label: "Not this kind",
                    icon: "cancel" as const,
                    destructive: true,
                    onPress: () => answer("not_this_kind"),
                  },
                ]),
          ] satisfies RowAction[]
        ).map((action) => ({ ...action, disabled: pending })),
        decide: async (side) => {
          if (side === "no") return answer("snooze");
          if (ready) return send();
          setOpen(true);
          return false;
        },
      };
  const reader = thread && (
    <MailReader
      thread={thread}
      sourceMessageId={decision.sourceMessageId}
      close={() => setThread(null)}
    />
  );
  return (
    <>
      <DecisionStack
        decisions={[card]}
        current={current}
        count={place ?? null}
        {...(behind ? { behind } : {})}
        {...(enters ? { enters } : {})}
        decide={async (asked, side): Promise<DecisionResult> =>
          // Every result was said above; an answer that didn't land brings the card back.
          (await asked.decide(side)) ? { outcome: "applied", title: "" } : { outcome: "abandoned" }
        }
      />
      {open && (
        <ReplySheet
          decision={decision}
          deadline={replyDeadline(decision, timeZone)}
          timeZone={timeZone}
          choices={choices}
          active={active}
          pending={pending}
          ready={ready && !uncertain}
          dirty={dirty}
          outdated={dirty && outdated}
          choose={setSelected}
          change={change}
          adopt={() => {
            const mine = { ...active, id: ownId, label: "Write my own" };
            setCandidates([...decision.candidates.filter((c) => c.id !== ownId), mine]);
            setSelected(ownId);
            setRevision(decision.version);
          }}
          readConversation={readConversation}
          save={() => void answer("save")}
          send={() => void send()}
          close={() => setOpen(false)}
        >
          {reader}
        </ReplySheet>
      )}
      {!open && reader}
    </>
  );
}
