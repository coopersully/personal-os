import type { MailThreadSummary } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner-native";
import { actionToast } from "../../components/action-toast";
import { useMail } from "./data";

/** The chip that lists what the plain rules filed out of the inbox. */
export const FILED_VIEW = "filed";

export const mailRuleSummaryKey = (owner?: string) => ["mail", owner, "rule-summary"] as const;

/** Counts behind the inbox status line. Every count is a plain rule, so it needs no agent. */
export function useMailRuleSummary(enabled: boolean) {
  const { api, owner } = useMail();
  return useQuery({
    queryKey: mailRuleSummaryKey(owner),
    queryFn: () => api.getMailRuleSummary(),
    enabled: !!owner && enabled,
    meta: { scopedReadFeedback: true },
  });
}

/**
 * Moves a filed conversation back to the inbox, so the rules leave it there from now on. The
 * result is one Sonner toast with a ten-second Undo that lets the rules file it again.
 */
export function useKeepInInbox() {
  const { api, owner } = useMail();
  const cache = useQueryClient();
  const refresh = () => cache.invalidateQueries({ queryKey: ["mail", owner] });
  async function change(thread: MailThreadSummary, kept: boolean) {
    const title = kept ? "Moved to inbox" : "Filed again";
    const id = toast.loading(kept ? "Moving to inbox" : "Filing again");
    try {
      await api.keepMailInInbox(thread.id, kept);
    } catch {
      toast.dismiss(id);
      actionToast(kept ? "Couldn’t move to inbox" : "Couldn’t file again").error(
        "Nothing changed. Try again.",
      );
      return;
    }
    let undone = false;
    toast.success(title, {
      id,
      description: kept ? "Rules won’t file this conversation again." : undefined,
      ...(kept
        ? {
            duration: 10_000,
            action: {
              label: "Undo",
              onClick: () => {
                if (undone) return;
                undone = true;
                void change(thread, false);
              },
            },
          }
        : {}),
    });
    await refresh();
  }
  return (thread: MailThreadSummary) => change(thread, true);
}
