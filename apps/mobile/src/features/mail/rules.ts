import type { MailSenderDecision, MailThreadSummary } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { toast } from "sonner-native";
import { actionToast } from "../../components/action-toast";
import { useAuth } from "../auth/context";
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

export const mailSenderScreeningKey = (owner?: string) =>
  ["mail", owner, "sender-screening"] as const;

/** The newest new sender waiting for the yes/no card. Works with no agent connected. */
export function useMailSenderScreening(enabled: boolean) {
  const { api, owner } = useMail();
  return useQuery({
    queryKey: mailSenderScreeningKey(owner),
    queryFn: () => api.getMailSenderScreening(),
    enabled: !!owner && enabled,
    meta: { scopedReadFeedback: true },
  });
}

/**
 * Answers the new-sender card with one Sonner toast and a ten-second Undo that clears the answer,
 * so the card comes back. One answer per address is in flight at a time: a double tap, or a tap
 * during a swipe, sends nothing more, and `busy` hides the card until the answer settles.
 */
export function useScreenSender() {
  const { session, state } = useAuth();
  const owner = state.user?.id;
  const epoch = session.epoch();
  const cache = useQueryClient();
  // Writes the API has not answered yet; a second answer for the same address waits for it.
  const inFlight = useRef(new Set<string>());
  // Addresses whose card stays hidden until the answer and the refreshed card have settled.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const hide = (address: string, on: boolean) =>
    setHidden((current) => {
      const next = new Set(current);
      if (on) next.add(address);
      else next.delete(address);
      return next;
    });
  // Settings lists answered senders under its own key; refresh both views of the same record.
  const refresh = () =>
    Promise.all([
      cache.invalidateQueries({ queryKey: ["mail", owner] }),
      cache.invalidateQueries({ queryKey: ["settings", owner] }),
    ]);
  async function answer(
    address: string,
    decision: MailSenderDecision | null,
    previous: MailSenderDecision | null,
    undoable: boolean,
  ) {
    const copy = {
      allowed: {
        pending: "Letting them in",
        done: "Sender let in",
        failed: "Couldn’t let them in",
      },
      blocked: {
        pending: "Screening out",
        done: "Sender screened out",
        failed: "Couldn’t screen them out",
      },
      none: { pending: "Undoing", done: "Answer undone", failed: "Couldn’t undo" },
    }[decision ?? "none"];
    // A change started in one signed-in session never reports into, or undoes in, another.
    if (!owner || epoch !== session.epoch() || inFlight.current.has(address)) return;
    inFlight.current.add(address);
    hide(address, true);
    try {
      await send(address, decision, previous, undoable, copy);
    } finally {
      // An Undo that started meanwhile keeps the card hidden until it settles too.
      if (!inFlight.current.has(address)) hide(address, false);
    }
  }
  async function send(
    address: string,
    decision: MailSenderDecision | null,
    previous: MailSenderDecision | null,
    undoable: boolean,
    copy: { pending: string; done: string; failed: string },
  ) {
    const id = toast.loading(copy.pending);
    try {
      await session.api().screenMailSender(address, decision);
      if (epoch !== session.epoch()) {
        toast.dismiss(id);
        return;
      }
    } catch {
      toast.dismiss(id);
      if (epoch !== session.epoch()) return;
      actionToast(copy.failed).error("Nothing changed. Try again.");
      return;
    } finally {
      // The answer is settled; Undo may now send, while the card stays hidden until refreshed.
      inFlight.current.delete(address);
    }
    let undone = false;
    toast.success(copy.done, {
      id,
      description:
        decision === "blocked" ? `Mail from ${address} stays out of your inbox.` : undefined,
      ...(undoable
        ? {
            duration: 10_000,
            action: {
              label: "Undo",
              onClick: () => {
                // While another answer for this address is in flight the Undo waits, unspent.
                if (undone || inFlight.current.has(address)) return;
                undone = true;
                void answer(address, previous, decision, false);
              },
            },
          }
        : {}),
    });
    await refresh();
  }
  return Object.assign(
    (
      address: string,
      decision: MailSenderDecision | null,
      previous: MailSenderDecision | null = null,
    ) => answer(address, decision, previous, true),
    { busy: (address: string) => hidden.has(address) },
  );
}
