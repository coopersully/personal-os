import type { User } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import type { SessionState } from "../auth/session";
import { browserApiOrigin, createBrowserSession } from "./browser-session";

const origin = "https://nohmi.test";
const account = { id: "owner", theme: "system" } as User;
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

function harness(
  routes: Record<string, () => Response | Promise<Response>>,
  kind: "browser-cookie" | "desktop-bridge" = "browser-cookie",
) {
  const states: SessionState[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input : input.url,
    );
    const route = routes[url.pathname];
    if (!route) throw new Error(`Unexpected request ${url.pathname}`);
    return route();
  });
  const session = createBrowserSession({ origin, fetch, kind, onChange: (s) => states.push(s) });
  return { session, states, fetch };
}

describe("browserApiOrigin", () => {
  it("uses the configured base or, when proxied, the page's origin", () => {
    expect(browserApiOrigin("https://api.example.test/", "https://app.example.test")).toBe(
      "https://api.example.test",
    );
    expect(browserApiOrigin("", "https://app.example.test")).toBe("https://app.example.test");
    expect(browserApiOrigin("/", "https://app.example.test/today")).toBe(
      "https://app.example.test",
    );
  });
});

describe("createBrowserSession", () => {
  it("restores a cookie session, signs out on 401 and reports an outage as unavailable", async () => {
    let me = () => json(200, { user: account });
    const { session, states } = harness({ "/v1/me": () => me() });
    expect(() => session.api()).toThrow("Sign in to continue.");
    await session.restore();
    expect(states.map((state) => state.status)).toEqual(["checking", "signedIn"]);
    expect(session.transport()).toMatchObject({ kind: "browser-cookie", origin });
    me = () => json(401, { error: { code: "unauthorized", message: "No" } });
    await session.restore();
    expect(states.at(-1)).toEqual({ status: "signedOut", user: null });
    me = () => json(503, { error: { code: "unavailable", message: "Down" } });
    await expect(session.restore()).rejects.toThrow();
    expect(states.at(-1)).toEqual({ status: "unavailable", user: null });
  });

  it("revalidates silently, throwing on an outage without leaving the account", async () => {
    let me = () => json(200, { user: account });
    const { session, states } = harness({ "/v1/me": () => me() });
    await session.revalidate();
    expect(states).toEqual([]);
    await session.restore();
    me = () => json(503, { error: { code: "unavailable", message: "Down" } });
    await expect(session.revalidate()).rejects.toThrow();
    expect(states.at(-1)?.status).toBe("signedIn");
    me = () => json(401, { error: { code: "unauthorized", message: "No" } });
    await session.revalidate();
    expect(states.at(-1)?.status).toBe("signedOut");
  });

  it("ends the session when an owned request is rejected, and refuses requests from an older epoch", async () => {
    let tasks = () => json(401, { error: { code: "unauthorized", message: "No" } });
    const { session, states } = harness({
      "/v1/me": () => json(200, { user: account }),
      "/v1/auth/logout": () => json(204),
      "/v1/tasks": () => tasks(),
    });
    await session.restore();
    const stale = session.transport();
    const epoch = session.epoch();
    await stale.fetch(`${origin}/v1/tasks`);
    expect(states.at(-1)?.status).toBe("signedOut");
    expect(session.epoch()).toBe(epoch + 1);
    await session.restore();
    tasks = () => json(200, []);
    await expect(stale.fetch(`${origin}/v1/tasks`)).rejects.toThrow("Your session changed");
    await expect(session.transport().fetch(`${origin}/v1/tasks`)).resolves.toHaveProperty(
      "status",
      200,
    );
  });

  it("signs in, accepts only its own account updates, signs out and tolerates an already ended session", async () => {
    let logout = () => json(204);
    const { session, states } = harness({
      "/v1/auth/login": () => json(200, { sessionToken: "cookie-only", user: account }),
      "/v1/auth/logout": () => logout(),
      "/v1/auth/recovery": () => json(204),
    });
    await session.login({ email: "person@example.test", password: "secret" });
    expect(states.at(-1)).toEqual({ status: "signedIn", user: account });
    const renamed = { ...account, displayName: "Renamed" } as User;
    expect(session.acceptUserUpdate(renamed, session.epoch() - 1)).toBe(false);
    expect(session.acceptUserUpdate(renamed, session.epoch())).toBe(true);
    expect(states.at(-1)).toEqual({ status: "signedIn", user: renamed });
    await session.logout();
    expect(states.at(-1)?.status).toBe("signedOut");
    expect(session.acceptUserUpdate(renamed, session.epoch())).toBe(false);
    logout = () => json(401, { error: { code: "unauthorized", message: "No" } });
    await session.logout();
    logout = () => json(500, { error: { code: "internal", message: "Down" } });
    await expect(session.logout()).rejects.toThrow();
    await session.recover("person@example.test");
  });

  it("forgets a deleted account, even when the Mac app cannot sign out", async () => {
    const browser = harness({ "/v1/me": () => json(200, { user: account }) });
    await browser.session.restore();
    await browser.session.accountDeleted();
    expect(browser.states.at(-1)?.status).toBe("signedOut");
    expect(browser.fetch).toHaveBeenCalledOnce();

    let me = () => json(200, { user: account });
    const mac = harness(
      {
        "/v1/me": () => me(),
        "/v1/auth/logout": () => Promise.reject(new Error("Ritual changes are waiting to sync.")),
      },
      "desktop-bridge",
    );
    await mac.session.restore();
    me = () => json(401, { error: { code: "unauthorized", message: "No" } });
    await mac.session.accountDeleted();
    expect(mac.states.at(-1)?.status).toBe("signedOut");
    // The refused read is what makes the native host drop its own copy of the session.
    expect(String(mac.fetch.mock.calls.at(-1)?.[0])).toBe(`${origin}/v1/me`);
  });

  it("checks an invitation without signing in and registers as the new account", async () => {
    const waitlist = { email: "sam@example.test", displayName: "Sam Rivera" };
    let answer: unknown = { valid: true, waitlist };
    const { session, states, fetch } = harness({
      "/v1/auth/invitations/validate": () => json(200, answer),
      "/v1/auth/invitations/phone": () => json(200, { challenge: "opaque" }),
      "/v1/auth/register": () => json(201, { sessionToken: "cookie-only", user: account }),
    });
    await expect(session.invitationDetails("ABCD1234")).resolves.toEqual({ valid: true, waitlist });
    answer = { valid: false };
    await expect(session.invitationDetails("ABCD1234")).resolves.toEqual({ valid: false });
    await expect(session.verifyInvitationPhone("ABCD1234", "+12025550123")).resolves.toEqual({
      challenge: "opaque",
    });
    expect(JSON.parse(String(fetch.mock.calls.at(-1)?.[1]?.body))).toEqual({
      inviteCode: "ABCD1234",
      phone: "+12025550123",
    });
    expect(states).toEqual([]);
    const epoch = session.epoch();
    await session.register({
      displayName: "Sam Rivera",
      email: "sam@example.test",
      inviteCode: "ABCD1234",
      password: "N3w-password!",
      planningTimezone: "UTC",
    });
    expect(states.at(-1)).toEqual({ status: "signedIn", user: account });
    expect(session.epoch()).toBe(epoch + 1);
    const body = JSON.parse(String(fetch.mock.calls.at(-1)?.[1]?.body));
    expect(body).toMatchObject({ inviteCode: "ABCD1234", displayName: "Sam Rivera" });
  });

  it("confirms an email as its account and ends the session on a password reset", async () => {
    const { session, states } = harness({
      "/v1/auth/email-verification/confirm": () => json(200, { user: account }),
      "/v1/auth/password-reset": () => json(204),
    });
    await session.confirmEmail("verify-token");
    expect(states.at(-1)).toEqual({ status: "signedIn", user: account });
    await session.resetPassword("reset-token", "N3w-password!");
    expect(states.at(-1)?.status).toBe("signedOut");
    await session.resetPassword("reset-token", "N3w-password!");
    expect(states.filter((state) => state.status === "signedOut")).toHaveLength(1);
  });

  it("invalidates saved Undo clients when a cookie changes owner or a new login replaces it", async () => {
    let current = account;
    const { session, fetch } = harness({
      "/v1/me": () => json(200, { user: current }),
      "/v1/auth/login": () => json(200, { user: current, sessionToken: "cookie-only" }),
    });
    await session.restore();
    const first = session.api();
    const epoch = session.epoch();
    await session.revalidate();
    expect(session.epoch()).toBe(epoch);
    current = { ...account, id: "other" };
    await session.revalidate();
    expect(session.epoch()).toBeGreaterThan(epoch);
    expect(session.acceptUserUpdate(account, session.epoch())).toBe(false);
    const second = session.api();
    const next = session.epoch();
    await session.login({ email: "other@example.test", password: "test" });
    expect(session.epoch()).toBeGreaterThan(next);
    const calls = fetch.mock.calls.length;
    for (const stale of [first, second]) {
      await expect(
        stale.updateFinanceTransaction("transaction", {
          notes: null,
          expectedTransactionUpdatedAt: "2026-12-12T10:00:00.000Z",
        }),
      ).rejects.toThrow("session changed");
    }
    expect(fetch).toHaveBeenCalledTimes(calls);
  });

  it("runs one session operation at a time", async () => {
    let release = () => {};
    const { session, fetch } = harness({
      "/v1/me": () =>
        new Promise((resolve) => {
          release = () => resolve(json(200, { user: account }));
        }),
      "/v1/auth/logout": () => json(204),
    });
    const restoring = session.restore();
    await expect(session.logout()).rejects.toThrow("already in progress");
    // A restore asked for meanwhile waits for the current read, then reads again; two such asks
    // share that one read.
    const queued = session.restore();
    expect(session.restore()).toBe(queued);
    release();
    await restoring;
    await vi.waitFor(() =>
      expect(fetch.mock.calls.filter(([url]) => String(url).endsWith("/v1/me"))).toHaveLength(2),
    );
    release();
    await queued;
  });
});
