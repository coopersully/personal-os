import { ApiClientError } from "@personal-os/api-client";
import {
  type MailThreadSummary,
  type ManagedMailDecision,
  mailAskWords,
  managedMailAsk,
  standingMailOffer,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { type Ref, useImperativeHandle, useState } from "react";
import { Modal } from "react-native";
import { actionToast, confirmWithUndo } from "../../components/action-toast";
import type { RowAction } from "../../components/row-action-button";
import { useAuth } from "../auth/context";
import type { FoundEvent } from "../calendar/event-draft";
import { FoundEventSheet } from "../calendar/event-editor";
import { useMail, useMailThreadRead } from "../mail/data";
import { senderName } from "../mail/logic";
import { MailReader } from "../mail/reader";
import { SenderAvatar } from "../mail/sender-avatar";
import { mailChatDraft } from "../manager/conversation-draft";
import type { DecisionFace } from "./decision-card";
import { ThingPicture, WhenPicture } from "./decision-pictures";
import {
  type DecisionResult,
  type DecisionSide,
  DecisionStack,
  type StackDecision,
} from "./decision-stack";
import { type FinanceDecisionReply, type QueuedCard, queueProps } from "./finance-decisions";
import { replyTo, syncReplies } from "./send-managed-reply";
import { undoOutcome } from "./undo-outcome";

const standing = (decision: ManagedMailDecision) => standingMailOffer(decision, new Date());
/** Whether a decision is about words to send. Everything else asks what would finish it. */
export const asksForReply = (decision: ManagedMailDecision) => managedMailAsk(decision) === "reply";

/** A decision with nothing to write: a reminder, a task or an event to say yes to, or a thing to do. */
export function askFace(decision: ManagedMailDecision, zone: string): DecisionFace {
  const offer = standing(decision);
  const words = mailAskWords(decision, new Date(), zone);
  const { detail } = words;
  const base = { workspace: "mail" as const, reason: decision.summary, ...words };
  if (offer?.kind === "reminder")
    return {
      ...base,
      picture: <WhenPicture at={offer.at} timeZone={zone} workspace="tasks" title={offer.title} />,
      yesLabel: "Set reminder",
      noLabel: "No reminder",
    };
  if (offer?.kind === "task")
    return {
      ...base,
      picture: <ThingPicture icon="check" workspace="tasks" title={offer.title} sub={detail} />,
      yesLabel: "Add task",
      noLabel: "Don’t add",
    };
  if (offer?.kind === "event") {
    const { title, startsAt, endsAt, allDay } = offer.event;
    return {
      ...base,
      picture: allDay ? (
        <ThingPicture icon="calendar" workspace="calendar" title={title} sub={detail} />
      ) : (
        <WhenPicture
          at={startsAt}
          endsAt={endsAt}
          timeZone={zone}
          workspace="calendar"
          title={title}
        />
      ),
      yesLabel: "Add event",
      noLabel: "Don’t add",
    };
  }
  const [from] = replyTo({ ...decision, recipients: [decision.sourceSender] });
  const name = from ? senderName(from) : "";
  return {
    ...base,
    detail: `From ${name}. ${detail}`,
    picture: (
      <ThingPicture
        leading={<SenderAvatar from={from ?? { address: "", name: null }} size={42} />}
        title={name}
        sub={detail}
      />
    ),
    yesLabel: "Mark done",
    noLabel: "Hide until tomorrow",
  };
}

type Answer = "accept" | "resolve" | "dismiss" | "snooze" | "not_this_kind";

/** One Mail decision that needs no reply, on the shared card. */
export function MailAskCard({
  decision,
  onAnswered,
  replyRef,
  refresh,
  actions = [],
  ...queued
}: QueuedCard & {
  decision: ManagedMailDecision;
  onAnswered?: (() => void) | undefined;
  replyRef?: Ref<FinanceDecisionReply> | undefined;
  refresh: () => Promise<void>;
  /** What the queue offers for every card, such as showing the next one. */
  actions?: readonly RowAction[] | undefined;
}) {
  const { api, timeZone, owner } = useMail();
  const { session } = useAuth();
  const epoch = session.epoch();
  const current = () => !!owner && session.epoch() === epoch;
  const client = useQueryClient();
  const sync = () => syncReplies({ api, owner, client, current, refresh });
  const [thread, setThread] = useState<MailThreadSummary | null>(null);
  const readThread = useMailThreadRead();
  // The event being checked stays as it was opened, even if the decision changes under the sheet.
  const [adding, setAdding] = useState<FoundEvent | null>(null);
  const id = `managed-mail:${owner}:${decision.threadId}:${decision.version}`;
  useImperativeHandle(replyRef, () => ({ id, run: async () => "unconfirmed" }));

  async function answer(action: Answer, title: string, days?: number): Promise<DecisionResult> {
    const { threadId, version: expectedVersion } = decision;
    let settled: ManagedMailDecision;
    try {
      settled = await api.updateManagedMailDecision(
        threadId,
        action === "snooze"
          ? { action, expectedVersion, ...(days ? { days } : {}) }
          : { action, expectedVersion },
      );
    } catch (error) {
      if (!current()) return { outcome: "abandoned" };
      sync();
      if (!(error instanceof ApiClientError)) return { outcome: "unconfirmed" };
      if (error.status === 409) return { outcome: "stale" };
      if (error.status === 403) return { outcome: "denied" };
      return error.status === 400
        ? { outcome: "refused", title: error.message }
        : { outcome: "unconfirmed" };
    }
    if (!current()) return { outcome: "abandoned" };
    sync();
    onAnswered?.();
    // A wait for someone's answer ends with the decision and can't be put back, and taking back
    // "done" would not remove an event saved from its own form.
    const reversible =
      ["accept", "resolve", "dismiss"].includes(action) && !decision.expectedReplyAt && !adding;
    return {
      outcome: "applied",
      title,
      ...(reversible && {
        undo: async () => {
          try {
            await api.updateManagedMailDecision(threadId, {
              action: "reopen",
              expectedVersion: settled.version,
            });
            return "undone" as const;
          } catch (error) {
            return undoOutcome(error);
          } finally {
            sync();
          }
        },
      }),
    };
  }

  /** An answer from "…", which says its own result because the card has no button for it. */
  const pick = async (action: Answer, title: string, days?: number) => {
    queued.onLeave?.();
    const result = await answer(action, title, days);
    if (result.outcome !== "applied") queued.onReturn?.();
    if (result.outcome === "abandoned") return;
    if (result.outcome !== "applied")
      return void actionToast(
        result.outcome === "refused"
          ? result.title
          : "Couldn’t save this decision. Check for updated mail.",
      ).error();
    const { undo } = result;
    if (undo)
      confirmWithUndo(
        title,
        {},
        {
          current,
          revert: async () => {
            const outcome = await undo();
            if (outcome === "undone") queued.onReturn?.(true);
            return outcome;
          },
        },
      );
    else actionToast(title).success();
  };
  const offer = standing(decision);
  const decide = async (side: DecisionSide): Promise<DecisionResult> => {
    if (offer?.kind === "event" && side === "yes") {
      setAdding(offer.event);
      return { outcome: "abandoned" };
    }
    if (!offer)
      return side === "yes"
        ? answer("resolve", "Marked done")
        : answer("snooze", "Hidden until tomorrow");
    if (side === "no")
      return answer("dismiss", offer.kind === "reminder" ? "No reminder set" : "Not added");
    return answer("accept", offer.kind === "reminder" ? "Reminder set" : "Task added");
  };
  const card: StackDecision = {
    ...askFace(decision, timeZone),
    key: `managed:${decision.threadId}:${decision.version}`,
    // The event is checked on its own form first.
    ...(offer?.kind === "event" && { still: "yes" as const }),
    more: "Read the email",
    onMore: () => void readThread(decision.threadId).then(setThread),
    ...(!replyRef && {
      onAsk: () => {
        mailChatDraft.forOwner(owner).link({
          key: `mail-decision:${decision.threadId}@${decision.version}`,
          id,
          label: decision.title,
        });
        router.push("/mail/chat");
      },
    }),
    actions: [
      ...actions,
      ...(offer
        ? [
            {
              id: "tomorrow",
              label: "Tomorrow",
              icon: "clock" as const,
              onPress: () => void pick("snooze", "Hidden until tomorrow"),
            },
          ]
        : []),
      {
        id: "week",
        label: "In a week",
        icon: "clock",
        onPress: () => void pick("snooze", "Hidden for 7 days", 7),
      },
      offer
        ? {
            id: "resolve",
            label: "Already handled",
            icon: "check",
            onPress: () => void pick("resolve", "Marked as handled"),
          }
        : {
            id: "dismiss",
            label: "Dismiss",
            icon: "trash",
            destructive: true,
            onPress: () => void pick("dismiss", "Decision dismissed"),
          },
      // Important decisions keep asking, so muting their kind is never offered.
      ...(decision.consequential || decision.urgency === "urgent"
        ? []
        : [
            {
              id: "not_this_kind",
              label: "Not this kind",
              icon: "cancel" as const,
              destructive: true,
              onPress: () => void pick("not_this_kind", "Won’t ask about this kind again"),
            },
          ]),
    ],
  };
  return (
    <>
      <DecisionStack
        decisions={[card]}
        current={current}
        {...queueProps(queued)}
        decide={(_, side) => decide(side)}
      />
      {adding && (
        <Modal
          visible
          animationType="slide"
          presentationStyle="pageSheet"
          onRequestClose={() => setAdding(null)}
        >
          <FoundEventSheet
            found={adding}
            close={() => setAdding(null)}
            // The event exists now, so the decision is settled whatever the person does next.
            saved={() => void pick("resolve", "Event added")}
          />
        </Modal>
      )}
      {thread && (
        <MailReader
          thread={thread}
          sourceMessageId={decision.sourceMessageId}
          close={() => setThread(null)}
        />
      )}
    </>
  );
}
