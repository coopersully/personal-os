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
