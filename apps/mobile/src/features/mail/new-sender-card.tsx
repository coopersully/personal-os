import type { MailSenderScreenCandidate } from "@personal-os/domain";
import type { WaitingCard } from "../decisions/decision-card";
import { LetterPicture } from "../decisions/decision-pictures";
import { DecisionStack } from "../decisions/decision-stack";
import type { useScreenSender } from "./rules";
import { SenderAvatar } from "./sender-avatar";

/**
 * One yes/no question for the first mail from someone the person has never corresponded with. Yes
 * lets them in; No keeps their mail out of the inbox and deletes nothing. `screen` says what
 * happened and holds the Undo.
 */
export function NewSenderStack({
  sender,
  pending,
  screen,
  open,
  enters,
  behind: others = [],
}: {
  sender: MailSenderScreenCandidate;
  /** Every sender who waits, this one included. */
  pending: number;
  screen: ReturnType<typeof useScreenSender>;
  /** Shows the first message, for someone the name says nothing about. */
  open: (threadId: string) => void;
  enters: boolean;
  /** What Mail asks besides new senders. */
  behind?: readonly WaitingCard[];
}) {
  const who = sender.name?.trim() || sender.address;
  const words = sender.subject.trim() || sender.snippet.trim();
  const behind: WaitingCard[] = [
    ...Array.from({ length: Math.max(0, pending - 1) }, (_, index) => ({
      key: `waiting-sender-${index}`,
      workspace: "mail" as const,
    })),
    ...others,
  ];
  return (
    <DecisionStack
      decisions={[
        {
          key: `sender:${sender.address}`,
          workspace: "mail" as const,
          helper: "New sender",
          question: `Let ${who} in?`,
          reason: sender.name?.trim()
            ? `It’s their first email to you, from ${sender.address}.`
            : "It’s their first email to you.",
          detail: `${who}. ${words}`,
          picture: (
            <LetterPicture
              leading={<SenderAvatar from={sender} size={24} />}
              from={who}
              words={words}
            />
          ),
          more: "Read it",
          onMore: () => open(sender.threadId),
          yesLabel: "Let in",
          noLabel: "Screen out",
          quiet: true,
        },
      ]}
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
