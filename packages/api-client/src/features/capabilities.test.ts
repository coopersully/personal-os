import { describe, expect, it } from "vitest";
import { createCapabilitiesApiClient, legacyServerCapabilities } from "./capabilities.js";

const sha = "a".repeat(40);

describe("server capabilities", () => {
  it("reads the release and keeps unknown keys from a newer server", async () => {
    const api = createCapabilitiesApiClient(
      async <T>() => ({ release: { sha }, features: ["finance.glance", "future.key"] }) as T,
    );
    await expect(api.getServerCapabilities()).resolves.toEqual({
      release: { sha },
      features: ["finance.glance", "future.key"],
    });
  });

  it("treats a server without the read as having no gated features", async () => {
    const api = createCapabilitiesApiClient(async () => {
      throw Object.assign(new Error("missing"), { status: 404 });
    });
    await expect(api.getServerCapabilities()).resolves.toEqual(legacyServerCapabilities);
  });

  it("still reports any other failure", async () => {
    const api = createCapabilitiesApiClient(async () => {
      throw Object.assign(new Error("down"), { status: 503 });
    });
    await expect(api.getServerCapabilities()).rejects.toThrow("down");
    const nothing = createCapabilitiesApiClient(async () => {
      throw null;
    });
    await expect(nothing.getServerCapabilities()).rejects.toBeNull();
  });
});
