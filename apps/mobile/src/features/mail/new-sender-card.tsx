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
    effect: "Screened out mail skips your inbox. Nothing is deleted.",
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
 * One yes/no question for the first mail from someone the person has never corresponded with. Yes
 * lets them in; No keeps their mail out of the inbox and deletes nothing. `screen` says what
 * happened and holds the Undo.
 */
export function NewSenderStack({
  sender,
  after,
  pending,
  screen,
  open,
  enters,
  behind: others = [],
}: {
  sender: MailSenderScreenCandidate;
  /** Who is asked about next, when that is known. */
  after?: MailSenderScreenCandidate | null | undefined;
  /** Every sender who waits, this one included. */
  pending: number;
  screen: ReturnType<typeof useScreenSender>;
  /** Shows the first message, for someone the name says nothing about. */
  open: (threadId: string) => void;
  enters: boolean;
  /** What Mail asks besides new senders. */
  behind?: readonly WaitingCard[];
}) {
  const behind: WaitingCard[] = [
    ...Array.from({ length: Math.max(0, pending - 1) }, (_, index) => ({
      key: `waiting-sender-${index}`,
      workspace: "mail" as const,
      ...(index === 0 && after && { face: senderFace(after, open) }),
    })),
    ...others,
  ];
  return (
    <DecisionStack
      decisions={[{ ...senderFace(sender, open), key: `sender:${sender.address}`, quiet: true }]}
      behind={behind}
      enters={enters}
      decide={async (_, side) => {
        await screen(sender.address, side === "yes" ? "allowed" : "blocked");
        // The queue drops an answered sender itself, so one that didn't save comes back.
        return { outcome: "abandoned" };
      }}
    />
  );
}
