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
    async check(drafts: MailDraft[]) {
      const store = await storage();
      const mark = await store.getItemAsync(key);
      const draft = drafts.find((row) => row.managedDecision && row.threadId === threadId);
      if (!draft) return mark ? "unknown" : "ready";
      const stage = draftStage(draft);
      if (stage === "review") {
        await store.setItemAsync(key, `review:${draft.id}`);
        return "review";
      }
      if (stage !== "editable") return stage;
      // Only a reviewed claim returning to editable proves a reconciliation.
      // An initial editable read can race a timed-out request still in transit.
      if (mark === `review:${draft.id}`) await clear();
      else if (mark) return "unknown";
      return "ready";
    },
  };
}
