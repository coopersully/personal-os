import type { MailSenderScreenCandidate } from "@personal-os/domain";
import type { DecisionFace, WaitingCard } from "../decisions/decision-card";
import { LetterPicture } from "../decisions/decision-pictures";
import { DecisionStack } from "../decisions/decision-stack";
import type { useScreenSender } from "./rules";
import { SenderAvatar } from "./sender-avatar";

/** What one new sender's card asks. */
export function senderFace(
  sender: MailSenderScreenCandidate,
  open: (threadId: string) => void,
): DecisionFace {
  const who = sender.name?.trim() || sender.address;
  const words = sender.subject.trim() || sender.snippet.trim();
  return {
    workspace: "mail",
    helper: "New sender",
    question: `Let ${who} in?`,
    reason: sender.name?.trim()
      ? `It’s their first email to you, from ${sender.address}.`
      : "It’s their first email to you.",
    effect: "Screened out mail skips Main. It’s still in All.",
    detail: `${who}. ${words}`,
    picture: (
      <LetterPicture leading={<SenderAvatar from={sender} size={24} />} from={who} words={words} />
    ),
    more: "Read it",
    onMore: () => open(sender.threadId),
    yesLabel: "Let in",
    noLabel: "Screen out",
  };
}

/**
 * One yes/no question for each first mail from someone the person has never corresponded with. Yes
 * lets them in; No keeps their mail out of the inbox and deletes nothing. `screen` says what
 * happened and holds the Undo.
 */
export function NewSenderStack({
  senders,
  pending,
  screen,
  open,
  enters,
  behind = [],
}: {
  /** The next ones to ask about, in order. */
  senders: readonly MailSenderScreenCandidate[];
  /** Every sender who waits, those included. */
  pending: number;
  screen: ReturnType<typeof useScreenSender>;
  /** Shows the first message, for someone the name says nothing about. */
  open: (threadId: string) => void;
  enters: boolean;
  /** What Mail asks besides new senders. */
  behind?: readonly WaitingCard[];
}) {
  return (
    <DecisionStack
      decisions={senders.map((sender) => ({
        ...senderFace(sender, open),
        key: `sender:${sender.address}`,
        quiet: true,
        sender,
      }))}
      total={pending}
      behind={behind}
      enters={enters}
      finishes={false}
      onLeave={(key) => screen.leave(key.slice("sender:".length))}
      decide={async ({ sender }, side) =>
        (await screen.answer(sender.address, side === "yes" ? "allowed" : "blocked"))
          ? { outcome: "applied", title: "" }
          : { outcome: "abandoned" }
      }
    />
  );
}
