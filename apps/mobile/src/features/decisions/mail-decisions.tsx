import { isPreparedManagedReply } from "@personal-os/domain";
import { useCallback, useRef, useState } from "react";
import { useMail, useMailUpkeep } from "../mail/data";
import { useHeldSends } from "../mail/held-send";
import { NewSenderStack } from "../mail/new-sender-card";
import { useMailSenderScreening, useScreenSender } from "../mail/rules";
import type { WaitingCard } from "./decision-card";
import { DecisionsTitle } from "./decisions-page";
import { type DecisionContext, type QueueState, WorkspaceDecisions } from "./finance-decisions";
import { openConversation } from "./item-review";
import { MailQuestionStack, useMailQuestions } from "./mail-question-stack";
import { useMailQueue } from "./mail-queue";
import { heldReply } from "./send-managed-reply";

/** Whether Mail's agent is on. Without one, only new senders can ask anything. */
export function useMailAgent() {
  const hosts = useMailUpkeep();
  return {
    pending: hosts.isPending,
    active: hosts.data?.schedules.some((schedule) => schedule.state === "active") === true,
  };
}

/** How many things Mail asks right now, for the badge on the way to them. */
export function useMailDecisionCount() {
  const agent = useMailAgent();
  const mail = useMail();
  const queue = useMailQueue(mail, agent.active);
  const questions = useMailQuestions(agent.active);
  const screening = useMailSenderScreening(true);
  const held = useHeldSends();
  const written = (queue.managed.data?.decisions ?? []).filter(
    (reply) => isPreparedManagedReply(reply) && !held.has(heldReply(reply.threadId)),
  );
  return {
    agent,
    count:
      (queue.deferrals.data ? queue.rows.length + written.length : 0) +
      (questions.data?.length ?? 0) +
      (screening.data?.pending ?? 0),
  };
}

const cards = (count: number, kind: string): WaitingCard[] =>
  Array.from({ length: count }, (_, index) => ({ key: `${kind}-${index}`, workspace: "mail" }));

/**
 * Everything Mail asks, as one stack under one count: replies and rules, then questions about
 * single conversations, then new senders. Each has its own owner, so the one in front draws the
 * edges of the ones that come after it.
 */
export function MailDecisions({ rule }: { rule?: string | undefined }) {
  const agent = useMailAgent();
  const questions = useMailQuestions(agent.active);
  const screening = useMailSenderScreening(true);
  const screen = useScreenSender();
  // Stable, so the queue reports a card once rather than on every render.
  const [queued, setQueued] = useState(0);
  const report = useCallback((card: DecisionContext | null) => setQueued(card?.count ?? 0), []);
  const [state, setState] = useState<QueueState>("loading");
  const turn = !agent.active || state === "empty" || state === "failed";
  // Questions left for later stay open, but not on this visit.
  const [open, setOpen] = useState<number>();
  const asking = agent.active ? (open ?? questions.data?.length ?? 0) : 0;
  const next = screening.data?.next;
  const sender = next && !screen.busy(next.address) ? next : null;
  const senders = next && !sender ? 0 : (screening.data?.pending ?? 0);
  const total = queued + asking + senders;
  // An all-clear needs every answer; a count needs only one question.
  const clear =
    !agent.pending &&
    screening.isSuccess &&
    (!agent.active || (state === "empty" && questions.isSuccess));
  const front = queued ? "queue" : asking ? "questions" : sender ? "senders" : undefined;
  const before = useRef(front);
  const enters = before.current !== undefined && before.current !== front;
  if (front) before.current = front;
  return (
    <>
      {(total > 0 || clear) && <DecisionsTitle count={total} />}
      {agent.active && (
        <WorkspaceDecisions
          workspace="mail"
          quietEmpty
          requestedMailRule={rule}
          onDecision={report}
          onState={setState}
          behind={[...cards(asking, "question"), ...cards(senders, "sender")]}
        />
      )}
      {agent.active && turn && !queued && questions.data && (
        <MailQuestionStack
          onChanged={() => undefined}
          onEmpty={() => setOpen(0)}
          onWaiting={setOpen}
          openConversation={openConversation}
          behind={cards(senders, "sender")}
          enters={enters}
        />
      )}
      {front === "senders" && sender && turn && (
        <NewSenderStack
          key={sender.address}
          sender={sender}
          pending={senders}
          screen={screen}
          open={openConversation}
          enters={enters}
        />
      )}
    </>
  );
}
