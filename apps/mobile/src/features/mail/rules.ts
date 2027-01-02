import type {
  MailSenderDecision,
  MailSenderScreening,
  MailThreadSummary,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { useAuth } from "../auth/context";
import { useMail } from "./data";
import { mailWriteRejected } from "./logic";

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
 * Moves a conversation from Updates to Main, so the rules leave it there from now on. The
 * result is one toast with an Undo that puts it back in Updates.
 */
export function useKeepInInbox() {
  const { api, owner } = useMail();
  const cache = useQueryClient();
  const refresh = () => cache.invalidateQueries({ queryKey: ["mail", owner] });
  async function change(thread: MailThreadSummary, kept: boolean) {
    const title = kept ? "Moved to Main" : "Back in Updates";
    const id = actionToast(kept ? "Moving to Main" : "Moving to Updates").loading();
    try {
      await api.keepMailInInbox(thread.id, kept);
    } catch {
      dismissToast(id);
      actionToast(kept ? "Couldn’t move to Main" : "Couldn’t move to Updates").error(
        "Nothing changed. Try again.",
      );
      return;
    }
    let undone = false;
    actionToast(title).success({
      id,
      description: kept ? "It stays in Main from now on." : undefined,
      ...(kept
        ? {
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

/**
 * "Not expecting a reply": takes a conversation the person wrote last in out of "Waiting on" until
 * its next message. nohmi's own record, so nothing changes in the mailbox. One toast with Undo.
 */
export function useExpectNoReply() {
  const { api, owner } = useMail();
  const { session } = useAuth();
  const cache = useQueryClient();
  const busy = useRef(new Set<string>());
  async function change(threadId: string, cleared: boolean, through?: string) {
    if (!owner || busy.current.has(threadId)) return;
    busy.current.add(threadId);
    const epoch = session.epoch();
    const id = actionToast(cleared ? "Taking off Waiting on" : "Putting back").loading();
    try {
      await (through
        ? api.clearMailThread(threadId, cleared, through)
        : api.clearMailThread(threadId, cleared));
    } catch (error) {
      dismissToast(id);
      if (epoch !== session.epoch()) return;
      const rejected = mailWriteRejected(error);
      actionToast(cleared ? "Couldn’t take it off Waiting on" : "Couldn’t put it back").error(
        rejected
          ? "Nothing changed. Try again."
          : "nohmi couldn’t confirm it. Check Waiting on once Mail refreshes.",
      );
      // The change may have been saved before the answer was lost.
      if (!rejected) await cache.invalidateQueries({ queryKey: ["mail", owner] });
      return;
    } finally {
      busy.current.delete(threadId);
    }
    if (epoch !== session.epoch()) return void dismissToast(id);
    let undone = false;
    actionToast(cleared ? "Not waiting on a reply" : "Back on Waiting on").success({
      id,
      ...(cleared
        ? {
            description: "It comes back only if someone writes again.",
            action: {
              label: "Undo",
              onClick: () => {
                if (undone || epoch !== session.epoch()) return;
                undone = true;
                void change(threadId, false);
              },
            },
          }
        : {}),
    });
    await cache.invalidateQueries({ queryKey: ["mail", owner] });
  }
  return (threadId: string, through?: string) => change(threadId, true, through);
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

/** Everyone the screening read names, in the order they are asked about. */
export const upcomingSenders = (screening: MailSenderScreening | undefined) =>
  screening?.upcoming ?? [screening?.next, screening?.after].filter((sender) => !!sender);

/**
 * Answers the new-sender card with one Sonner toast and an Undo that clears the answer,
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
  // Addresses whose card stays hidden: while the answer is being saved, and after that until a
  // read made later than the answer. A refresh that fails never asks again what was answered.
  const [hidden, setHidden] = useState<ReadonlyMap<string, number>>(() => new Map());
  const hide = (address: string, until: number | null) =>
    setHidden((current) => {
      const next = new Map(current);
      if (until === null) next.delete(address);
      else next.set(address, until);
      return next;
    });
  // A stack shows an answer before it is saved. Whichever ends first, the save or its card's way
  // out, leaves word for the other.
  const inStacks = useRef(new Map<string, { left?: true; until?: number | null }>());
  const screening = mailSenderScreeningKey(owner);
  const busy = (address: string) => {
    const until = hidden.get(address);
    return until !== undefined && (cache.getQueryState(screening)?.dataUpdatedAt ?? 0) <= until;
  };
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
    inStack = false,
  ): Promise<boolean> {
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
    if (!owner || epoch !== session.epoch() || inFlight.current.has(address)) return false;
    inFlight.current.add(address);
    // A stack hides its own card once that has left the page.
    if (inStack) inStacks.current.set(address, inStacks.current.get(address) ?? {});
    else hide(address, Number.POSITIVE_INFINITY);
    let saved: number | null = null;
    try {
      saved = await send(address, decision, previous, undoable, copy);
      return saved !== null;
    } finally {
      // An Undo that started meanwhile keeps the card hidden until it settles too.
      if (!inFlight.current.has(address)) {
        const read = cache.getQueryData<MailSenderScreening>(screening);
        const asked = upcomingSenders(read).some((sender) => sender.address === address);
        const until = decision && asked ? saved : null;
        const stacked = inStack ? inStacks.current.get(address) : undefined;
        if (stacked && !stacked.left) stacked.until = until;
        else {
          inStacks.current.delete(address);
          hide(address, until);
        }
      }
    }
  }
  async function send(
    address: string,
    decision: MailSenderDecision | null,
    previous: MailSenderDecision | null,
    undoable: boolean,
    copy: { pending: string; done: string; failed: string },
  ): Promise<number | null> {
    const id = actionToast(copy.pending).loading();
    try {
      await session.api().screenMailSender(address, decision);
      if (epoch !== session.epoch()) {
        dismissToast(id);
        return null;
      }
    } catch {
      dismissToast(id);
      if (epoch !== session.epoch()) return null;
      actionToast(copy.failed).error("Nothing changed. Try again.");
      return null;
    } finally {
      // The answer is settled; Undo may now send, while the card stays hidden until refreshed.
      inFlight.current.delete(address);
    }
    const saved = Date.now();
    let undone = false;
    actionToast(copy.done).success({
      id,
      description:
        decision === "blocked"
          ? `Mail from ${address} stays out of Main. It’s still in All.`
          : undefined,
      ...(undoable
        ? {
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
    return saved;
  }
  return Object.assign(
    (
      address: string,
      decision: MailSenderDecision | null,
      previous: MailSenderDecision | null = null,
    ) => answer(address, decision, previous, true),
    {
      busy,
      /** The same answer from a stack, which shows at once that it was given. */
      answer: (address: string, decision: MailSenderDecision) =>
        answer(address, decision, null, true, true),
      /** Its card has left the stack. */
      leave: (address: string) => {
        const until = inStacks.current.get(address)?.until;
        if (until === undefined) {
          inStacks.current.set(address, { left: true });
          hide(address, Number.POSITIVE_INFINITY);
        } else {
          inStacks.current.delete(address);
          hide(address, until);
        }
      },
    },
  );
}
