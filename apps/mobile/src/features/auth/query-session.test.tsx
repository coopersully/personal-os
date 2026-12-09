// @vitest-environment jsdom

import { ApiClientError } from "@personal-os/api-client";
import {
  MAIL_MESSAGE_RESOURCE,
  scopedQueryKey,
  scopedQueryOptions,
} from "@personal-os/client-features/query";
import type { ClientSessionScope } from "@personal-os/client-features/session";
import { QueryClient } from "@tanstack/react-query";
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createMobileQueryClient } from "../tasks/data";
import {
  bindQueryClientSession,
  queryClientSession,
  reportAuthState,
  useQueryClientSession,
} from "./query-session";
import type { SessionState } from "./session";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
// Use the same React peer as the DOM renderer; this is the real QueryClient implementation.
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});
const h = vi.hoisted(() => ({
  state: undefined as SessionState | undefined,
  error: vi.fn(),
}));
vi.mock("./context", () => ({ useAuth: () => ({ state: h.state }) }));
vi.mock("./origin", () => ({ mobileApiOrigin: "https://api-a.example.test" }));
vi.mock("sonner-native", () => ({ toast: h }));

const originA = "https://api-a.example.test";
const originB = "https://api-b.example.test";
const signedIn = (id: string) => ({ status: "signedIn", user: { id } }) as SessionState;
const signedOut = { status: "signedOut", user: null } as SessionState;

afterEach(() => {
  cleanup();
  h.state = undefined;
});

function lateRead(client: QueryClient, scope: ClientSessionScope) {
  let release: (value: string) => void = () => {};
  const session = queryClientSession(client);
  if (!session) throw new Error("missing session");
  const options = scopedQueryOptions({
    root: "mail",
    kind: "messages",
    parts: ["thread-1"],
    scope,
    currentScope: session.current,
    policy: MAIL_MESSAGE_RESOURCE,
    read: () => new Promise<string>((resolve) => (release = resolve)),
  });
  const settled = client.fetchQuery(options).then(
    () => "stored",
    () => "refused",
  );
  return { release: (value: string) => release(value), settled };
}

const cachedMessages = (client: QueryClient) =>
  client
    .getQueryCache()
    .findAll({ queryKey: ["mail", "messages"] })
    .map((query) => query.state.data)
    .filter((data) => data !== undefined);

describe("Expo query session", () => {
  it("keeps late responses of a signed-out account or old server out of the next cache", async () => {
    const client = new QueryClient();
    const session = bindQueryClientSession(client);
    expect(bindQueryClientSession(client)).toBe(session);

    reportAuthState(session, signedIn("user-1"), originA);
    const a1 = { accountId: "user-1", origin: originA };
    const first = lateRead(client, a1);
    reportAuthState(session, signedOut, originA);
    reportAuthState(session, signedIn("user-2"), originA);
    first.release("user one's message body");
    await expect(first.settled).resolves.toBe("refused");
    expect(cachedMessages(client)).toEqual([]);

    const a2 = { accountId: "user-2", origin: originA };
    const second = lateRead(client, a2);
    reportAuthState(session, signedIn("user-2"), originB);
    expect(session.state()).toMatchObject({ status: "active", scope: { origin: originB } });
    second.release("server A message body");
    await expect(second.settled).resolves.toBe("refused");
    expect(cachedMessages(client)).toEqual([]);
    expect(
      client.getQueryData(
        scopedQueryKey("mail", "messages", { ...a2, origin: originB }, "thread-1"),
      ),
    ).toBeUndefined();
  });

  it("keeps the scope while a restore is checking or the server is unavailable", () => {
    const session = bindQueryClientSession(new QueryClient());
    reportAuthState(session, signedIn("user-1"), originA);
    reportAuthState(session, { status: "checking", user: null }, originA);
    reportAuthState(session, { status: "unavailable", user: null }, originA);
    reportAuthState(session, undefined, originA);
    reportAuthState(session, { status: "signedIn", user: { id: "" } } as SessionState, originA);
    expect(session.current()).toEqual({ accountId: "user-1", origin: originA });
  });

  it("follows the auth provider and ends the account's scope when its provider unmounts", () => {
    const client = new QueryClient();
    h.state = signedIn("user-1");
    const { result, rerender, unmount } = renderHook(() => useQueryClientSession(client));
    expect(result.current.current()).toEqual({ accountId: "user-1", origin: originA });
    h.state = signedIn("user-2");
    rerender();
    expect(result.current.current()).toEqual({ accountId: "user-2", origin: originA });
    unmount();
    expect(result.current.state()).toMatchObject({ status: "ended", reason: "signed_out" });
  });

  it("ends the scope once when the Expo client sees an authoritative rejection", async () => {
    const client = createMobileQueryClient();
    const session = queryClientSession(client);
    session?.confirm({ accountId: "user-1", origin: originA });
    const denied = () =>
      Promise.reject(
        new ApiClientError({ code: "unauthorized", message: "Sign in.", status: 401 }),
      );
    await client.fetchQuery({ queryKey: ["tasks", "lists"], queryFn: denied }).catch(() => {});
    await client.fetchQuery({ queryKey: ["mail", "lists"], queryFn: denied }).catch(() => {});
    expect(session?.state()).toMatchObject({ status: "ended", reason: "rejected" });
    const forbidden = createMobileQueryClient();
    queryClientSession(forbidden)?.confirm({ accountId: "user-1", origin: originA });
    await forbidden
      .fetchQuery({
        queryKey: ["tasks", "lists"],
        queryFn: () =>
          Promise.reject(new ApiClientError({ code: "forbidden", message: "No.", status: 403 })),
      })
      .catch(() => {});
    expect(queryClientSession(forbidden)?.state().status).toBe("active");
  });
});
