import type { Database } from "@personal-os/database";
import type { AccessScope } from "@personal-os/domain";
import { createOAuthService } from "./oauth-service.js";

describe("OAuth authorization scopes", () => {
  it("refuses a scope this server does not support before reading the client", async () => {
    const db = {} as Database;
    const service = createOAuthService({
      db,
      now: () => new Date("2026-07-21T12:00:00.000Z"),
      resource: "https://mcp.nohmi.example/mcp",
    });
    await expect(
      service.authorize({
        clientId: "client",
        codeChallenge: "challenge",
        redirectUri: "https://client.example/callback",
        scopes: ["weather:read" as AccessScope],
        userId: "user-1",
      }),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: "One or more requested scopes are not supported.",
    });
  });
});
