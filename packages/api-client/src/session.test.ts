import { describe, expect, it, vi } from "vitest";
import { probeSession } from "./session.js";

describe("session probe", () => {
  it("reports a confirmed session and strips a trailing slash from the base", async () => {
    const ok = vi.fn(async () => new Response("{}", { status: 200 }));
    await expect(probeSession("https://api.example/", ok)).resolves.toBe("present");
    expect(ok).toHaveBeenCalledWith(
      "https://api.example/v1/me",
      expect.objectContaining({ credentials: "include" }),
    );
    const root = vi.fn(async () => new Response("{}", { status: 200 }));
    await probeSession("/", root);
    expect(root).toHaveBeenCalledWith("/v1/me", expect.anything());
  });

  it("treats only an authoritative 401 as signed out", async () => {
    await expect(probeSession("", async () => new Response("{}", { status: 401 }))).resolves.toBe(
      "absent",
    );
    await expect(probeSession("", async () => new Response("", { status: 503 }))).resolves.toBe(
      "unknown",
    );
    await expect(
      probeSession("", async () => {
        throw new TypeError("offline");
      }),
    ).resolves.toBe("unknown");
  });

  it("gives up on a probe that never answers", async () => {
    vi.useFakeTimers();
    const hanging = (_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    const answer = probeSession("", hanging as typeof fetch, 50);
    await vi.advanceTimersByTimeAsync(50);
    await expect(answer).resolves.toBe("unknown");
    vi.useRealTimers();
  });
});
