import { ConnectorError } from "@personal-os/connectors";
import {
  classifyConnectorSyncFailure,
  connectionHealthForAccount,
} from "./connector-sync-health.js";

describe("connector sync health messages", () => {
  it("asks for updated settings when a reconnect is caused by configuration", () => {
    const failure = classifyConnectorSyncFailure(
      new ConnectorError({
        category: "configuration",
        code: "imap_settings",
        disposition: "reconnect",
        message: "provider detail",
      }),
      "imap",
    );
    expect(failure).toMatchObject({
      message: "The mail server settings need attention. Update the connection to resume syncing.",
      recovery: "reconnect",
    });
  });

  it("names Plaid in an unclassified failure", () => {
    expect(classifyConnectorSyncFailure(new Error("boom"), "plaid").message).toBe(
      "Plaid is temporarily unavailable. nohmi will retry automatically.",
    );
  });

  it("reports an escalated automatic capability without a scheduled retry", () => {
    const health = connectionHealthForAccount({
      nextSyncAt: null,
      syncCapabilities: {
        calendar: {
          errorCategory: "unknown",
          errorCode: "calendar_unknown",
          failureCount: 6,
          health: {
            message: "Google returned an unexpected response. nohmi is resolving this.",
            nextSyncAt: "2026-08-05T21:00:00.000Z",
            recovery: "automatic",
            state: "service_attention",
          },
          lastAttemptAt: "2026-08-05T20:00:00.000Z",
          lastSyncedAt: null,
          status: null,
        },
      },
      syncError: "Google returned an unexpected response. nohmi is resolving this.",
      syncRecovery: "automatic",
      syncStatus: "error",
    });
    expect(health).toEqual({
      message: "Google returned an unexpected response. nohmi is resolving this.",
      nextSyncAt: null,
      recovery: "automatic",
      state: "service_attention",
    });
  });
});
