import { useCallback, useRef, useState } from "react";
import { View } from "react-native";
import { Action } from "../../components/forms/form-rows";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { useFinance } from "../finances/data";
import { NewSenderStack, senderFace } from "../mail/new-sender-card";
import { useMailSenderScreening, useScreenSender } from "../mail/rules";
import type { DecisionFace, WaitingCard } from "./decision-card";
import { DecisionsHeading, DecisionsTitle } from "./decisions-page";
import { type DecisionContext, type QueueState, WorkspaceDecisions } from "./finance-decisions";
import { useFrontOwner } from "./front-owner";
import { openConversation } from "./item-review";
import { useMailAgent, useMailQuestions } from "./mail-asking";
import { MailQuestionStack, openQuestions, useQuestionVisit } from "./mail-question-stack";
import { useReadFailure } from "./read-failure";

const cards = (count: number, kind: string, face?: DecisionFace | null): WaitingCard[] =>
  Array.from({ length: count }, (_, index) => ({
    key: `${kind}-${index}`,
    workspace: "mail",
    ...(index === 0 && face && { face }),
  }));

/**
 * Everything Mail asks, as one stack under one count: replies and rules, then questions about
 * single conversations, then new senders. Each has its own owner, so the one in front draws the
 * edges of the ones that come after it.
 */
export function MailDecisions({
  rule,
  section = false,
}: {
  /** One section of a longer page, with nothing at all when nothing is asked. */
  section?: boolean;
  /** A rule a link named. It shows whether or not Mail's agent is on. */
  rule?: string | undefined;
}) {
  const { owner } = useFinance();
  const agent = useMailAgent();
  const queues = agent.active || !!rule;
  const questions = useMailQuestions(agent.active);
  const screening = useMailSenderScreening(true);
  // The queue says for itself what it couldn't load.
  useReadFailure(agent.query, `mail-agent-${owner}`, "Couldn’t check Mail’s agent");
  useReadFailure(questions, `mail-questions-${owner}`, "Couldn’t load these questions");
  useReadFailure(screening, `mail-senders-${owner}`, "Couldn’t check for new senders");
  const screen = useScreenSender();
  // Stable, so the queue reports a card once rather than on every render.
  const [queued, setQueued] = useState(0);
  const report = useCallback((card: DecisionContext | null) => setQueued(card?.count ?? 0), []);
  const [state, setState] = useState<QueueState>("loading");
  const visit = useQuestionVisit();
  const asked = agent.active ? questions.data : undefined;
  const asking = openQuestions(asked, visit).length;
  const later = asked?.filter(({ id }) => visit.later.has(id)).length ?? 0;
  const next = screening.data?.next;
  // The one after takes over at once, while the answer about the first is still being saved.
  const [sender, following] = [next, screening.data?.after].flatMap((candidate) =>
    candidate && !screen.busy(candidate.address) ? [candidate] : [],
  );
  const face = sender && senderFace(sender, openConversation);
  // One whose answer is being saved no longer waits; the rest do.
  const senders = Math.max(0, (screening.data?.pending ?? 0) - (next && sender !== next ? 1 : 0));
  const { front, enters } = useFrontOwner(
    [
      ...(queues && queued ? ["queue" as const] : []),
      ...(asking ? ["questions" as const] : []),
      ...(sender ? ["senders" as const] : []),
    ],
    !agent.pending &&
      (queued > 0 ||
        ((!queues || state === "empty" || state === "failed") && !questions.isLoading)),
  );
  // While an answer saves, the one after that isn't known yet. Its place stays, so the page
  // below doesn't jump up and back down.
  const senderHeight = useRef(0);
  const arriving = !!next && !sender && senders > 0 && front === undefined;
  const total = (queues ? queued : 0) + asking + senders;
  // An all-clear needs every answer; a count needs only one question.
  const clear =
    agent.query.isSuccess &&
    screening.isSuccess &&
    !next &&
    (!queues || state === "empty") &&
    (!agent.active || questions.isSuccess);
  const stack = (
    <>
      {section
        ? total + later > 0 && <DecisionsHeading count={total} later={later} />
        : (total > 0 || clear) && <DecisionsTitle count={total} later={later} />}
      {total === 0 && clear && later > 0 && (
        <SettingsAccentProvider workspace="mail">
          <Action label="Answer now" onPress={visit.reopen} />
        </SettingsAccentProvider>
      )}
      {queues && (
        <WorkspaceDecisions
          workspace="mail"
          quietEmpty
          hidden={front !== undefined && front !== "queue"}
          requestedMailRule={rule}
          onDecision={report}
          onState={setState}
          behind={[...cards(asking, "question"), ...cards(senders, "sender", face)]}
        />
      )}
      {front === "questions" && (
        <MailQuestionStack
          visit={visit}
          onChanged={() => undefined}
          onEmpty={() => undefined}
          openConversation={openConversation}
          behind={[...cards(queued, "queued"), ...cards(senders, "sender", face)]}
          enters={enters}
        />
      )}
      {front === "senders" && sender && (
        <View
          onLayout={({ nativeEvent }) => {
            senderHeight.current = nativeEvent.layout.height;
          }}
        >
          <NewSenderStack
            key={sender.address}
            sender={sender}
            after={following}
            pending={senders}
            screen={screen}
            open={openConversation}
            enters={enters}
            behind={[...cards(queued, "queued"), ...cards(asking, "question")]}
          />
        </View>
      )}
      {arriving && <View testID="next-sender" style={{ height: senderHeight.current }} />}
    </>
  );
  // Out of sight rather than gone, so its reads go on and its last Undo still works.
  return section ? (
    <View style={total + later > 0 ? { gap: 12 } : { display: "none" }}>{stack}</View>
  ) : (
    stack
  );
}
