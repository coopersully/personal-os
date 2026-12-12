import type { User } from "@personal-os/domain";

/*
 * Test-only fixture: one API server that answers the authenticated identity read the
 * way the real API does for each credential carrier. Every platform transport test
 * points its injected fake at the same fixture, so the browser cookie, iPhone secure
 * session and Mac bridge prove the same authenticated read. Not for production code.
 */

export const FIXTURE_SESSION_COOKIE = "nohmi_session";

export type AuthenticatedReadFixture = ReturnType<typeof createAuthenticatedReadFixture>;

export function createAuthenticatedReadFixture(options: {
  origin: string;
  /** Session token → the account it authenticates. */
  sessions: Record<string, Pick<User, "id" | "email" | "displayName">>;
}) {
  const origin = new URL(options.origin).origin;
  const sessions = new Map(Object.entries(options.sessions));
  const requests: { carrier: "cookie" | "session-header" | "none"; path: string }[] = [];
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const credential = (request: Request) => {
    const authorization = request.headers.get("authorization");
    if (authorization?.startsWith("Session "))
      return { carrier: "session-header" as const, token: authorization.slice(8) };
    const cookie = request.headers
      .get("cookie")
      ?.split(";")
      .map((part) => part.trim().split("="))
      .find(([name]) => name === FIXTURE_SESSION_COOKIE)?.[1];
    if (cookie) return { carrier: "cookie" as const, token: cookie };
    return { carrier: "none" as const, token: null };
  };
  const handle = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== origin) throw new TypeError(`No fixture server at ${url.origin}.`);
    const { carrier, token } = credential(request);
    requests.push({ carrier, path: url.pathname });
    const user = token ? sessions.get(token) : undefined;
    if (!user) return json(401, { error: { code: "unauthorized", message: "Sign in." } });
    if (url.pathname === "/v1/me") return json(200, { user });
    return json(404, { error: { code: "not_found", message: "Not found." } });
  };
  return {
    origin,
    handle,
    requests,
    revoke: (token: string) => sessions.delete(token),
  };
}

/**
 * Emulates a browser fetch holding an HttpOnly cookie for the fixture origin: the
 * cookie is attached only when the request opts into credentials, as a page cannot
 * read or set it directly.
 */
export function browserCookieJarFetch(
  fixture: AuthenticatedReadFixture,
  cookieToken: string,
): typeof globalThis.fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const headers = new Headers(request.headers);
    if (init?.credentials === "include" && new URL(request.url).origin === fixture.origin) {
      headers.set("cookie", `${FIXTURE_SESSION_COOKIE}=${cookieToken}`);
    }
    return fixture.handle(request.url, { method: request.method, headers });
  };
}
