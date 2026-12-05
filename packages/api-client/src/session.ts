/** What the API said about the browser's session. */
export type SessionAnswer = "present" | "absent" | "unknown";

/**
 * Asks the API whether the browser holds a session, without loading the full typed client.
 * The public landing entry uses it to decide whether the signed-in application is needed.
 * Only an authoritative 401 answers "absent". A server error, a network failure or no answer
 * within the time limit answers "unknown", so a signed-in person is never mistaken for a visitor.
 */
export async function probeSession(
  baseUrl: string,
  request: typeof fetch = globalThis.fetch,
  timeoutMs = 4000,
): Promise<SessionAnswer> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await request(`${baseUrl.replace(/\/+$/, "")}/v1/me`, {
      credentials: "include",
      signal: controller.signal,
    });
    if (response.ok) return "present";
    return response.status === 401 ? "absent" : "unknown";
  } catch {
    return "unknown";
  } finally {
    clearTimeout(timer);
  }
}
