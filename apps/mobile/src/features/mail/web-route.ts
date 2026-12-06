import { parseMailDestination } from "@personal-os/client-features/navigation";

/** The longest search the Mail API accepts; a longer one stays with the web reader. */
const MAX_SEARCH = 200;

/**
 * Whether Expo renders a `/mail` address in the browser. The address is read by the shared Mail
 * destination, so legacy spellings (`view=all`, `unread=0`, a scope view beside `unread=1`) and
 * every account, mailbox, scope and search combination open here, in the phone column or the
 * `layout=desktop` split view. The shared composer (NOH-153) owns `compose=new` beside or
 * without a conversation and `compose=reply` in an open conversation. Managed pages, review
 * overlays, a reply with no conversation and draft conversations stay with the web reader.
 */
export function isExpoMailRoute(pathname: string, search: string | URLSearchParams = "") {
  if (pathname !== "/mail") return false;
  const parsed = parseMailDestination(pathname, new URLSearchParams(search));
  if (parsed?.status !== "valid") return false;
  const destination = parsed.destination;
  if (destination.managed || destination.review !== undefined) return false;
  if (destination.compose === "reply" && !destination.thread) return false;
  // The web reader lists drafts beside a conversation and ignores a mailbox there.
  if (destination.scope === "drafts" && (destination.thread || destination.mailbox)) return false;
  return (destination.q?.length ?? 0) <= MAX_SEARCH;
}
