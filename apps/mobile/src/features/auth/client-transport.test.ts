import { readAuthenticatedScope } from "@personal-os/client-features/session";
import {
  browserCookieJarFetch,
  createAuthenticatedReadFixture,
} from "@personal-os/client-features/session/testing";
import type { User } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import { createRendererSession } from "./renderer-session";
import { createSession } from "./session";

const origin = "https://api.example.test";
const people = {
  one: { id: "user-1", email: "one@example.test", displayName: "One" },
  two: { id: "user-2", email: "two@example.test", displayName: "Two" },
};

function iphone(saved: string | null) {
  const fixture = createAuthenticatedReadFixture({
    origin,
    sessions: { "keychain-2": people.two },
  });
  const sent: RequestInit[] = [];
  const session = createSession({
    origin,
    storage: { read: async () => saved, write: vi.fn(async () => {}) },
    fetch: (input, init) => {
      sent.push(init ?? {});
      return fixture.handle(input, init);
    },
    onChange: () => {},
  });
  return { fixture, session, sent };
}

describe("iPhone secure-session transport", () => {
  it("completes the shared authenticated read with the Keychain session and no cookie", async () => {
    const { fixture, session, sent } = iphone("keychain-2");
    expect(() => session.transport()).toThrow("Sign in to continue.");
    await session.restore();
    const transport = session.transport();
    expect(transport.kind).toBe("secure-session");
    await expect(readAuthenticatedScope(transport)).resolves.toEqual({
      accountId: "user-2",
      origin,
    });
    expect(fixture.requests.at(-1)).toEqual({ carrier: "session-header", path: "/v1/me" });
    expect(sent.at(-1)).toMatchObject({ credentials: "omit", redirect: "error" });
  });

  it("refuses to answer once the session is replaced or rejected", async () => {
    const { fixture, session } = iphone("keychain-2");
    await session.restore();
    const transport = session.transport();
    fixture.revoke("keychain-2");
    await expect(readAuthenticatedScope(transport)).rejects.toMatchObject({ status: 401 });
    await expect(readAuthenticatedScope(transport)).rejects.toThrow("Your session changed");
  });
});

describe("Expo renderer transport inside a host", () => {
  it("completes the same read through the host's cookie transport", async () => {
    const fixture = createAuthenticatedReadFixture({
      origin,
      sessions: { "cookie-1": people.one },
    });
    const renderer = createRendererSession(
      { origin, fetch: browserCookieJarFetch(fixture, "cookie-1") },
      people.one as User,
      vi.fn(),
    );
    const transport = renderer.session.transport();
    expect(transport.kind).toBe("browser-cookie");
    await expect(readAuthenticatedScope(transport)).resolves.toEqual({
      accountId: "user-1",
      origin,
    });
    expect(fixture.requests).toEqual([{ carrier: "cookie", path: "/v1/me" }]);
  });

  it("keeps the Mac bridge kind and stops answering after the renderer closes", async () => {
    const fixture = createAuthenticatedReadFixture({
      origin,
      sessions: { "keychain-1": people.one },
    });
    const reload = vi.fn();
    const renderer = createRendererSession(
      {
        kind: "desktop-bridge",
        origin,
        // The native host attaches Keychain credentials; the renderer request has none.
        fetch: (input) =>
          fixture.handle(input, { headers: { authorization: "Session keychain-1" } }),
      },
      people.one as User,
      reload,
    );
    const transport = renderer.session.transport();
    expect(transport.kind).toBe("desktop-bridge");
    await expect(readAuthenticatedScope(transport)).resolves.toEqual({
      accountId: "user-1",
      origin,
    });
    renderer.close();
    await expect(readAuthenticatedScope(transport)).rejects.toThrow("Your session changed");
  });
});
