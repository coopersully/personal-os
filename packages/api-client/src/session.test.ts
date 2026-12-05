import { describe, expect, it, vi } from "vitest";
import { hasSession } from "./session.js";

describe("session probe", () => {
  it("treats only a confirmed session as signed in", async () => {
    const ok = vi.fn(async () => new Response("{}", { status: 200 }));
    await expect(hasSession("https://api.example", ok)).resolves.toBe(true);
    expect(ok).toHaveBeenCalledWith("https://api.example/v1/me", { credentials: "include" });
    await expect(hasSession("", async () => new Response("{}", { status: 401 }))).resolves.toBe(
      false,
    );
    await expect(
      hasSession("", async () => {
        throw new TypeError("offline");
      }),
    ).resolves.toBe(false);
  });
});
