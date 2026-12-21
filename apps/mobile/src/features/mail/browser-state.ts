import {
  type MailDestination,
  mailDestinationHref,
  parseMailDestination,
  staleDestinationRecovery,
} from "@personal-os/client-features/navigation";
import { inboxScope, type MailScope } from "./logic";

/**
 * The browser Mail workspace reads its address through the shared Mail destination (NOH-151),
 * so Expo and the web reader agree on every account, mailbox, scope and search combination.
 */
export type MailBrowserLocation = {
  destination: MailDestination;
  /** The canonical address of the destination. */
  href: string;
  /** False when the written address is a legacy or reordered spelling of `href`. */
  canonical: boolean;
};

export function browserMailSearchScope(destination: MailDestination) {
  return JSON.stringify([[...destination.accounts].sort(), destination.mailbox]);
}

export function readMailLocation(search: string): MailBrowserLocation | null {
  const params = new URLSearchParams(search);
  const parsed = parseMailDestination("/mail", params);
  if (parsed?.status !== "valid") return null;
  const href = mailDestinationHref(parsed.destination);
  return { destination: parsed.destination, href, canonical: href === writtenHref(params) };
}

function writtenHref(params: URLSearchParams) {
  return params.size ? `/mail?${params}` : "/mail";
}

type Editable = Pick<
  MailDestination,
  "scope" | "accounts" | "mailbox" | "thread" | "q" | "compose" | "layout"
>;
/** A change to the address; `null` removes an optional part. */
export type MailLocationChange = { [K in keyof Editable]?: Editable[K] | null };

/** The canonical address after `change`, keeping every other part of `destination`. */
export function mailLocationWith(destination: MailDestination, change: MailLocationChange) {
  const next: Record<string, unknown> = { ...destination };
  for (const [key, value] of Object.entries(change)) {
    if (value === null || value === "") delete next[key];
    else if (value !== undefined) next[key] = value;
  }
  // A reply belongs to its conversation: leaving the conversation ends it.
  if (next.compose === "reply" && !next.thread) delete next.compose;
  return mailDestinationHref(next as MailDestination);
}

/** The list a conversation was opened from: the same address without the conversation. */
export function originatingMailbox(destination: MailDestination) {
  return mailLocationWith(destination, { thread: null });
}

/**
 * Where a conversation that could not be read sends the reader: a deleted, unknown or
 * no-longer-accessible conversation returns to its list with the shared notice; any other
 * failure keeps the address so the reader can try again.
 */
export function staleMailThread(destination: MailDestination, status: number | undefined) {
  // A reply ends with the conversation it belonged to.
  const { compose, ...rest } = destination;
  return staleDestinationRecovery(compose === "reply" ? rest : destination, status);
}

export type MailFolder = { id: string; name: string; accountId: string; accountLabel: string };

/**
 * The list the destination names. A mailbox keeps the list scope beside it, as the web reader
 * sends both; drafts have their own list.
 */
export function browserMailScope(destination: MailDestination, folder?: MailFolder): MailScope {
  const { scope } = destination;
  if (destination.mailbox)
    return {
      kind: "mailbox",
      mailboxId: destination.mailbox,
      title: folder?.name ?? "Mailbox",
      account: folder?.accountLabel ?? "",
      ...(scope === "all" || scope === "drafts" ? {} : { filter: scope }),
    };
  return scope === "all" ? inboxScope : { kind: scope };
}

/** The conversation a keyboard step selects, staying on the first or last listed one. */
export function adjacentThread(
  ids: readonly string[],
  current: string | null | undefined,
  step: 1 | -1,
): string | undefined {
  if (!ids.length) return undefined;
  const at = current ? ids.indexOf(current) : -1;
  if (at < 0) return step === 1 ? ids[0] : ids.at(-1);
  return ids[Math.min(ids.length - 1, Math.max(0, at + step))];
}

export type MailKeyCommand = "next" | "previous" | "close" | "replyLater";
type KeyTarget = {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
} | null;
export type MailKeyEvent = {
  key: string;
  repeat?: boolean;
  isComposing?: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  target: unknown;
};

/**
 * The browser reader's keys: `j`/`k` move between conversations and Escape returns to the list.
 * Typing in a field, or any shortcut chord, is never taken.
 */
export function mailKeyCommand(event: MailKeyEvent): MailKeyCommand | null {
  if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return null;
  const target = event.target as KeyTarget;
  if (target?.isContentEditable) return null;
  if (target?.tagName && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return null;
  // A dialog (such as a reply composer) owns its keys; moving the reader would discard it.
  if (target?.closest?.('[role="dialog"], [aria-modal="true"]')) return null;
  if (
    event.key === "l" &&
    !event.repeat &&
    !target?.closest?.('[role="textbox"], [role="menu"], [role="combobox"]')
  )
    return "replyLater";
  if (event.key === "j") return "next";
  if (event.key === "k") return "previous";
  return event.key === "Escape" ? "close" : null;
}
