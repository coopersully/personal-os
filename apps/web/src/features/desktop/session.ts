import type { QueryClient } from "@tanstack/react-query";
import { appClientSession } from "../../lib/query-client.js";

/** Why the desktop renderer resets: the shared session records it before caches reset. */
export type DesktopSessionReset = "signed_out" | "rejected" | "origin_changed";

export function resetDesktopSession(
  cache: QueryClient,
  reason: DesktopSessionReset = "signed_out",
) {
  // End the shared session first so scoped reads of the old account or server are
  // cancelled and discarded, and late responses cannot repopulate them.
  const session = appClientSession(cache);
  if (reason === "rejected") session?.reject();
  else if (reason === "origin_changed") session?.changeOrigin(null);
  else session?.signOut();
  // Retain mounted query observers so App sees the reset and returns to sign-in.
  // A document navigation can detach the packaged WKWebView during menu actions.
  cache.getMutationCache().clear();
  return cache.resetQueries();
}
