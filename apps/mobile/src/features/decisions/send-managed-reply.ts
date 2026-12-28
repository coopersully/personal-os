import { ApiClientError } from "@personal-os/api-client";
import {
  type MailAddress,
  type ManagedMailCandidate,
  type ManagedMailDecision,
  type ManagedMailState,
  managedReplyText,
} from "@personal-os/domain";
import type { QueryClient } from "@tanstack/react-query";
import { actionToast, dismissToast } from "../../components/action-toast";
import { managedMailKey, type useMail } from "../mail/data";
import { sendNotAccepted } from "../mail/draft-logic";
import { holdSend } from "../mail/held-send";
import { heldReply } from "./mail-asking";
import { matchesManagedReply, replyDelivery } from "./managed-reply-delivery";

/** The person's own words, kept when another draft is sent in their place. */
const earlierId = "earlier_draft";
/** The most drafts besides the one being sent that one reply holds. */
const otherDrafts = 8;

/** The candidate that holds the person's own reply. Only this one is ever sent. */
export const ownId = "write_my_own";
export const ownReply = (value = ""): ManagedMailCandidate => ({
  id: ownId,
  label: "Write my own",
  segments: [{ kind: "freeform", value, label: "Your reply" }],
});

/** Everyone a reply goes to, by name where the conversation gives one. */
export function replyTo({
  recipients,
  sourceSender,
}: Pick<ManagedMailDecision, "recipients"> & {
  sourceSender?: string;
}): MailAddress[] {
  const named = sourceSender?.match(/^\s*"?([^"<]+?)"?\s*<([^>]+)>\s*$/);
  const known = named?.[2]?.trim().toLowerCase();
  return recipients.map((address) => ({
    address,
    name: (known === address.toLowerCase() && named?.[1]?.trim()) || null,
  }));
}

export type ReplyAccess = {
  api: ReturnType<typeof useMail>["api"];
  owner: string | undefined;
  client: QueryClient;
  /** False once another session is signed in, when nothing more is sent or said. */
  current: () => boolean;
  refresh: () => Promise<unknown>;
};

/** A refresh is a follow-up read. Its failure never changes a confirmed write. */
export function syncReplies({ client, owner, current, refresh }: ReplyAccess) {
  if (!current()) return;
  void refresh().catch(() => undefined);
  void client.invalidateQueries({ queryKey: ["today", owner, "glance"] }).catch(() => undefined);
}

/**
 * The write's own response is authoritative even if the queue refresh stalls. Only a still-visible
 * open decision advances, and only forward.
 */
export function publishReply({ client, owner, current }: ReplyAccess, next: ManagedMailDecision) {
  if (!current()) return false;
  return !!client.setQueryData<ManagedMailState>(managedMailKey(owner), (state) => {
    if (!state) return;
    const previous = state.decisions.find((row) => row.threadId === next.threadId);
    if (previous?.state !== "open" || previous.version >= next.version) return;
    return { ...state, decisions: state.decisions.map((row) => (row === previous ? next : row)) };
  });
}

function sendFailure(error: unknown) {
  // A conflict can also happen while settling an already delivered reply.
  const checkSent = "Check Sent Mail before retrying.";
  if (error instanceof ApiClientError) {
    if (error.code === "conflict") return { title: "Mail changed", description: checkSent };
    if (sendNotAccepted(error)) {
      return {
        rejected: true,
        title: "Reply not sent",
        description: "Your mail provider declined the reply.",
      };
    }
    if (error.details === undefined) {
      if (error.code === "invalid_request" && error.status === 400) {
        return {
          rejected: true,
          title: "Reply not sent",
          description: "Check the recipients and reply fields.",
        };
      }
      if (error.code === "unauthorized" || error.code === "forbidden") {
        return { rejected: true, title: "Reply not sent", description: "Check your Mail access." };
      }
    }
  }
  return { title: "Delivery is unconfirmed", description: checkSent };
}

/** Whether this revision can go out: "ready", or what Mail and this device know about an attempt. */
export async function deliveryState(
  { api, owner }: ReplyAccess,
  decision: ManagedMailDecision,
  body: string,
) {
  try {
    return await replyDelivery(owner ?? "", decision.threadId, decision.version).check(
      await api.listMailDrafts(),
      body,
      decision.recipients,
    );
  } catch {
    return "unknown" as const;
  }
}

const checkMail = () =>
  actionToast("Check Mail").info("Check Sent Mail and open Drafts to review delivery.");

/** Sends the exact saved revision once, or says why nothing went out. */
async function deliverReply(access: ReplyAccess, decision: ManagedMailDecision, body: string) {
  const { api, owner, client, current } = access;
  const { threadId, version } = decision;
  const delivery = replyDelivery(owner ?? "", threadId, version);
  const state = await deliveryState(access, decision, body);
  if (!current()) return;
  if (state !== "ready") return void checkMail();
  try {
    await delivery.mark();
  } catch {
    if (current())
      actionToast("Reply not sent").error("Couldn’t save the delivery check on this device.");
    return;
  }
  // A poll can replace the reviewed reply while storage or the draft read is pending.
  const queue = client.getQueryState<ManagedMailState>(managedMailKey(owner));
  const visible = queue?.data?.decisions.find((row) => row.threadId === threadId);
  if (
    !current() ||
    queue?.status !== "success" ||
    !matchesManagedReply(decision, visible, body, version, "open")
  ) {
    await delivery.clear().catch(() => undefined);
    if (!current()) return;
    syncReplies(access);
    return void actionToast("Mail changed").error("Review the latest reply before sending.");
  }
  const id = actionToast("Sending reply…").loading();
  try {
    const receipt = await api.sendManagedMailDecision(threadId, {
      expectedVersion: version,
      candidateId: ownId,
      body,
    });
    if (!matchesManagedReply(decision, receipt, body, version + 1, "resolved"))
      throw new Error("Delivery not confirmed");
    await delivery.clear().catch(() => undefined);
    if (!current()) return void dismissToast(id);
    publishReply(access, receipt);
    actionToast("Reply sent").success({ id });
  } catch (error) {
    const failure = sendFailure(error);
    if ("rejected" in failure) await delivery.clear().catch(() => undefined);
    if (!current()) return void dismissToast(id);
    actionToast(failure.title).error({ id, description: failure.description });
  }
  syncReplies(access);
}

/**
 * Sends what the person read. The exact words are saved as their own reply first, then held for ten
 * seconds with Undo, and only that saved revision goes out. Answers whether it is on its way; what
 * happened after that is said once, wherever the person is by then.
 */
export async function sendManagedReply(
  access: ReplyAccess,
  decision: ManagedMailDecision,
  body: string,
  /** The words are the server's now, whatever happens to the send. */
  onSaved?: (saved: ManagedMailDecision) => void,
  /** The person's own reply as it stands here, saved or not. */
  written = decision.candidates.find((candidate) => candidate.id === ownId),
): Promise<"held" | "failed"> {
  const { api, current } = access;
  const own = decision.candidates.find((candidate) => candidate.id === ownId);
  let saved = decision;
  // What was saved shows only once the reply is held or refused, so the card never comes back between.
  const show = () => {
    if (saved !== decision && publishReply(access, saved)) onSaved?.(saved);
  };
  if (!own || managedReplyText(own).trim() !== body) {
    const theirs = written && managedReplyText(written).trim();
    const replaced = !!theirs && theirs !== body;
    try {
      saved = await api.updateManagedMailDecision(decision.threadId, {
        action: "edit",
        expectedVersion: decision.version,
        candidates: [
          ownReply(body),
          ...[
            ...(replaced ? [{ ...written, id: earlierId, label: "Your earlier draft" }] : []),
            ...decision.candidates.filter(
              ({ id }) => id !== ownId && !(replaced && id === earlierId),
            ),
          ].slice(0, otherDrafts),
        ],
      });
      if (!current()) return "failed";
      if (!matchesManagedReply(decision, saved, body, decision.version + 1, "open"))
        throw new Error("Draft not confirmed");
      // A read that began before this save would put the old words back.
      await access.client.cancelQueries({ queryKey: managedMailKey(access.owner) });
      if (!current()) return "failed";
    } catch {
      if (!current()) return "failed";
      actionToast("Couldn’t save this reply").error("Nothing was sent. Try again.");
      syncReplies(access);
      return "failed";
    }
  }
  const state = await deliveryState(access, saved, body);
  if (!current()) return "failed";
  if (state !== "ready") {
    show();
    checkMail();
    return "failed";
  }
  holdSend(
    { id: heldReply(decision.threadId), to: replyTo(decision) },
    () => deliverReply(access, saved, body),
    current,
    "Your reply is still in Decisions.",
  );
  show();
  return "held";
}
