// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import { currentApiOrigin } from "./api-origin.js";

describe("currentApiOrigin", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("resolves a relative proxied API base against the page origin", () => {
    vi.stubEnv("VITE_API_BASE_URL", "/");
    expect(currentApiOrigin()).toBe(window.location.origin);
  });

  it("uses the origin of an absolute API base", () => {
    vi.stubEnv("VITE_API_BASE_URL", "https://api.example.test/v1");
    expect(currentApiOrigin()).toBe("https://api.example.test");
  });

  it("falls back to the page origin without a configured base", () => {
    vi.stubEnv("VITE_API_BASE_URL", "");
    expect(currentApiOrigin()).toBe(window.location.origin);
  });
});
