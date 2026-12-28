import type { Database } from "@personal-os/database";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";

/** These requests are answered before any stored data is read. */
const app = createApp({
  config: loadConfig({
    NODE_ENV: "test",
    APP_BASE_URL: "http://localhost:8081",
    API_BASE_URL: "http://localhost:8787",
    DATABASE_URL: "postgres://unused:unused@localhost:5432/unused",
    APP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
    GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
    X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
  }),
  db: {} as Database,
});

describe("request limits", () => {
  it.each([
    "/v1/auth/register",
    "/v1/auth/invitations/validate",
    "/v1/auth/invitations/phone",
    "/v1/auth/login",
    "/v1/auth/recovery",
    "/v1/auth/password-reset",
    "/v1/auth/email-verification/confirm",
  ])("says when a request to %s is too large", async (path) => {
    const send = (body: string) =>
      app.request(path, {
        body,
        headers: { "content-type": "application/json", "content-length": String(body.length) },
        method: "POST",
      });
    const large = await send(JSON.stringify({ email: "a".repeat(33 * 1024) }));
    expect(large.status).toBe(413);
    expect(await large.json()).toMatchObject({
      error: { code: "invalid_request", message: "This request is too large." },
    });
    // An ordinary request still reaches the route's own checks.
    expect((await send("{}")).status).toBe(400);
  });

  it("keeps a plain request id and replaces any other", async () => {
    const answered = async (requestId?: string) =>
      (
        await app.request("/health/live", {
          headers: requestId === undefined ? {} : { "x-request-id": requestId },
        })
      ).headers.get("x-request-id");
    const longest = "a".repeat(128);
    for (const plain of ["register-request", "0b0e7f0e-6d0a-4c43-9d55-0a4f4b0c9c11", longest])
      expect(await answered(plain)).toBe(plain);
    for (const other of [undefined, "", `${longest}a`, "two words", '{"a":1}'])
      expect(await answered(other)).toMatch(/^[0-9a-f-]{36}$/);
  });
});
