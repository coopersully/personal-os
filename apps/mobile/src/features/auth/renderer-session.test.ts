import type { User } from "@personal-os/domain";
import { expect, it, vi } from "vitest";
import { createRendererSession } from "./renderer-session";

const user = { id: "demo" } as User;

it("uses the current origin's cookie and invalidates the feature instance when the owner changes", async () => {
  const transport = vi.fn(async () => Response.json({ user: { ...user, id: "other" } }));
  const reload = vi.fn();
  const browser = createRendererSession(
    { origin: "http://localhost:5173", fetch: transport },
    user,
    reload,
  );
  await browser.session.revalidate();
  expect(transport).toHaveBeenCalledWith(
    "http://localhost:5173/v1/me",
    expect.objectContaining({
      credentials: "include",
    }),
  );
  expect(reload).toHaveBeenCalledTimes(1);
  await expect(browser.session.api().getMe()).rejects.toThrow("Your session changed");
});

it("discards a late response when the same renderer is closed and reopened", async () => {
  let finish!: (response: Response) => void;
  const send = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
  );
  const browser = createRendererSession({ origin: "http://localhost", fetch: send }, user, vi.fn());
  const loading = browser.session.api().getMe();
  browser.close();
  browser.close();
  browser.open();
  finish(Response.json({ user }));
  await expect(loading).rejects.toThrow("Your session changed");
  expect(browser.session.epoch()).toBe(1);
});

it("allows only the active owner's update and refreshes after cookie sign-in", async () => {
  const send = vi.fn().mockResolvedValue(Response.json({ user, sessionToken: "fixture" }));
  const reload = vi.fn();
  const { session, close } = createRendererSession(
    { origin: "http://localhost", fetch: send },
    user,
    reload,
  );
  expect(session.acceptUserUpdate({ ...user, id: "other" }, 0)).toBe(false);
  expect(session.acceptUserUpdate(user, 1)).toBe(false);
  expect(session.acceptUserUpdate(user, 0)).toBe(true);
  await session.login({ email: "demo@example.test", password: "fixture-password" });
  expect(send).toHaveBeenCalledWith(
    "http://localhost/v1/auth/login",
    expect.objectContaining({ method: "POST" }),
  );
  expect(reload).toHaveBeenCalledTimes(2);
  close();
  expect(session.acceptUserUpdate(user, session.epoch())).toBe(false);
});

it("sends recovery, restores the current user, and closes after logout", async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json({ user }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const reload = vi.fn();
  const { session } = createRendererSession(
    { origin: "http://localhost", fetch: send },
    user,
    reload,
  );
  await session.recover("demo@example.test");
  expect(send).toHaveBeenCalledWith(
    "http://localhost/v1/auth/recovery",
    expect.objectContaining({ body: JSON.stringify({ email: "demo@example.test" }) }),
  );
  await session.restore();
  expect(reload).not.toHaveBeenCalled();
  await session.logout();
  expect(session.epoch()).toBe(1);
  expect(reload).toHaveBeenCalledOnce();
});
it("recognizes a revoked cookie on logout and propagates a server failure", async () => {
  for (const status of [401, 503]) {
    const send = vi.fn().mockResolvedValue(Response.json({ error: "unavailable" }, { status }));
    const reload = vi.fn();
    const { session } = createRendererSession(
      { origin: "http://localhost", fetch: send },
      user,
      reload,
    );
    if (status === 401) {
      await session.logout();
      expect(reload).toHaveBeenCalled();
      expect(session.epoch()).toBe(1);
    } else {
      await expect(session.logout()).rejects.toThrow();
      expect(reload).not.toHaveBeenCalled();
      expect(session.epoch()).toBe(0);
    }
  }
});
