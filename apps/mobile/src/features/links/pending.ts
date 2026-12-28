import { createListeners } from "../../lib/listeners";
import type { NativeLink } from "./parse";

/**
 * One link waiting to be opened. A link can arrive before the session is restored or while the
 * user is signed out, so it is held here until the signed-in shell takes it. Memory only.
 */
let pending: NativeLink | null = null;
const { notify, subscribe } = createListeners();

/** A newer link replaces an older one that was never opened. */
export function offerLink(link: NativeLink) {
  pending = link;
  notify();
}
export const pendingLink = () => pending;
export function takeLink() {
  const link = pending;
  pending = null;
  if (link) notify();
  return link;
}
export const subscribeToLinks = subscribe;
