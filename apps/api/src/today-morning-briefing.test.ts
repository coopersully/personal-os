import type { TodayGlance } from "@personal-os/domain";
import { describe, expect, it, vi } from "vitest";
import { briefingRead, createTodayBriefingBody } from "./today-morning-briefing.js";

type Service = Parameters<typeof createTodayBriefingBody>[0];

const userId = "00000000-0000-4000-8000-000000000970";

function service(overrides: Partial<Record<keyof Service, unknown>> = {}): Service {
  return {
    glance: vi.fn(async () => {
      throw new Error("glance should not be read");
    }),
    workspaceSetUp: vi.fn(async () => true),
    ...overrides,
  } as unknown as Service;
}

/** A signal that reports it is already aborted without a reason, as some runtimes allow. */
function abortedWithoutReason(): AbortSignal {
  return {
    aborted: true,
    reason: undefined,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  } as unknown as AbortSignal;
}

describe("briefingRead", () => {
  it("treats a glance with no body as not set up", () => {
    expect(briefingRead(null)).toEqual({ status: "not_set_up" });
  });

  it("returns the body to send", () => {
    expect(briefingRead("You're clear")).toEqual({ body: "You're clear", status: "ready" });
  });
});

describe("createTodayBriefingBody", () => {
  it("suppresses the delivery when no workspace is set up, without reading the glance", async () => {
    const glance = service({ workspaceSetUp: vi.fn(async () => false) });
    await expect(createTodayBriefingBody(glance)(userId, "UTC")).resolves.toEqual({
      status: "not_set_up",
    });
    expect(glance.glance).not.toHaveBeenCalled();
  });

  it("reports an unknown set-up state, never set up, when the deadline has already passed", async () => {
    const controller = new AbortController();
    controller.abort(new Error("deadline"));
    const glance = service();
    await expect(
      createTodayBriefingBody(glance)(userId, "UTC", controller.signal),
    ).resolves.toEqual({ status: "setup_unknown" });
    expect(glance.glance).not.toHaveBeenCalled();
  });

  it("reports an unknown set-up state when an aborted signal carries no reason", async () => {
    await expect(
      createTodayBriefingBody(service())(userId, "UTC", abortedWithoutReason()),
    ).resolves.toEqual({ status: "setup_unknown" });
  });

  it("rejects when the glance read outlives the deadline, so the caller says it couldn't check", async () => {
    const controller = new AbortController();
    const glance = service({
      glance: vi.fn(
        () =>
          new Promise<TodayGlance>(() => {
            controller.abort(new Error("The morning briefing read timed out."));
          }),
      ),
    });
    await expect(
      createTodayBriefingBody(glance)(userId, "UTC", controller.signal, "morning-briefing-test"),
    ).rejects.toThrow("The morning briefing read timed out.");
    expect(glance.glance).toHaveBeenCalledWith(
      expect.objectContaining({ actorType: "user", userId }),
      "UTC",
      "morning-briefing-test",
      "morning_briefing",
      controller.signal,
    );
  });

  it("passes a failed glance read through instead of reporting the day clear", async () => {
    const glance = service({
      glance: vi.fn(async () => {
        throw new Error("source failed");
      }),
    });
    await expect(createTodayBriefingBody(glance)(userId, "UTC")).rejects.toThrow("source failed");
  });
});
