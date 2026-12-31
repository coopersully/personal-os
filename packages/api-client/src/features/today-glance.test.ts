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
    await api.getTodayGlance("America/Chicago");
    expect(fetch.mock.calls[1]?.[0]).toBe(
      "https://example.test/v1/today/glance?timeZone=America%2FChicago",
    );
    const init = fetch.mock.calls[0]?.[1];
    expect(init?.method ?? "GET").toBe("GET");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-token");
  });

  it("reads setup, changes the morning briefing and records setup steps", async () => {
    const setup = {
      morningBriefing: { enabled: true, minute: 450 },
      decisionAlerts: { enabled: false },
      status: "not_started",
      agentOrderAskedAt: null,
      agents: {
        finances: false,
        mail: false,
        tasks: false,
        calendar: false,
        notes: false,
        coordinator: false,
      },
      workspaceSetUp: true,
    };
    const fetch = vi
      .fn<typeof globalThis.fetch>()
      .mockImplementation(async () => Response.json(setup));
    const api = createApiClient({ baseUrl: "https://example.test", token: "test-token", fetch });
    expect(await api.getTodaySetup()).toEqual(setup);
    await api.updateMorningBriefing({ enabled: false });
    await api.updateDecisionAlerts({ enabled: true });
    await api.recordTodaySetupStep("seen");
    expect(fetch.mock.calls.map(([url, init]) => [url, init?.method ?? "GET", init?.body])).toEqual(
      [
        ["https://example.test/v1/today/setup", "GET", undefined],
        ["https://example.test/v1/today/morning-briefing", "PATCH", '{"enabled":false}'],
        ["https://example.test/v1/today/decision-alerts", "PATCH", '{"enabled":true}'],
        ["https://example.test/v1/today/setup", "POST", '{"step":"seen"}'],
      ],
    );
  });
});
