import { type MailDraft, type ManagedMailDecision, managedReplyText } from "@personal-os/domain";
import { draftStage } from "../mail/draft-logic";

// A replay can return the thread's latest card, even after a different reply was prepared.
// An edit or settlement advances the decision once. Taking a draft claim does not.
export function matchesManagedReply(
  original: ManagedMailDecision,
  result: ManagedMailDecision | undefined,
  body: string,
  version: number,
  state: "open" | "resolved",
) {
  if (
    !result ||
    result.threadId !== original.threadId ||
    result.version !== version ||
    result.state !== state ||
    result.sourceMessageId !== original.sourceMessageId ||
    result.sourceThreadRevision !== original.sourceThreadRevision ||
    result.recipients.length !== original.recipients.length ||
    !result.recipients.every((address, index) => address === original.recipients[index])
  )
    return false;
  const own = result.candidates.find((candidate) => candidate.id === "write_my_own");
  return !!own && managedReplyText(own).trim() === body;
}

// A managed reply has no draft ID until the server receives Send. Keep only the
// account, thread and revision on this device, even when that request times out.
export function replyDelivery(owner: string, threadId: string, revision: number) {
  const key = `personal-os.mail.reply.v1.${owner}.${threadId}.${revision}`;
  const storage = () => import("../mail/send-storage");
  const clear = async () => (await storage()).deleteItemAsync(key);
  return {
    clear,
    /** Whether this revision was handed over from this device and never settled. */
    async marked() {
      return !!(await (await storage()).getItemAsync(key));
    },
    async mark() {
      await (await storage()).setItemAsync(key, "pending");
    },
    async check(drafts: MailDraft[], body: string, recipients: string[]) {
      const store = await storage();
      const mark = await store.getItemAsync(key);
      const draft = drafts.find((row) => row.managedDecision && row.threadId === threadId);
      if (!draft) return mark === "pending" ? "unclaimed" : mark ? "unknown" : "ready";
      const stage = draftStage(draft);
      if (stage === "review") {
        await store.setItemAsync(key, `review:${draft.id}`);
        return "review";
      }
      if (stage !== "editable") return stage;
      // Only a known, unchanged, unclaimed draft is safe to confirm. New pickup
      // states must never fall through the composer's editable default.
      if (
        draft.sendStatus !== "draft" ||
        draft.reconciliationState !== "none" ||
        draft.sendClaimedAt ||
        draft.body !== body ||
        draft.cc.length ||
        draft.to.length !== recipients.length ||
        !draft.to.every((to, i) => to.address === recipients[i])
      )
        return "unknown";
      // Only a reviewed claim returning to editable proves a reconciliation.
      // An initial editable read can race a timed-out request still in transit.
      if (mark === `review:${draft.id}`) await clear();
      else if (mark) return mark === "pending" ? "unclaimed" : "unknown";
      return "ready";
    },
  };
}
