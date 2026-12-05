/**
 * Asks the API whether the browser holds a session, without loading the full typed client.
 * The public landing entry uses it to decide whether the signed-in application is needed.
 * Any failure, including a network error, answers false.
 */
export async function hasSession(baseUrl: string, request: typeof fetch = globalThis.fetch) {
  try {
    const response = await request(`${baseUrl}/v1/me`, { credentials: "include" });
    return response.ok;
  } catch {
    return false;
  }
}
