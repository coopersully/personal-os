import type { MailThreadSummary } from "@personal-os/domain";
import { useState } from "react";
import { MailReader } from "./reader";
import { SnoozeSheet } from "./snooze-sheet";
import { useMailTriage } from "./triage";

/** A conversation opened from a link or notification, which can be answered or put away. */
export function LinkedConversation({
  thread,
  close,
}: {
  thread: MailThreadSummary;
  close: () => void;
}) {
  const triage = useMailTriage();
  const [shown, setShown] = useState(thread);
  const [snoozing, setSnoozing] = useState(false);
  return (
    <MailReader
      thread={shown}
      compose
      onViewed={async (viewed) => {
        const read = await triage.markViewed(viewed);
        if (read) setShown((current) => (current.id === read.id ? read : current));
      }}
      // Both take the conversation away and close it. Star and unread need the listed row, which
      // a link may not have, to follow the change they make.
      actions={triage
        .actions(shown, {
          onLeave: close,
          onSnooze: () => setSnoozing(true),
          scope: { kind: "inbox" },
        })
        .filter((action) => action.id === "archive" || action.id === "snooze")}
      sheet={
        snoozing && (
          <SnoozeSheet
            count={1}
            close={() => setSnoozing(false)}
            choose={(until) => {
              setSnoozing(false);
              triage.snooze(shown, until, close, "snooze");
            }}
          />
        )
      }
      close={close}
    />
  );
}
