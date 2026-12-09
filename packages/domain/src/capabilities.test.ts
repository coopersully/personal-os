import { describe, expect, it } from "vitest";
import {
  hasServerCapability,
  serverCapabilitiesSchema,
  serverCapabilityKeys,
} from "./capabilities.js";
import released from "./released-capabilities.json" with { type: "json" };

describe("server capabilities contract", () => {
  it("never drops a key a released server has served", () => {
    for (const key of released.keys) expect(serverCapabilityKeys).toContain(key);
  });

  it("lists every current key as released, so the next release cannot quietly lose it", () => {
    expect([...serverCapabilityKeys].sort()).toEqual([...released.keys].sort());
  });

  it("reads unknown keys from a newer server without failing", () => {
    const parsed = serverCapabilitiesSchema.parse({
      release: { sha: null },
      features: ["finance.glance", "finance.something_new"],
    });
    expect(hasServerCapability(parsed, "finance.glance")).toBe(true);
    expect(hasServerCapability(parsed, "finance.rollover")).toBe(false);
    expect(hasServerCapability(null, "finance.glance")).toBe(false);
  });
});
