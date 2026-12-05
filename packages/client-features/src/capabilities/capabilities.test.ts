import { describe, expect, it } from "vitest";
import {
  CLIENT_CAPABILITY_STATES,
  CLIENT_PLATFORMS,
  capabilityPresentation,
  defineCapability,
  isClientCapabilityState,
  parseClientCapabilityState,
} from "./index.js";

describe("client capability states", () => {
  it("are exactly the five migration states", () => {
    expect(CLIENT_CAPABILITY_STATES).toEqual([
      "native",
      "read-only",
      "web-handoff",
      "deferred",
      "unsupported",
    ]);
    expect(CLIENT_PLATFORMS).toEqual(["web", "ios", "mac"]);
    for (const state of CLIENT_CAPABILITY_STATES) expect(isClientCapabilityState(state)).toBe(true);
    for (const value of ["partial", "Native", "", null, undefined, 1]) {
      expect(isClientCapabilityState(value)).toBe(false);
      expect(() => parseClientCapabilityState(value)).toThrow("Unknown client capability state");
    }
  });

  it("require a known state for every platform", () => {
    const capability = defineCapability({ web: "native", ios: "read-only", mac: "web-handoff" });
    expect(capability).toEqual({ web: "native", ios: "read-only", mac: "web-handoff" });
    expect(Object.isFrozen(capability)).toBe(true);
    expect(() => defineCapability({ web: "native", ios: "maybe", mac: "native" })).toThrow("maybe");
    expect(() =>
      defineCapability({ web: "native", ios: "native" } as Record<"web" | "ios" | "mac", unknown>),
    ).toThrow("undefined");
  });

  it("tell a renderer what it may do", () => {
    expect(capabilityPresentation("native")).toEqual({
      kind: "available",
      canRead: true,
      canWrite: true,
    });
    expect(capabilityPresentation("read-only")).toEqual({
      kind: "available",
      canRead: true,
      canWrite: false,
    });
    expect(capabilityPresentation("web-handoff")).toEqual({ kind: "handoff" });
    expect(capabilityPresentation("deferred")).toEqual({ kind: "unavailable", reason: "deferred" });
    expect(capabilityPresentation("unsupported")).toEqual({
      kind: "unavailable",
      reason: "unsupported",
    });
  });
});
