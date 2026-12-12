import { ApiClientError } from "@personal-os/api-client";
import { describe, expect, it, vi } from "vitest";
import {
  CLIENT_TRANSPORT_KINDS,
  ClientScopeChangedError,
  type ClientTransport,
  clientSessionScope,
  createClientSessionController,
  createTransportApiClient,
  initialClientSessionState,
  isClientSessionScope,
  readAuthenticatedScope,
  reduceClientSession,
  sameClientSessionScope,
} from "./index.js";
import { browserCookieJarFetch, createAuthenticatedReadFixture } from "./testing.js";

const originA = "https://api-a.example.test";
const originB = "https://api-b.example.test";
const a1 = { accountId: "user-1", origin: originA };
const a2 = { accountId: "user-2", origin: originA };
const b1 = { accountId: "user-1", origin: originB };

describe("session scope", () => {
  it("needs both an account and a server, and normalizes the origin", () => {
    expect(clientSessionScope({ accountId: null, origin: originA })).toBeNull();
    expect(clientSessionScope({ accountId: "user-1", origin: undefined })).toBeNull();
    expect(clientSessionScope({ accountId: "user-1", origin: `${originA}/v1/` })).toEqual(a1);
    expect(sameClientSessionScope(a1, { ...a1 })).toBe(true);
    expect(sameClientSessionScope(a1, a2)).toBe(false);
    expect(sameClientSessionScope(a1, b1)).toBe(false);
    expect(sameClientSessionScope(null, a1)).toBe(false);
  });

  it("recognizes only the exact scope shape stored in keys", () => {
    expect(isClientSessionScope(a1)).toBe(true);
    expect(isClientSessionScope({ ...a1, extra: 1 })).toBe(false);
    expect(isClientSessionScope([a1])).toBe(false);
    expect(isClientSessionScope(null)).toBe(false);
    expect(isClientSessionScope({ accountId: 1, origin: originA })).toBe(false);
    expect(new ClientScopeChangedError().name).toBe("ClientScopeChangedError");
  });
});

describe("session lifecycle", () => {
  it("ends a rejected session exactly once and keeps it terminal", () => {
    const ended = vi.fn();
    const listener = vi.fn();
    const session = createClientSessionController({ onScopeEnded: ended });
    const unsubscribe = session.subscribe(listener);
    expect(session.current()).toBeNull();
    expect(session.confirm(a1)).toBe(true);
    expect(session.current()).toEqual(a1);
    const activeGeneration = session.generation();

    expect(session.reject()).toBe(true);
    expect(session.reject()).toBe(false);
    expect(session.signOut()).toBe(false);
    expect(session.changeOrigin(originB)).toBe(false);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledWith({
      scope: a1,
      reason: "rejected",
      generation: activeGeneration + 1,
    });
    expect(session.state()).toEqual({
      status: "ended",
      reason: "rejected",
      scope: a1,
      generation: activeGeneration + 1,
    });
    expect(session.current()).toBeNull();

    // An identity read issued before the rejection cannot revive the session.
    expect(session.confirm(a1, { generation: activeGeneration })).toBe(false);
    expect(session.current()).toBeNull();
    // Fresh credentials start the next generation.
    expect(session.confirm(a1)).toBe(true);
    expect(session.generation()).toBe(activeGeneration + 2);
    unsubscribe();
    session.signOut();
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("names why a scope ended when the account or server is replaced", () => {
    const ended = vi.fn();
    const session = createClientSessionController({ onScopeEnded: ended });
    session.confirm(a1);
    expect(session.confirm({ ...a1 })).toBe(false);
    session.confirm(a2);
    expect(ended).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: a1, reason: "account_replaced" }),
    );
    session.confirm(b1);
    expect(ended).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: a2, reason: "origin_changed" }),
    );
    expect(session.changeOrigin(`${originB}/`)).toBe(false);
    expect(session.changeOrigin(originA)).toBe(true);
    expect(ended).toHaveBeenLastCalledWith(
      expect.objectContaining({ scope: b1, reason: "origin_changed" }),
    );
    expect(session.signOut()).toBe(false);
    expect(ended).toHaveBeenCalledTimes(3);
  });

  it("ends a pending session without reporting a scope", () => {
    const signedOut = reduceClientSession(initialClientSessionState, { type: "signedOut" });
    expect(signedOut).toEqual({
      state: { status: "ended", reason: "signed_out", scope: null, generation: 1 },
      ended: null,
    });
    const rejected = reduceClientSession(initialClientSessionState, { type: "rejected" });
    expect(rejected.state).toMatchObject({ status: "ended", reason: "rejected" });
    expect(
      reduceClientSession(initialClientSessionState, { type: "originChanged", origin: originB })
        .state,
    ).toBe(initialClientSessionState);
    expect(
      reduceClientSession(initialClientSessionState, {
        type: "confirmed",
        scope: { accountId: "", origin: originA },
      }).state,
    ).toBe(initialClientSessionState);
  });

  it("works without an ended-scope callback", () => {
    const session = createClientSessionController();
    session.confirm(a1);
    expect(session.signOut()).toBe(true);
  });
});

describe("transport injection", () => {
  const fixture = () =>
    createAuthenticatedReadFixture({
      origin: originA,
      sessions: {
        "cookie-1": { id: "user-1", email: "one@example.test", displayName: "One" },
        "keychain-2": { id: "user-2", email: "two@example.test", displayName: "Two" },
      },
    });

  it("completes the same authenticated read through each credential carrier", async () => {
    const server = fixture();
    const transports: ClientTransport[] = [
      { kind: "browser-cookie", origin: originA, fetch: browserCookieJarFetch(server, "cookie-1") },
      {
        kind: "secure-session",
        origin: originA,
        fetch: (input, init) => {
          const headers = new Headers(init?.headers);
          headers.set("authorization", "Session keychain-2");
          return server.handle(input, { ...init, headers, credentials: "omit" });
        },
      },
      {
        kind: "desktop-bridge",
        origin: originA,
        // The bridge host attaches credentials natively; the renderer request has none.
        fetch: async (input, init) => {
          const renderer = new Request(input, init);
          expect(renderer.headers.get("authorization")).toBeNull();
          return server.handle(renderer.url, { headers: { authorization: "Session cookie-1" } });
        },
      },
    ];
    expect(transports.map(({ kind }) => kind)).toEqual([...CLIENT_TRANSPORT_KINDS]);
    await expect(Promise.all(transports.map(readAuthenticatedScope))).resolves.toEqual([
      a1,
      a2,
      a1,
    ]);
    expect(server.requests.map(({ carrier }) => carrier)).toEqual([
      "cookie",
      "session-header",
      "session-header",
    ]);
  });

  it("surfaces a rejection unchanged and refuses another server", async () => {
    const server = fixture();
    server.revoke("cookie-1");
    const transport: ClientTransport = {
      kind: "browser-cookie",
      origin: originA,
      fetch: browserCookieJarFetch(server, "cookie-1"),
    };
    const rejection = await readAuthenticatedScope(transport).catch((error: unknown) => error);
    expect(rejection).toBeInstanceOf(ApiClientError);
    expect((rejection as ApiClientError).status).toBe(401);
    await expect(
      createTransportApiClient({ ...transport, origin: originB }).getMe(),
    ).rejects.toThrow("No fixture server");
    const anonymous = browserCookieJarFetch(server, "cookie-1");
    const response = await anonymous(`${originA}/v1/me`, { credentials: "omit" });
    expect(response.status).toBe(401);
    expect(server.requests.at(-1)?.carrier).toBe("none");
  });

  it("answers unknown authenticated paths with not found", async () => {
    const server = fixture();
    const response = await server.handle(`${originA}/v1/nothing`, {
      headers: { authorization: "Session keychain-2" },
    });
    expect(response.status).toBe(404);
  });

  it("rejects an account without an identifier", async () => {
    const transport: ClientTransport = {
      kind: "browser-cookie",
      origin: originA,
      fetch: async () => new Response(JSON.stringify({ user: { id: "" } }), { status: 200 }),
    };
    await expect(readAuthenticatedScope(transport)).rejects.toThrow("without an identifier");
  });
});
