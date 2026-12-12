import {
  type FamilyParse,
  href,
  invalid,
  isId,
  isToken,
  parseLegacyReview,
  readKeys,
  unmodeled,
  valid,
} from "./url.js";

/**
 * Mail destination. Canonical: `/mail` with repeated `account`, then `mailbox`, `thread`, the list
 * scope (`unread=1` or `view=starred|snoozed|sent|drafts`) or a managed view
 * (`view=lists|decisions|setup|questions`), `q`, `compose=new|reply`, `layout=desktop` and
 * `review`. Legacy shapes follow the web reader's own reading (`mailListScopeFromSearch`):
 * `view=all` and `unread=0` mean the default scope and are dropped, a scope view outranks
 * `unread=1`, and an empty `q` is no search. `/mail/review?question=<id>` becomes `review`.
 */
/**
 * Browser handoff that opens a managed-mail decision in the workspace manager chat. The sender
 * stores the tag on `window[mailDecisionChatGlobal]` so a chat that mounts later still receives
 * it, then dispatches `mailDecisionChatEvent` for a chat that is already mounted.
 */
export const mailDecisionChatEvent = "personal-os:mail-decision-chat";
export const mailDecisionChatGlobal = "personalOsMailDecisionChat";

export const mailScopes = ["all", "unread", "starred", "snoozed", "sent", "drafts"] as const;
export type MailScope = (typeof mailScopes)[number];
export const mailManagedViews = ["lists", "decisions", "setup", "questions"] as const;
export type MailManagedView = (typeof mailManagedViews)[number];

export type MailDestination = {
  family: "mail";
  scope: MailScope;
  managed?: MailManagedView;
  accounts: readonly string[];
  mailbox?: string;
  thread?: string;
  q?: string;
  compose?: "new" | "reply";
  layout?: "desktop";
  review?: string;
};

const keys = [
  "account",
  "mailbox",
  "thread",
  "view",
  "unread",
  "q",
  "compose",
  "layout",
  "review",
] as const;
const scopeViews: readonly string[] = ["starred", "snoozed", "sent", "drafts"];

export function parseMailDestination(
  path: string,
  params: URLSearchParams,
): FamilyParse<MailDestination> | undefined {
  if (path === "/mail/review")
    return parseLegacyReview(params, "mail", (review) => ({
      family: "mail",
      scope: "all",
      accounts: [],
      review,
    }));
  if (path !== "/mail") return undefined;
  const read = readKeys(params, keys, ["account"]);
  if (read === "unmodeled") return unmodeled();
  if (read === "ambiguous") return invalid("ambiguous-parameter");
  const { mailbox, thread, view, unread, q, compose, layout, review } = read.one;
  const accounts = read.all.account ?? [];
  if ([...accounts, mailbox, thread].some((id) => id !== undefined && !isId(id)))
    return invalid("malformed-id");
  if (unread !== undefined && unread !== "0" && unread !== "1") return invalid("malformed-value");
  if (compose !== undefined && compose !== "new" && compose !== "reply")
    return invalid("malformed-value");
  if (layout !== undefined && layout !== "desktop") return invalid("malformed-value");
  if (review !== undefined && !isToken(review)) return invalid("malformed-value");
  const managed = mailManagedViews.find((candidate) => candidate === view);
  // A managed page has no list scope; an unread filter beside it has no defined reading.
  if (managed && unread === "1") return unmodeled();
  if (view !== undefined && !managed && view !== "all" && !scopeViews.includes(view))
    return invalid("malformed-value");
  const scope: MailScope =
    view && scopeViews.includes(view) ? (view as MailScope) : unread === "1" ? "unread" : "all";
  const destination: MailDestination = { family: "mail", scope, accounts };
  if (managed) destination.managed = managed;
  if (mailbox !== undefined) destination.mailbox = mailbox;
  if (thread !== undefined) destination.thread = thread;
  if (q) destination.q = q;
  if (compose !== undefined) destination.compose = compose;
  if (layout !== undefined) destination.layout = layout;
  if (review !== undefined) destination.review = review;
  return valid(destination);
}

export function mailDestinationHref(destination: MailDestination): string {
  const view =
    destination.managed ??
    (destination.scope === "all" || destination.scope === "unread" ? undefined : destination.scope);
  return href("/mail", [
    ...destination.accounts.map((account): [string, string] => ["account", account]),
    ["mailbox", destination.mailbox],
    ["thread", destination.thread],
    ["view", view],
    ["unread", !destination.managed && destination.scope === "unread" ? "1" : undefined],
    ["q", destination.q],
    ["compose", destination.compose],
    ["layout", destination.layout],
    ["review", destination.review],
  ]);
}
