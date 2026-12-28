import type { TodayGlance } from "@personal-os/domain";
import { managedReplyText } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { actionToast } from "../../components/action-toast";
import { useShownInterval } from "../../navigation/shown";
import { useAuth } from "../auth/context";
import { managedMailKey, useMail } from "../mail/data";
import { useHeldSends } from "../mail/held-send";
import type { OwnDecision } from "./decision-stack";
import { heldReply } from "./mail-asking";
import { firstReply, replyComplete, replyFace } from "./mail-reply-card";
import { sendManagedReply, syncReplies } from "./send-managed-reply";

/**
 * The replies Today can finish with one answer: every word is written and Today already lists the
 * conversation. One with a blank waits in Mail, where it can be filled in.
 */
export function useReadyReplies(glance: TodayGlance | undefined): {
  replies: OwnDecision[];
  /** Conversations the stack asks about, or whose reply is on its way out. */
  asked: string[];
} {
  const { api, owner, timeZone } = useMail();
  const { session } = useAuth();
  const epoch = session.epoch();
  const client = useQueryClient();
  const held = useHeldSends();
  const listed = new Set(
    (glance?.agentConnected ? glance.needsYou : []).flatMap((item) =>
      item.kind === "mail_thread" ? [item.recordId] : [],
    ),
  );
  const interval = useShownInterval(60_000);
  const managed = useQuery({
    queryKey: managedMailKey(owner),
    queryFn: () => api.getManagedMailState(),
    enabled: !!owner && listed.size > 0,
    refetchInterval: interval,
    staleTime: 15_000,
    // Today still lists the conversation, so a failed read here takes nothing away.
    meta: { scopedReadFeedback: true },
  });
  const access = {
    api,
    owner,
    client,
    current: () => !!owner && session.epoch() === epoch,
    refresh: () =>
      Promise.all(
        ["decisions", "mail", "today"].map((root) =>
          client.invalidateQueries({ queryKey: [root, owner] }),
        ),
      ),
  };
  const open = (listed.size ? (managed.data?.decisions ?? []) : []).filter(
    (row) => row.state === "open" && listed.has(row.threadId),
  );
  const ready = open.filter(
    (row) =>
      row.recipients.length > 0 &&
      replyComplete(firstReply(row)) &&
      !held.has(heldReply(row.threadId)),
  );
  const replies = ready.map((row): OwnDecision => {
    const reply = firstReply(row);
    return {
      ...replyFace(row, reply, timeZone),
      key: JSON.stringify([owner, "reply", row.threadId, row.version]),
      more: "Read or edit it",
      onMore: () => router.push(`/mail/decisions?thread=${row.threadId}&revision=${row.version}`),
      quiet: true,
      decide: async (side) => {
        if (side === "yes") {
          await sendManagedReply(access, row, managedReplyText(reply).trim());
          // It leaves the stack while it waits to go out, and Undo brings it back.
          return { outcome: "abandoned" };
        }
        try {
          await api.updateManagedMailDecision(row.threadId, {
            action: "snooze",
            expectedVersion: row.version,
          });
        } catch {
          return { outcome: access.current() ? "unconfirmed" : "abandoned" };
        }
        if (!access.current()) return { outcome: "abandoned" };
        actionToast("Hidden until tomorrow").success();
        syncReplies(access);
        return { outcome: "applied", title: "" };
      },
    };
  });
  return {
    replies,
    asked: [...ready, ...open.filter((row) => held.has(heldReply(row.threadId)))].map(
      (row) => `mail_thread:${row.threadId}`,
    ),
  };
}
