import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "../client.js";

describe("Today glance API client", () => {
  it("reads the glance with an authenticated GET and unwraps it", async () => {
    const glance = { version: 1, verdict: { kind: "clear", count: 0, lastCheckedAt: null } };
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () => Response.json({ glance }));
    const api = createApiClient({ baseUrl: "https://example.test", token: "test-token", fetch });
    expect(await api.getTodayGlance()).toEqual(glance);
    expect(fetch.mock.calls[0]?.[0]).toBe("https://example.test/v1/today/glance");
    await api.getTodayGlance({ includeDone: true });
    expect(fetch.mock.calls[1]?.[0]).toBe("https://example.test/v1/today/glance?includeDone=true");
    const init = fetch.mock.calls[0]?.[1];
    expect(init?.method ?? "GET").toBe("GET");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-token");
  });
});
