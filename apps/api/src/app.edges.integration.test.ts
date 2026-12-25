import { resolve } from "node:path";
import { createDatabaseClient, type DatabaseClient, migrateDatabase } from "@personal-os/database";
import { unpackAuthorizeRequest } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createApp, type PersonalOsApp } from "./app.js";
import { createAuthService } from "./auth-service.js";
import { loadConfig } from "./config.js";
import { createOpenApiDocument } from "./openapi.js";

/**
 * HTTP boundary edges that the main API suite does not reach: unsupported OAuth requests,
 * cookie sessions, unverified accounts, owner-only routes, the mail server rate limit and
 * connector callbacks without a usable query.
 */
describe.sequential("API boundary edges", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let app: PersonalOsApp;
  let config: ReturnType<typeof loadConfig>;
  let verifiedToken = "";
  let unverifiedToken = "";
  const textingResource = "http://localhost:8787/mcp/texting";

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    config = loadConfig({
      NODE_ENV: "test",
      APP_BASE_URL: "http://localhost:8081",
      API_BASE_URL: "http://localhost:8787",
      DATABASE_URL: container.getConnectionUri(),
      APP_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString("base64"),
      GOOGLE_REDIRECT_URI: "http://localhost:8787/v1/connectors/google/callback",
      X_REDIRECT_URI: "http://localhost:8787/v1/x-bookmarks/callback",
      REGISTRATION_MODE: "open",
      OWNER_EMAILS: "owner@example.com",
      ICLOUD_MAIL_IDLE_ENABLED: "true",
    });
    const now = () => new Date("2026-12-10T15:00:00Z");
    app = createApp({ config, db: database.db, now, log: () => {} });
    const auth = createAuthService({
      db: database.db,
      now,
      sessionTtlDays: 30,
      registrationMode: "open",
    });
    const register = (email: string, displayName: string) =>
      auth.register(
        { email, displayName, password: "FixtureOnly123!", planningTimezone: "America/New_York" },
        { ipAddress: null, userAgent: "test" },
      );
    const verified = await register("verified@example.com", "Verified");
    await auth.verifyEmail(await auth.createEmailVerificationToken(verified.user.id));
    verifiedToken = verified.token;
    unverifiedToken = (await register("unverified@example.com", "Unverified")).token;
  }, 120_000);

  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  const form = (values: Record<string, string>) =>
    new Request("http://localhost:8787/oauth/token", {
      body: new URLSearchParams(values),
      method: "POST",
    });
  const json = (path: string, token: string, method: string, body?: unknown) =>
    app.request(path, {
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      headers: { authorization: `Session ${token}`, "content-type": "application/json" },
      method,
    });

  it("answers every documented route without a session instead of failing", async () => {
    // A route registered without the sign-in step fails with a 500 for everyone, signed in or not.
    const { paths } = createOpenApiDocument("http://localhost:8787");
    const failed: string[] = [];
    for (const [path, operations] of Object.entries(paths))
      for (const method of ["get", "post", "put", "patch", "delete"]) {
        if (!(method in operations)) continue;
        const response = await app.request(
          path.replaceAll(/\{[^}]+\}/g, "00000000-0000-4000-8000-000000000000"),
          {
            method: method.toUpperCase(),
            ...(method === "get"
              ? {}
              : { body: "{}", headers: { "content-type": "application/json" } }),
          },
        );
        if (response.status === 500) failed.push(`${method} ${path}`);
      }
    expect(failed).toEqual([]);
    for (const path of ["/v1/habits", "/v1/trackers", "/v1/observations", "/v1/tracker-sessions"])
      expect((await app.request(path)).status, path).toBe(401);
    expect((await json("/v1/habits", verifiedToken, "GET")).status).toBe(200);
  });

  it("refuses an OAuth token for an unknown resource or an unsupported grant", async () => {
    const foreign = await app.request(
      form({ grant_type: "authorization_code", resource: "https://elsewhere.example.com/mcp" }),
    );
    expect(foreign.status).toBe(400);
    expect(foreign.headers.get("cache-control")).toBe("no-store");
    expect(await foreign.json()).toEqual({
      error: "invalid_request",
      error_description: "This authorization server only issues tokens for the nohmi MCP resource.",
    });
    const ended = await app.request(
      form({
        client_id: "client",
        grant_type: "refresh_token",
        refresh_token: "gone",
        resource: "http://localhost:8787/mcp",
      }),
    );
    expect(ended.status).toBe(400);
    expect(await ended.json()).toEqual({
      error: "invalid_grant",
      error_description: "The refresh token is invalid or expired.",
    });
    const incomplete = await app.request(form({}));
    expect(incomplete.status).toBe(400);
    expect(await incomplete.json()).toEqual({
      error: "invalid_request",
      error_description: "The grant_type field is required.",
    });
    const unsupported = await app.request(form({ grant_type: "password" }));
    expect(unsupported.status).toBe(400);
    expect(await unsupported.json()).toEqual({
      error: "unsupported_grant_type",
      error_description: "Unsupported OAuth grant type.",
    });
  });

  it("sends an app's sign-in to the approval page, which needs a verified person", async () => {
    const redirectUri = "https://client.example.com/callback";
    const registered = await app.request("/oauth/register", {
      body: JSON.stringify({ client_name: "Edge client", redirect_uris: [redirectUri] }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    const { client_id } = (await registered.json()) as { client_id: string };
    const fields = {
      client_id,
      code_challenge: "a".repeat(43),
      code_challenge_method: "S256",
      redirect_uri: redirectUri,
      resource: "http://localhost:8787/mcp",
      state: "s1",
    };
    const query = new URLSearchParams(fields);
    const opened = await app.request(`/oauth/authorize?${query}&response_type=code&next=evil`);
    expect(opened.status).toBe(302);
    const page = new URL(opened.headers.get("location") ?? "");
    expect(page.origin + page.pathname).toBe(`${new URL(config.appBaseUrl).origin}/connect`);
    expect([...page.searchParams.keys()]).toEqual(["request"]);
    expect(unpackAuthorizeRequest(page.searchParams.get("request"))).toEqual(fields);
    const unknown = await app.request(`/oauth/authorize?${query}&scope=mail%3Aeverything`);
    expect(unknown.headers.get("location")).toBe(`${redirectUri}?error=invalid_scope&state=s1`);
    // An address the app never registered must not reach the approval page.
    const foreign = new URLSearchParams({ ...fields, redirect_uri: "https://evil.example.com/" });
    expect((await app.request(`/oauth/authorize?${foreign}`)).status).toBe(400);

    expect((await app.request(`/v1/oauth/approval?${query}`)).status).toBe(401);
    const unverified = { cookie: `${config.sessionCookieName}=${unverifiedToken}` };
    expect((await app.request(`/v1/oauth/approval?${query}`, { headers: unverified })).status).toBe(
      403,
    );
    const approve = await app.request("/v1/oauth/approval", {
      body: JSON.stringify({
        request: fields,
        access: { mail: "read" },
        account: crypto.randomUUID(),
      }),
      headers: { ...unverified, "content-type": "application/json" },
      method: "POST",
    });
    expect(approve.status).toBe(403);
  });

  it("rejects texting-audience bearer tokens without the internal connector key", async () => {
    const response = await app.request("/v1/me", {
      headers: {
        authorization: "Bearer pos_whatever",
        "x-personal-os-mcp-resource": textingResource,
      },
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { message: "The texting connector could not be authenticated." },
    });
  });

  it("answers password recovery identically for an unknown email", async () => {
    const response = await app.request("/v1/auth/recovery", {
      body: JSON.stringify({ email: "nobody@example.com" }),
      headers: { "content-type": "application/json" },
      method: "POST",
    });
    expect(response.status).toBe(204);
  });

  it("redirects connector callbacks that lack a usable query back to settings", async () => {
    const x = await app.request("/v1/x-bookmarks/callback");
    expect(x.status).toBe(303);
    expect(x.headers.get("location")).toContain("/settings?section=connections");
    const google = await app.request(
      "/v1/connectors/google/callback?state=unknown-state&error=access_denied",
    );
    expect(google.status).toBe(303);
    expect(google.headers.get("location")).toContain("http://localhost:8081");
    const withCode = await app.request(
      "/v1/connectors/google/callback?state=unknown-state&code=provider-code&iss=https%3A%2F%2Faccounts.google.com",
    );
    expect(withCode.status).toBe(303);
    expect(withCode.headers.get("location")).toContain("http://localhost:8081");
  });

  it("keeps account connections behind email verification", async () => {
    const response = await json("/v1/connectors/icloud", unverifiedToken, "POST", {});
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { message: "Verify your email before connecting an account." },
    });
  });

  it("starts Google authorization only for an account the person owns", async () => {
    const response = await json(
      `/v1/connectors/google/start?accountId=${crypto.randomUUID()}&returnTo=%2Fsetup&services=mail,calendar`,
      verifiedToken,
      "POST",
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: { message: "The connected account was not found." },
    });
  });

  it("rate limits repeated mail server checks", async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt++) {
      statuses.push((await json("/v1/connectors/imap/test", verifiedToken, "POST", {})).status);
    }
    expect(statuses.slice(0, 10).every((status) => status === 400)).toBe(true);
    const limited = await json("/v1/connectors/imap/test", verifiedToken, "POST", {});
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("updates the profile without resending verification when the email is unchanged", async () => {
    const response = await json("/v1/me", verifiedToken, "PATCH", { displayName: "Renamed" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      user: { displayName: "Renamed", emailVerified: true },
    });
  });

  it("limits invitations to workspace owners", async () => {
    const response = await json("/v1/invitations", verifiedToken, "GET");
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { message: "Only workspace owners can manage invitations." },
    });
  });

  it("revokes an MCP client by its id", async () => {
    const response = await json(
      `/v1/oauth/clients/${crypto.randomUUID()}`,
      verifiedToken,
      "DELETE",
    );
    expect(response.status).toBe(204);
  });

  it("revokes a texting connector client by its dedicated id", async () => {
    const response = await json(
      `/v1/oauth/clients/texting:${crypto.randomUUID()}`,
      verifiedToken,
      "DELETE",
    );
    expect(response.status).toBe(204);
  });

  it("runs one iCloud IDLE pass when no runtime lifecycle supervises it", async () => {
    await expect(app.superviseICloudMail()).resolves.toBeUndefined();
  });
});
