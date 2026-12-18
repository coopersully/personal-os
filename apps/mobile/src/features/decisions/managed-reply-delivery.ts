import type { MailDraft } from "@personal-os/domain";
import { draftStage } from "../mail/draft-logic";

// A managed reply has no draft ID until the server receives Send. Keep only the
// account, thread and revision on this device, even when that request times out.
export function replyDelivery(owner: string, threadId: string, revision: number) {
  const key = `personal-os.mail.reply.v1.${owner}.${threadId}.${revision}`;
  const storage = () => import("../mail/send-storage");
  const clear = async () => (await storage()).deleteItemAsync(key);
  return {
    clear,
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
      // Only a reviewed claim returning to editable proves a reconciliation.
      // An initial editable read can race a timed-out request still in transit.
      if (mark === `review:${draft.id}`) await clear();
      else if (mark) {
        // Only retire the exact editable draft left before a claim or after a refusal.
        // A different draft or changed content belongs to Mail recovery.
        const unchanged =
          mark === "pending" &&
          draft.sendStatus === "draft" &&
          draft.reconciliationState === "none" &&
          !draft.sendClaimedAt &&
          draft.body === body &&
          !draft.cc.length &&
          draft.to.length === recipients.length &&
          draft.to.every((to, i) => to.address === recipients[i]);
        return unchanged ? "unclaimed" : "unknown";
      }
      return "ready";
    },
  };
}
