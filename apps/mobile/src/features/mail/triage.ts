import type { ApiClientError } from "@personal-os/api-client";
import type { MailThread, MailThreadSummary } from "@personal-os/domain";
import { type InfiniteData, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import type { RowAction } from "../../components/row-action-button";
import { useAuth } from "../auth/context";
import { useMail, useMailAccounts } from "./data";
import {
  archivedMailboxIds,
  conversations,
  leftMailTarget,
  type MailChange,
  type MailScope,
  mailWriteRejected,
  snoozeActive,
  snoozeTime,
  withMailRow,
} from "./logic";
import { mailRuleSummaryKey } from "./rules";

type Action = BulkAction | "restore" | "star" | "unstar";

/** What a person can do to a selection; `restore` only ever happens as an Undo. */
export type BulkAction = "read" | "unread" | "archive" | "snooze" | "unsnooze";

/** One conversation and the change asked of it. */
type Step = { thread: MailThreadSummary; change: MailChange };
type ReminderMode = "snooze" | "replyLater";

const copy = {
  star: {
    loading: "Starring conversation…",
    done: "Conversation starred",
    verb: "star the conversation",
    state: "starred",
  },
  unstar: {
    loading: "Removing star…",
    done: "Star removed",
    verb: "remove the star",
    state: "unstarred",
  },
  read: {
    loading: "Marking as read…",
    done: "Marked as read",
    verb: "mark the conversation as read",
    state: "marked as read",
    many: "Marking {n} as read…",
  },
  unread: {
    loading: "Marking as unread…",
    done: "Marked as unread",
    verb: "mark the conversation as unread",
    state: "marked as unread",
    many: "Marking {n} as unread…",
  },
  archive: {
    loading: "Archiving conversation…",
    done: "Conversation archived",
    verb: "archive the conversation",
    state: "archived",
    many: "Archiving {n}…",
  },
  restore: {
    loading: "Moving back to Inbox…",
    done: "Conversation moved back to Inbox",
    verb: "move the conversation back to Inbox",
    state: "moved back to Inbox",
    many: "Moving {n} back to Inbox…",
  },
  snooze: {
    loading: "Snoozing conversation…",
    done: "Conversation snoozed",
    verb: "snooze the conversation",
    state: "snoozed",
    many: "Snoozing {n}…",
  },
  unsnooze: {
    loading: "Ending snooze…",
    done: "Snooze ended",
    verb: "end the snooze",
    state: "unsnoozed",
    many: "Ending the snooze on {n}…",
  },
};

/** Snooze is nohmi's own record; every other action changes the mailbox at the provider. */
const local = (action: Action) => action === "snooze" || action === "unsnooze";

/** How long after an unconfirmed write Mail is read a second time. */
export const UNCONFIRMED_RECHECK_MS = 5_000;

const conflicted = (error: unknown) =>
  mailWriteRejected(error) && (error as ApiClientError).status === 409;

function failure(action: Action, error: unknown) {
  const { verb, state } = copy[action];
  if (!mailWriteRejected(error))
    return local(action)
      ? `Couldn’t confirm the conversation was ${state}. Check it once Mail refreshes before trying again.`
      : // The provider may hold the change even though nohmi could not confirm it.
        `Couldn’t confirm the conversation was ${state}. It may have changed in your mailbox; check it once Mail refreshes before trying again.`;
  const status = (error as ApiClientError).status;
  if (status === 404) return "This conversation is no longer available.";
  if (status === 409) return `Couldn’t ${verb} because it changed. Review it and try again.`;
  return `Couldn’t ${verb}. It was not changed.`;
}

/** The steps that put confirmed changes back, for the changes that can be put back. */
function inverse(
  action: Action,
  confirmed: readonly { before: MailThreadSummary; after: MailThreadSummary }[],
): { action: BulkAction | "restore"; steps: Step[] } | null {
  const steps = (
    to: BulkAction | "restore",
    change: (before: MailThreadSummary) => MailChange | null,
  ) => ({
    action: to,
    steps: confirmed.flatMap(({ before, after }) => {
      const back = change(before);
      return back ? [{ thread: after, change: back }] : [];
    }),
  });
  // Gmail restores a conversation by label. An iCloud archive moves the message to another
  // mailbox, and the API cannot yet move it back, so no inverse is offered there.
  if (action === "archive")
    return steps("restore", (before) =>
      before.provider === "google" ? { mailboxIds: before.mailboxIds } : null,
    );
  if (action === "snooze") return steps("unsnooze", () => ({ snoozedUntil: null }));
  // An ended snooze goes back to the time it was waiting for, while that is still ahead.
  if (action === "unsnooze")
    return steps("snooze", (before) =>
      before.snoozedUntil && snoozeActive(before) ? { snoozedUntil: before.snoozedUntil } : null,
    );
  // Read and unread are one tap to reverse, and a restore is itself an Undo.
  return null;
}

type Written =
  | { state: "done"; after: MailThreadSummary }
  | { state: "failed"; error: unknown }
  /** Nothing was reported: the conversation already had a change in flight, or the session ended. */
  | { state: "skipped" };

/**
 * Read, unread, archive and snooze for one mailbox list, one conversation or several at a time.
 * A snooze is nohmi's own record of when the conversation returns; ending one removes it.
 * Read, unread and archive change the person's real mailbox, so a change is recorded only once
 * the API confirms it: until then it is an overlay on the cached list, and dropping the overlay
 * is all a failed or unconfirmed write needs to put the conversation back. Every failure
 * re-reads Mail rather than assuming either outcome. `onChanged` receives a conversation as each
 * confirmed change left it, for an open one that no loaded list may hold.
 */
export function useMailTriage(onChanged?: (after: MailThreadSummary) => void) {
  const { api, owner, timeZone } = useMail();
  const { session } = useAuth();
  const client = useQueryClient();
  const mailboxes = useMailAccounts().data?.flatMap((account) => account.mailboxes);
  const [changes, setChanges] = useState<ReadonlyMap<string, MailChange>>(new Map());
  const busy = useRef(new Set<string>());
  const bulking = useRef(false);
  const [pending, setPending] = useState(false);
  const summaries = ["mail", owner, "summaries"];
  const refresh = () => {
    void client.invalidateQueries({ queryKey: summaries });
    void client.invalidateQueries({ queryKey: ["mail", owner, "accounts"] });
    void client.invalidateQueries({ queryKey: ["mail", owner, "glance"] });
    void client.invalidateQueries({ queryKey: mailRuleSummaryKey(owner) });
  };
  /** nohmi's record can trail the provider after an unknown outcome; look once more. */
  const recheck = (current: () => boolean) =>
    setTimeout(() => {
      if (current()) refresh();
    }, UNCONFIRMED_RECHECK_MS);

  /**
   * Sends one change and, once confirmed, writes it to the cached lists. It reports nothing
   * itself, so one conversation and a selection share the same guarantees.
   */
  async function write(
    action: Action,
    { thread, change }: Step,
    current: () => boolean,
  ): Promise<Written> {
    if (busy.current.has(thread.id)) return { state: "skipped" };
    busy.current.add(thread.id);
    setChanges((current) => new Map(current).set(thread.id, change));
    const settle = () => {
      busy.current.delete(thread.id);
      setChanges((current) => {
        const next = new Map(current);
        next.delete(thread.id);
        return next;
      });
    };
    let confirmed: MailThread | undefined;
    try {
      const { snoozedUntil, ...fields } = change;
      if (snoozedUntil) await api.snoozeMailThread(thread.id, snoozedUntil);
      else if (snoozedUntil === null) await api.unsnoozeMailThread(thread.id);
      else
        confirmed = await api.updateMailThread(thread.id, {
          ...fields,
          expectedUpdatedAt: thread.updatedAt,
        });
    } catch (error) {
      settle();
      return { state: "failed", error };
    }
    if (!current()) {
      settle();
      return { state: "skipped" };
    }
    // From here the write is confirmed, and nothing below may report it as failed.
    // A read that began before the write must not land over the confirmed state.
    await client.cancelQueries({ queryKey: summaries }).catch(() => undefined);
    // The session can change while that waits; the next person gets neither caches nor a toast.
    if (!current()) {
      settle();
      return { state: "skipped" };
    }
    // Summaries stay body-free: copy only the fields a summary carries.
    const fields: Partial<MailThreadSummary> = confirmed
      ? {
          mailboxIds: confirmed.mailboxIds,
          starred: confirmed.starred,
          unread: confirmed.unread,
          updatedAt: confirmed.updatedAt,
        }
      : { snoozedUntil: change.snoozedUntil ?? undefined };
    const after = { ...thread, ...fields };
    // A snoozed conversation is listed only under Snoozed, whatever mailboxes it is in.
    const asleep = snoozeActive(after);
    for (const query of client.getQueryCache().findAll({ queryKey: summaries })) {
      const target = String(query.queryKey[3]);
      // A conversation that was snoozed joins Snoozed alone; one whose snooze ended leaves it.
      const left = confirmed
        ? (target === "unread" && !confirmed.unread) ||
          (target === "starred" && !confirmed.starred) ||
          leftMailTarget(target, thread.mailboxIds, confirmed.mailboxIds)
        : asleep === (target !== "snoozed");
      // A confirmed Undo puts the row back where it was taken from without waiting on the read
      // below: a restore into the inbox and its mailbox, unless the conversation is snoozed and
      // so listed in neither, and a snooze put back into Snoozed. A search is left to that
      // read: it may not match.
      const back =
        !query.queryKey.some((part) => part && typeof part === "object" && "listId" in part) &&
        !query.queryKey[4] &&
        (!Array.isArray(query.queryKey[5]) || query.queryKey[5].includes(after.accountId)) &&
        (action === "restore"
          ? !asleep &&
            (target === "inbox" ||
              (after.mailboxIds.includes(target) && !thread.mailboxIds.includes(target)))
          : action === "snooze" && target === "snoozed");
      client.setQueryData<InfiniteData<MailThreadSummary[]>>(query.queryKey, (data) => {
        if (!data) return data;
        const pages = data.pages.map((page) =>
          page.flatMap((row) =>
            row.id !== thread.id ? [row] : left ? [] : [{ ...row, ...fields }],
          ),
        );
        return { ...data, pages: back ? withMailRow(pages, after) : pages };
      });
    }
    // The open conversation is a copy of its own, and may have just left the list it came from.
    // Its next change needs the revision this one made.
    client.setQueriesData<MailThreadSummary>(
      { queryKey: ["mail", owner, "selected-summary", thread.id] },
      (open) => open && { ...open, ...fields },
    );
    onChanged?.(after);
    settle();
    return { state: "done", after };
  }

  /** The session that asked, read when a write settles: it outlives this list. */
  function asked() {
    // A change that settles after the list closed still reports its outcome, and one that
    // settles after a sign-out reports nothing to whoever is signed in next.
    const epoch = session.epoch();
    return () => session.epoch() === epoch;
  }
  const snoozedUntil = (until: string | null | undefined) =>
    until ? ` until ${snoozeTime(new Date(until), new Date(), timeZone)}` : "";

  /** `undoable` is false for a change that is itself an Undo, which offers no further one. */
  async function send(action: Action, step: Step, undoable = true, mode?: ReminderMode) {
    if (!owner || busy.current.has(step.thread.id)) return;
    const current = asked();
    const reminder = mode === "replyLater";
    const removing = action === "unsnooze";
    const id = actionToast(
      reminder
        ? removing
          ? "Removing reply reminder…"
          : "Setting reply reminder…"
        : copy[action].loading,
    ).loading();
    const result = await write(action, step, current);
    if (result.state === "skipped" || !current()) return void dismissToast(id);
    if (result.state === "failed") {
      const limited =
        mailWriteRejected(result.error) && (result.error as ApiClientError).status === 429;
      const title = !reminder
        ? failure(action, result.error)
        : !mailWriteRejected(result.error)
          ? "Reply reminder unconfirmed"
          : removing
            ? "Couldn’t remove reply reminder"
            : "Couldn’t set reply reminder";
      actionToast(title).error({
        id,
        ...(reminder
          ? {
              description: !mailWriteRejected(result.error)
                ? "Check the conversation after Mail refreshes before trying again."
                : (result.error as ApiClientError).status === 404
                  ? "This conversation is no longer available."
                  : "The reminder didn’t change. Review the conversation and try again.",
            }
          : {}),
        ...(limited
          ? {
              action: {
                label: "Retry",
                onClick: () => {
                  if (current()) void send(action, step, undoable, mode);
                },
              },
            }
          : {}),
      });
      refresh();
      if (!mailWriteRejected(result.error)) recheck(current);
      return;
    }
    const undo = undoable ? inverse(action, [{ before: step.thread, after: result.after }]) : null;
    const back = undo?.steps[0];
    let undone = false;
    actionToast(
      reminder
        ? removing
          ? "Reply reminder removed"
          : "Reply reminder set"
        : action === "snooze"
          ? `Snoozed${snoozedUntil(step.change.snoozedUntil)}`
          : copy[action].done,
    ).success(
      undo && back
        ? {
            id,
            ...(reminder && step.change.snoozedUntil
              ? {
                  description: snoozeTime(new Date(step.change.snoozedUntil), new Date(), timeZone),
                }
              : {}),
            action: {
              label: "Undo",
              onClick: () => {
                if (undone || !current()) return;
                undone = true;
                void send(undo.action, back, false, mode);
              },
            },
          }
        : { id },
    );
    // Unread counts, other mailboxes and anything unconfirmed come from a fresh read.
    refresh();
  }

  /**
   * Applies one action to several conversations, one write at a time, and reports once. Each
   * conversation is confirmed on its own, so a partial failure names how many changed, hands the
   * rest back through `settled` to stay selected, and offers Undo only for the confirmed ones.
   */
  async function sendMany(
    action: BulkAction | "restore",
    steps: readonly Step[],
    settled: (failed: string[]) => void,
    undoable = true,
  ) {
    if (!owner || bulking.current || !steps.length) return;
    const current = asked();
    bulking.current = true;
    setPending(true);
    const id = actionToast(copy[action].many.replace("{n}", conversations(steps.length))).loading();
    const confirmed: { before: MailThreadSummary; after: MailThreadSummary }[] = [];
    const failed: string[] = [];
    let rejected = true;
    try {
      for (const step of steps) {
        const result = await write(action, step, current);
        if (!current()) return void dismissToast(id);
        if (result.state === "done") confirmed.push({ before: step.thread, after: result.after });
        else {
          failed.push(step.thread.id);
          if (result.state === "failed" && !mailWriteRejected(result.error)) rejected = false;
        }
      }
    } finally {
      bulking.current = false;
      setPending(false);
    }
    settled(failed);
    // One time is named only when every conversation was snoozed until it.
    const until = steps[0]?.change.snoozedUntil;
    const shared = steps.every((step) => step.change.snoozedUntil === until) ? until : null;
    const state = `${copy[action].state}${action === "snooze" ? snoozedUntil(shared) : ""}`;
    const undo = undoable ? inverse(action, confirmed) : null;
    let undone = false;
    const options = undo?.steps.length
      ? {
          id,
          action: {
            label: "Undo",
            onClick: () => {
              // While another selection's action is in flight this Undo waits, unspent.
              if (bulking.current) return false;
              if (undone || !current()) return true;
              undone = true;
              void sendMany(undo.action, undo.steps, () => {}, false);
              return true;
            },
          },
        }
      : { id };
    if (!failed.length) actionToast(`${conversations(confirmed.length)} ${state}`).success(options);
    else if (confirmed.length)
      actionToast(
        `${conversations(confirmed.length)} ${state}; ${failed.length} not confirmed. Check Mail before trying again.`,
      ).error(options);
    else
      actionToast(
        rejected
          ? `Couldn’t change ${steps.length === 1 ? "this conversation. It was" : "these conversations. They were"} not ${state}.`
          : `Couldn’t confirm ${steps.length === 1 ? "this conversation was" : "these conversations were"} ${state}. Check Mail before trying again.`,
      ).error({ id });
    refresh();
    if (!rejected) recheck(current);
  }

  /** The change an action asks of a conversation, or `null` when it would change nothing. */
  function step(action: BulkAction, thread: MailThreadSummary, until?: Date): Step | null {
    if (action === "read") return thread.unread ? { thread, change: { unread: false } } : null;
    if (action === "unread") return thread.unread ? null : { thread, change: { unread: true } };
    if (action === "archive") {
      const kept = archivedMailboxIds(thread, mailboxes);
      return kept ? { thread, change: { mailboxIds: kept } } : null;
    }
    if (action === "unsnooze") return { thread, change: { snoozedUntil: null } };
    return until ? { thread, change: { snoozedUntil: until.toISOString() } } : null;
  }

  return {
    changes,
    async markViewed(thread: MailThreadSummary) {
      if (!thread.unread || !owner) return;
      const current = asked();
      const change = { unread: false };
      let result = await write("read", { thread, change }, current);
      // A list can be older than the conversation opened from it. The reader shows what the API
      // holds now, so that is the revision marked read.
      if (result.state === "failed" && conflicted(result.error)) {
        const fresh = await api.getMailThread(thread.id).catch(() => undefined);
        if (!current()) return;
        if (fresh)
          result = await write(
            "read",
            { thread: { ...thread, updatedAt: fresh.updatedAt }, change },
            current,
          );
      }
      if (!current() || result.state === "skipped") return;
      if (result.state === "failed") {
        if (mailWriteRejected(result.error) && (result.error as ApiClientError).status === 404) {
          // The provider action and the cached conversation have independent lifetimes.
          // Only a failed read can tell us that the conversation itself disappeared.
          const gone = await api.getMailThread(thread.id).then(
            () => false,
            (error: unknown) =>
              mailWriteRejected(error) && (error as ApiClientError).status === 404,
          );
          if (!current()) return;
          actionToast(
            gone
              ? "This conversation is no longer available."
              : "Couldn’t mark this conversation as read.",
          ).error();
        } else actionToast(failure("read", result.error)).error();
        if (!mailWriteRejected(result.error)) recheck(current);
      }
      refresh();
      return result.state === "done" ? result.after : undefined;
    },
    /** A selection's action is in flight; the selection takes no second one until it reports. */
    pending,
    /** Whether an action would change this conversation. */
    allows: (action: Exclude<BulkAction, "snooze">, thread: MailThreadSummary) =>
      !!step(action, thread),
    /** Snoozes one conversation until `until`; `onLeave` runs as it leaves the list. */
    snooze(
      thread: MailThreadSummary,
      until: Date,
      onLeave?: () => void,
      mode: ReminderMode = "snooze",
    ) {
      onLeave?.();
      void send("snooze", { thread, change: { snoozedUntil: until.toISOString() } }, true, mode);
    },
    /**
     * Applies an action to the selected conversations it would change. `settled` receives the
     * conversations that were not confirmed, so they can stay selected.
     */
    bulk(
      action: BulkAction,
      threads: readonly MailThreadSummary[],
      settled: (failed: string[]) => void,
      until?: Date,
    ) {
      void sendMany(
        action,
        threads.flatMap((thread) => step(action, thread, until) ?? []),
        settled,
      );
    },
    /**
     * The actions a conversation offers. Archive appears only for a conversation in an inbox.
     * `onLeave` runs as the conversation leaves the list, before the API answers. Snooze asks
     * `onSnooze` for a time; a conversation listed under Snoozed offers to end its snooze.
     */
    actions(
      thread: MailThreadSummary,
      {
        onLeave,
        onSnooze,
        onReplyLater,
        scope,
      }: {
        onLeave?: () => void;
        onSnooze?: () => void;
        onReplyLater?: () => void;
        scope: MailScope;
      },
    ): RowAction[] {
      // A conversation with a change in flight takes no second one.
      const disabled = changes.has(thread.id) || pending;
      const kept = archivedMailboxIds(thread, mailboxes);
      return [
        {
          id: "star",
          label: thread.starred ? "Remove star" : "Star conversation",
          icon: "star",
          disabled,
          onPress: () => {
            if (thread.starred && scope.kind === "starred") onLeave?.();
            void send(thread.starred ? "unstar" : "star", {
              thread,
              change: { starred: !thread.starred },
            });
          },
        },
        {
          id: "unread",
          label: thread.unread ? "Mark as read" : "Mark as unread",
          icon: thread.unread ? "check" : "mail",
          disabled,
          onPress: () =>
            void send(thread.unread ? "read" : "unread", {
              thread,
              change: { unread: !thread.unread },
            }),
        },
        ...(kept
          ? [
              {
                id: "archive",
                label: "Archive",
                icon: "archive" as const,
                disabled,
                onPress: () => {
                  onLeave?.();
                  void send("archive", { thread, change: { mailboxIds: kept } });
                },
              },
            ]
          : []),
        ...(onReplyLater
          ? [
              {
                id: "replyLater",
                label: "Reply later",
                icon: "clock" as const,
                disabled,
                onPress: onReplyLater,
              },
            ]
          : []),
        ...(scope.kind === "snoozed" || (scope.kind === "mailbox" && scope.filter === "snoozed")
          ? [
              {
                id: "unsnooze",
                label: "End snooze",
                icon: "clock" as const,
                disabled,
                onPress: () => {
                  onLeave?.();
                  void send("unsnooze", { thread, change: { snoozedUntil: null } });
                },
              },
            ]
          : onSnooze
            ? [
                {
                  id: "snooze",
                  label: "Snooze",
                  icon: "clock" as const,
                  disabled,
                  onPress: onSnooze,
                },
              ]
            : []),
      ];
    },
  };
}
