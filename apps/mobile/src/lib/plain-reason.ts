import { ApiClientError } from "@personal-os/api-client";

/**
 * Why something failed, in words for a person. Only a refusal the API explained is repeated. What
 * the network, the server's own faults and the code say about themselves never reaches the screen.
 */
export function plainReason(error: unknown): string {
  // `fetch` reports every request that got no answer as a TypeError.
  if (error instanceof TypeError) return "Check your connection and try again.";
  // A schema refused the draft before it was sent. Its own words are about types.
  if (error instanceof Error && error.name === "ZodError")
    return "Check what you entered and try again.";
  if (error instanceof ApiClientError && error.status < 500 && error.code !== "http_error")
    return error.message || "Try again in a moment.";
  return "Try again in a moment.";
}

/** The same for work that throws its own sentences, such as asking iOS for permission. */
export function ownReason(error: unknown): string {
  const foreign = error instanceof TypeError || error instanceof ApiClientError;
  return !foreign && error instanceof Error && error.message ? error.message : plainReason(error);
}
