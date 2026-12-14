import { describe, expect, it, vi } from "vitest";
import { AppError } from "../errors.js";
import { workspaceSetUpSignal } from "./today-setup.js";

const userId = "00000000-0000-4000-8000-000000000980";

function clock() {
  let now = 1_000;
  return () => (now += 25);
}

describe("workspaceSetUpSignal", () => {
  it("passes the glance's answer through", async () => {
    const log = vi.fn();
    const check = vi.fn(async () => true);
    await expect(workspaceSetUpSignal(check, log)(userId, "request-1")).resolves.toBe(true);
    expect(check).toHaveBeenCalledExactlyOnceWith(userId);
    expect(log).not.toHaveBeenCalled();
  });

  it("reports a failed check as unknown, never set up, and logs its code", async () => {
    const log = vi.fn();
    const signal = workspaceSetUpSignal(
      async () => {
        throw new AppError("service_unavailable", "Mail is unavailable.");
      },
      log,
      clock(),
    );
    await expect(signal(userId, "request-2")).resolves.toBeNull();
    expect(log).toHaveBeenCalledExactlyOnceWith({
      durationMs: 25,
      errorCode: "service_unavailable",
      errorName: "AppError",
      event: "today_setup_signal_failed",
      method: "GET",
      path: "/v1/today/setup",
      requestId: "request-2",
      status: 503,
    });
  });

  it("names a thrown non-error as unknown and keeps the user id out of the log", async () => {
    const log = vi.fn();
    const signal = workspaceSetUpSignal(async () => {
      throw "timeout";
    }, log);
    await expect(signal(userId, "request-3")).resolves.toBeNull();
    const entry = log.mock.calls[0]?.[0];
    expect(entry).toMatchObject({ errorName: "UnknownError", requestId: "request-3" });
    expect(entry).not.toHaveProperty("errorCode");
    expect(JSON.stringify(entry)).not.toContain(userId);
  });

  it("logs the write request that reread the setup", async () => {
    const log = vi.fn();
    const signal = workspaceSetUpSignal(async () => {
      throw new Error("down");
    }, log);
    await signal(userId, "request-5", { method: "PATCH", path: "/v1/today/morning-briefing" });
    expect(log.mock.calls[0]?.[0]).toMatchObject({
      method: "PATCH",
      path: "/v1/today/morning-briefing",
    });
  });

  it("still answers unknown when no log is wired", async () => {
    const signal = workspaceSetUpSignal(async () => {
      throw new Error("down");
    });
    await expect(signal(userId, "request-4")).resolves.toBeNull();
  });
});
