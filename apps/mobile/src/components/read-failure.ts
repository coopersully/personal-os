import { ApiClientError } from "@personal-os/api-client";

/**
 * Why a read failed and what the person can do, in their words. The server's own message wins
 * when it gave one; the request ID is kept so a reported problem can be traced.
 */
export function readFailure(error: unknown): { reason: string; detail: string } {
  if (error instanceof ApiClientError) {
    const trace = error.requestId ? ` Reference ${error.requestId.slice(0, 8)}.` : "";
    if (error.status === 401)
      return { reason: "You’re signed out", detail: "Sign in again to see this." };
    if (error.status === 403)
      return {
        reason: "This account can’t see this",
        detail: `${error.message || "Ask the account owner for access."}${trace}`,
      };
    // Only a path the server does not serve means an older release; a missing record is gone.
    if (error.status === 404 && error.code === "route_not_found")
      return {
        reason: "The server doesn’t have this yet",
        detail: `This needs a newer nohmi release than the one running now. It will load once that release is live.${trace}`,
      };
    if (error.status === 404)
      return {
        reason: "This is no longer here",
        detail: `It may have been removed or merged. Go back and refresh.${trace}`,
      };
    if (error.status === 408 || error.code === "timeout")
      return { reason: "nohmi took too long to answer", detail: `Try again in a moment.${trace}` };
    if (error.status >= 500)
      return {
        reason: `nohmi’s server had a problem (error ${error.status})`,
        detail: `Try again in a moment.${trace}`,
      };
    return {
      reason: error.message || `The request was refused (error ${error.status})`,
      detail: trace.trim(),
    };
  }
  // A response nohmi could not read is a version mismatch, not something to show raw.
  if (error instanceof Error && error.name === "ZodError")
    return {
      reason: "nohmi sent something this app can’t read",
      detail: "Update the app, or try again after the server finishes updating.",
    };
  if (
    error instanceof TypeError ||
    (error instanceof Error && /network|fetch/i.test(error.message))
  )
    return { reason: "Couldn’t reach nohmi", detail: "Check your connection, then try again." };
  return {
    reason: "Something went wrong",
    detail: error instanceof Error && error.message ? error.message : "Try again in a moment.",
  };
}
