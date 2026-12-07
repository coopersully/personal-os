// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import {
  MAIL_MESSAGE_RESOURCE,
  scopedQueryKey,
  scopedQueryOptions,
} from "@personal-os/client-features/query";
import {
  ClientScopeChangedError,
  type ClientSessionScope,
  readAuthenticatedScope,
} from "@personal-os/client-features/session";
import {
  browserCookieJarFetch,
  createAuthenticatedReadFixture,
} from "@personal-os/client-features/session/testing";
import { taskQueryScope } from "@personal-os/client-features/tasks";
import { isCancelledError } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiTransport } from "./api.js";
import { currentApiOrigin } from "./api-origin.js";
import { resetDesktopConnection } from "./features/desktop/bridge.js";
import { resetDesktopSession } from "./features/desktop/session.js";
import { readTaskQueryScope } from "./features/tasks/task-query.js";
import { appClientSession, createAppQueryClient } from "./lib/query-client.js";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const originA = "https://api-a.example.test";
const originB = "https://api-b.example.test";
const people = {
  one: { id: "user-1", email: "one@example.test", displayName: "One" },
  two: { id: "user-2", email: "two@example.test", displayName: "Two" },
};

afterEach(() => {
  Reflect.deleteProperty(window, "__TAURI_INTERNALS__");
  resetDesktopConnection();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** A mail message read for `scope` whose response the test releases later. */
function lateMessageRead(
  client: ReturnType<typeof createAppQueryClient>,
  scope: ClientSessionScope,
) {
  const response = deferred<string>();
  const session = appClientSession(client);
  if (!session) throw new Error("missing session");
  const options = scopedQueryOptions({
    root: "mail",
    kind: "messages",
    parts: ["thread-1"],
    scope,
    currentScope: session.current,
    policy: MAIL_MESSAGE_RESOURCE,
    read: () => response.promise,
  });
  const settled = client.fetchQuery(options).then(
    () => "stored",
    (error: unknown) => error,
  );
  return { response, settled, key: options.queryKey };
}

const allMessageData = (client: ReturnType<typeof createAppQueryClient>) =>
  client
    .getQueryCache()
    .findAll({ queryKey: ["mail", "messages"] })
    .map((query) => query.state.data)
    .filter((data) => data !== undefined);

describe("web session scope across two accounts and two servers", () => {
  it("keeps a response that returns after logout out of the next account's cache", async () => {
    let origin = originA;
    const client = createAppQueryClient({}, { origin: () => origin });
    const session = appClientSession(client);
    client.setQueryData(["me"], people.one);
    const a1 = { accountId: "user-1", origin: originA };
    expect(session?.current()).toEqual(a1);
    expect(readTaskQueryScope(client)).toEqual(a1);

    const first = lateMessageRead(client, a1);
    // Logout clears the cache; the next person signs in on the same server.
    client.clear();
    expect(session?.state()).toMatchObject({ status: "ended", reason: "signed_out" });
    client.setQueryData(["me"], people.two);
    const a2 = { accountId: "user-2", origin: originA };
    expect(session?.current()).toEqual(a2);
    first.response.resolve("user one's message body");
    await expect(first.settled).resolves.not.toBe("stored");
    expect(allMessageData(client)).toEqual([]);

    // The same person on another server is a different scope.
    const second = lateMessageRead(client, a2);
    origin = originB;
    await resetDesktopSession(client, "origin_changed");
    expect(session?.state()).toMatchObject({ status: "ended", reason: "origin_changed" });
    expect(readTaskQueryScope(client)).toBeNull();
    client.setQueryData(["me"], people.two);
    const b2 = { accountId: "user-2", origin: originB };
    expect(session?.current()).toEqual(b2);
    second.response.resolve("user two's server A message body");
    await expect(second.settled).resolves.not.toBe("stored");
    expect(allMessageData(client)).toEqual([]);
    expect(client.getQueryData(scopedQueryKey("mail", "messages", b2, "thread-1"))).toBeUndefined();
  });

  it("cancels the replaced account's in-flight read when another account signs in", async () => {
    const client = createAppQueryClient({}, { origin: () => originA });
    client.setQueryData(["me"], people.one);
    const a1 = { accountId: "user-1", origin: originA };
    const late = lateMessageRead(client, a1);
    client.setQueryData(["me"], people.two);
    expect(appClientSession(client)?.state()).toMatchObject({ status: "active" });
    late.response.resolve("user one's message body");
    const outcome = await late.settled;
    expect(outcome === "stored").toBe(false);
    expect(outcome instanceof ClientScopeChangedError || isCancelledError(outcome)).toBe(true);
    expect(allMessageData(client)).toEqual([]);
  });

  it("ends a rejected session once, whatever else is denied after it", async () => {
    const client = createAppQueryClient({}, { origin: () => originA });
    const session = appClientSession(client);
    const ended = vi.fn();
    session?.subscribe(ended);
    client.setQueryData(["me"], people.one);
    const denied = () =>
      Promise.reject(
        new ApiClientError({ code: "unauthorized", message: "Sign in.", status: 401 }),
      );
    await client.fetchQuery({ queryKey: ["tasks", "lists"], queryFn: denied }).catch(() => {});
    await client.fetchQuery({ queryKey: ["mail", "lists"], queryFn: denied }).catch(() => {});
    await resetDesktopSession(client, "rejected");
    expect(session?.state()).toMatchObject({ status: "ended", reason: "rejected" });
    expect(ended.mock.calls.map(([state]) => state.status)).toEqual(["active", "ended"]);
  });

  it("ends a session for a desktop sign-out and without an origin", async () => {
    const client = createAppQueryClient({}, { origin: () => originA });
    client.setQueryData(["me"], people.one);
    await resetDesktopSession(client);
    expect(appClientSession(client)?.state()).toMatchObject({ reason: "signed_out" });
    const unscoped = createAppQueryClient();
    unscoped.setQueryData(["me"], people.one);
    expect(appClientSession(unscoped)?.current()).toBeNull();
  });

  it("falls back to the confirmed user for clients without a shared session", async () => {
    const { QueryClient } = await import("@tanstack/react-query");
    const plain = new QueryClient();
    plain.setQueryData(["me"], people.one);
    expect(readTaskQueryScope(plain)).toEqual(
      taskQueryScope({ accountId: "user-1", origin: currentApiOrigin() }),
    );
  });
});

describe("web transports complete the shared authenticated read", () => {
  it("reads through the browser cookie without exposing a token", async () => {
    const fixture = createAuthenticatedReadFixture({
      origin: currentApiOrigin(),
      sessions: { "cookie-1": people.one },
    });
    vi.stubGlobal("fetch", browserCookieJarFetch(fixture, "cookie-1"));
    const transport = apiTransport();
    expect(transport.kind).toBe("browser-cookie");
    await expect(readAuthenticatedScope(transport)).resolves.toEqual({
      accountId: "user-1",
      origin: currentApiOrigin(),
    });
    expect(fixture.requests).toEqual([{ carrier: "cookie", path: "/v1/me" }]);
  });

  it("reads through the Mac bridge, which attaches Keychain credentials natively", async () => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {} });
    const fixture = createAuthenticatedReadFixture({
      origin: originB,
      sessions: { "keychain-2": people.two },
    });
    const direct = vi.fn();
    vi.stubGlobal("fetch", direct);
    vi.mocked(invoke).mockImplementation(async (command, payload) => {
      if (command === "desktop_settings") return { settings: { serverUrl: `${originB}/` } };
      const { request } = payload as {
        request: { serverUrl: string; path: string; method: string };
      };
      // Stands in for the Rust host: it owns the Keychain session the renderer never sees.
      const response = await fixture.handle(new URL(request.path, request.serverUrl), {
        method: request.method,
        headers: { authorization: "Session keychain-2" },
      });
      return { status: response.status, body: await response.text() };
    });
    const transport = apiTransport();
    expect(transport.kind).toBe("desktop-bridge");
    const scope = await readAuthenticatedScope(transport);
    expect(scope).toEqual({ accountId: "user-2", origin: originB });
    // The renderer now scopes by the server the native host selected.
    expect(currentApiOrigin()).toBe(originB);
    expect(direct).not.toHaveBeenCalled();
    resetDesktopConnection();
    expect(currentApiOrigin()).not.toBe(originB);
  });
});
