import { describe, expect, it, vi } from "vitest";
import {
  ConnectorError,
  classifyICloudError,
  connectorHttpError,
  transportDiagnostics,
} from "./failures.js";
import { providerFetch } from "./http.js";
import { throwIfProviderOperationCancelled } from "./types.js";

describe("connector failure boundary", () => {
  it.each([
    '{"error":{"message":"token=raw-secret","status":"UNAVAILABLE"}}',
    "<html>private upstream failure</html>",
    "x".repeat(100_000),
  ])("never exposes a Google provider body", async (body) => {
    const error = await connectorHttpError(
      new Response(body, { headers: { "content-type": "application/json" }, status: 503 }),
      "google",
    );

    expect(error).toMatchObject({
      category: "temporary",
      code: "google_temporary_failure",
      disposition: "retry",
      message: "Google is temporarily unavailable.",
      status: 503,
    });
    expect(error.message).not.toContain(body.slice(0, 20));
    expect(JSON.stringify(error)).not.toContain(body.slice(0, 20));
  });

  it.each([
    [401, "authorization", "reconnect", "google_authorization_failed"],
    [403, "rejected", "operator", "google_permission_denied"],
    [404, "not_found", "operator", "google_resource_not_found"],
    [408, "temporary", "retry", "google_temporary_failure"],
    [429, "rate_limited", "retry", "google_rate_limited"],
    [500, "temporary", "retry", "google_temporary_failure"],
  ] as const)(
    "classifies Google status %i without provider-authored text",
    async (status, category, disposition, code) => {
      const error = await connectorHttpError(
        new Response("provider-authored secret", { status }),
        "google",
      );

      expect(error).toMatchObject({ category, code, disposition, status });
      expect(error.message).not.toContain("provider-authored secret");
    },
  );

  it.each(["rateLimitExceeded", "userRateLimitExceeded", "dailyLimitExceeded", "quotaExceeded"])(
    "retries Google 403 %s without invalidating authorization",
    async (reason) => {
      const error = await connectorHttpError(
        Response.json(
          {
            error: {
              errors: [{ reason }],
              message: "private-token-canary",
            },
          },
          { status: 403, headers: { "retry-after": "120" } },
        ),
        "google",
      );
      expect(error).toMatchObject({
        category: "rate_limited",
        disposition: "retry",
        retryAfterMs: 120_000,
      });
      expect(JSON.stringify(error)).not.toContain("private-token-canary");
    },
  );

  it.each([
    { error: { status: "PERMISSION_DENIED", message: "private-token-canary" } },
    { error: { errors: [{ reason: "provider_private_reason" }], message: "private-token-canary" } },
  ])("keeps unrecognized Google 403 details out of recovery evidence", async (body) => {
    const error = await connectorHttpError(Response.json(body, { status: 403 }), "google");
    expect(error).toMatchObject({ code: "google_permission_denied", disposition: "operator" });
    expect(JSON.stringify(error)).not.toMatch(/private-token-canary|provider_private_reason/);
  });

  it("retries a Google quota response without a Retry-After header", async () => {
    const error = await connectorHttpError(
      Response.json({ error: { errors: [{ reason: "quotaExceeded" }] } }, { status: 403 }),
      "google",
    );
    expect(error).toMatchObject({
      code: "google_rate_limited",
      disposition: "retry",
      retryAfterMs: null,
    });
  });

  it("distinguishes missing Google scopes from disabled APIs", async () => {
    for (const [reason, code, disposition] of [
      ["insufficientPermissions", "google_permission_missing", "reconnect"],
      ["accessNotConfigured", "google_configuration_invalid", "operator"],
    ]) {
      const error = await connectorHttpError(
        Response.json(
          {
            error: {
              errors: [{ reason }],
              message: "private-token-canary",
            },
          },
          { status: 403 },
        ),
        "google",
      );
      expect(error).toMatchObject({ code, disposition });
      expect(JSON.stringify(error)).not.toContain("private-token-canary");
    }
  });

  it("does not treat a collection-level iCloud 403 as a revoked password", () => {
    expect(classifyICloudError("calendar", { status: 403 })).toMatchObject({
      category: "rejected",
      disposition: "operator",
      code: "icloud_calendar_permission_denied",
    });
  });

  it("uses only allowlisted Google OAuth error codes as positive recovery evidence", async () => {
    const revokedGrant = await connectorHttpError(
      new Response(
        JSON.stringify({
          error: "invalid_grant",
          error_description: "raw provider detail with a private token",
        }),
        { headers: { "content-type": "application/json" }, status: 400 },
      ),
      "google",
    );
    expect(revokedGrant).toMatchObject({
      category: "authorization",
      code: "google_authorization_failed",
      disposition: "reconnect",
      message: "Google authorization is no longer valid.",
      status: 400,
    });
    expect(JSON.stringify(revokedGrant)).not.toContain("raw provider detail");

    for (const oauthCode of ["invalid_client", "unauthorized_client", "redirect_uri_mismatch"]) {
      const invalidConfiguration = await connectorHttpError(
        new Response(JSON.stringify({ error: oauthCode, detail: "private" }), {
          headers: { "content-type": "application/json" },
          status: 400,
        }),
        "google",
      );
      expect(invalidConfiguration).toMatchObject({
        category: "configuration",
        code: "google_configuration_invalid",
        disposition: "operator",
        message: "Google is not configured correctly.",
        status: 400,
      });
      expect(JSON.stringify(invalidConfiguration)).not.toContain("private");
    }
  });

  it.each([
    "not-json",
    JSON.stringify({ error: "provider_invented_code", detail: "private" }),
    JSON.stringify({ error: { code: "invalid_grant" } }),
    JSON.stringify({ error: "invalid_grant", padding: "x".repeat(8_192) }),
  ])("fails closed for untrusted or oversized Google OAuth bodies", async (body) => {
    const error = await connectorHttpError(
      new Response(body, { headers: { "content-type": "application/json" }, status: 400 }),
      "google",
    );

    expect(error).toMatchObject({
      category: "rejected",
      code: "google_request_rejected",
      disposition: "operator",
      message: "Google rejected the request.",
      status: 400,
    });
    expect(JSON.stringify(error)).not.toContain("provider_invented_code");
    expect(JSON.stringify(error)).not.toContain("padding");
  });

  it("fails closed when another reader has locked a Google response body", async () => {
    const response = new Response(JSON.stringify({ error: "invalid_grant" }), {
      headers: { "content-type": "application/json" },
      status: 400,
    });
    const reader = response.body?.getReader();

    const error = await connectorHttpError(response, "google");

    expect(error).toMatchObject({
      category: "rejected",
      code: "google_request_rejected",
      disposition: "operator",
      status: 400,
    });
    await reader?.cancel();
  });

  it("honors only a bounded Retry-After value", async () => {
    const bounded = await connectorHttpError(
      new Response("rate limited", { headers: { "retry-after": "120" }, status: 429 }),
      "google",
    );
    const capped = await connectorHttpError(
      new Response("rate limited", { headers: { "retry-after": "999999" }, status: 429 }),
      "google",
    );

    expect(bounded.retryAfterMs).toBe(120_000);
    expect(capped.retryAfterMs).toBe(86_400_000);
  });

  it("classifies only positive iCloud authentication evidence as reconnect", () => {
    expect(classifyICloudError("mail", { authenticationFailed: true })).toMatchObject({
      category: "authorization",
      code: "icloud_mail_authorization_failed",
      disposition: "reconnect",
    });
    expect(
      classifyICloudError("calendar", { responseStatus: "AUTHENTICATIONFAILED" }),
    ).toMatchObject({
      category: "authorization",
      code: "icloud_calendar_authorization_failed",
      disposition: "reconnect",
    });
    expect(classifyICloudError("mail", new Error("socket closed"))).toMatchObject({
      category: "transport",
      code: "icloud_mail_transport_failure",
      disposition: "retry",
    });
  });

  it("classifies alternate safe provider and iCloud evidence", async () => {
    await expect(
      connectorHttpError(new Response(null, { status: 400 }), "x"),
    ).resolves.toMatchObject({
      category: "rejected",
      code: "x_request_rejected",
      message: "X rejected the request.",
    });
    await expect(
      connectorHttpError(
        new Response(null, { headers: { "retry-after": "not-a-date" }, status: 429 }),
        "x",
      ),
    ).resolves.toMatchObject({ retryAfterMs: null });

    const existing = new ConnectorError({
      category: "configuration",
      code: "existing",
      disposition: "operator",
      message: "Safe boundary message",
    });
    expect(classifyICloudError("mail", existing)).toBe(existing);
    expect(classifyICloudError("mail", { code: "EAUTH", statusCode: 403 })).toMatchObject({
      category: "authorization",
      status: 403,
    });
    expect(classifyICloudError("calendar", { status: 502 })).toMatchObject({
      category: "transport",
      status: 502,
    });
    expect(classifyICloudError("mail", null)).toMatchObject({
      category: "transport",
      status: null,
    });
  });

  it("fails closed for unreadable Plaid bodies and accepts an HTTP-date retry", async () => {
    const headers = new Headers({ "content-type": "application/json" });
    const noBody = { body: null, headers, status: 400 } as Response;
    await expect(connectorHttpError(noBody, "plaid")).resolves.toMatchObject({
      category: "rejected",
      code: "plaid_request_rejected",
    });

    const oversized = new Response(
      JSON.stringify({ error_code: "INVALID_API_KEYS", padding: "x".repeat(5_000) }),
      { headers: { "content-type": "application/json" }, status: 400 },
    );
    await expect(connectorHttpError(oversized, "plaid")).resolves.toMatchObject({
      category: "rejected",
    });
    const malformed = new Response("{", {
      headers: { "content-type": "application/json" },
      status: 400,
    });
    await expect(connectorHttpError(malformed, "plaid")).resolves.toMatchObject({
      category: "rejected",
    });

    const retryDate = new Date(Date.now() + 30_000).toUTCString();
    const dated = await connectorHttpError(
      new Response(null, { headers: { "retry-after": retryDate }, status: 429 }),
      "x",
    );
    expect(dated.retryAfterMs).toBeGreaterThan(0);

    const noRetryHeader = await connectorHttpError(
      Response.json({ error_code: "RATE_LIMIT_EXCEEDED" }, { status: 429 }),
      "plaid",
    );
    expect(noRetryHeader.retryAfterMs).toBeNull();
  });

  it("fails closed when a provider body reader throws", async () => {
    const cancel = vi.fn().mockRejectedValue(new Error("cancel failed"));
    const response = {
      body: {
        cancel,
        getReader: () => ({ cancel, read: () => Promise.reject(new Error("read failed")) }),
      },
      headers: new Headers({ "content-type": "application/json" }),
      status: 400,
    } as unknown as Response;

    await expect(connectorHttpError(response, "plaid")).resolves.toMatchObject({
      category: "rejected",
    });
    expect(cancel).toHaveBeenCalled();
  });
});

describe("sanitized transport diagnostics", () => {
  it("fails closed when error inspection throws", () => {
    for (const field of ["code", "cause", "errors"]) {
      const error = Object.defineProperty({}, field, {
        get() {
          throw new Error("PRIVATE_CANARY");
        },
      });
      expect(transportDiagnostics(error)).toEqual({});
    }
    const proxy = Proxy.revocable({}, {});
    proxy.revoke();
    expect(transportDiagnostics(proxy.proxy)).toEqual({});
    expect(
      transportDiagnostics(
        new Proxy(
          {},
          {
            getPrototypeOf() {
              throw new Error("PRIVATE_CANARY");
            },
          },
        ),
      ),
    ).toEqual({});
  });
  it("recognizes the real HTTP timeout and provider deadline without exception text", async () => {
    const timeout = await providerFetch(
      async (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
            once: true,
          });
        }),
      "https://example.com",
      {},
      1,
    ).catch((error: unknown) => error);
    expect(transportDiagnostics(timeout)).toEqual({
      transportCode: "ETIMEDOUT",
      transportPhase: "timeout",
    });
    try {
      throwIfProviderOperationCancelled({ deadlineMs: 0 });
      throw new Error("Expected an expired provider deadline");
    } catch (error) {
      expect(transportDiagnostics(error)).toEqual({
        transportCode: "ETIMEDOUT",
        transportPhase: "timeout",
      });
    }
    expect(transportDiagnostics(new DOMException("PRIVATE_CANARY", "AbortError"))).toEqual({});
    expect(
      transportDiagnostics({ name: "TimeoutError", code: 23, message: "PRIVATE_CANARY" }),
    ).toEqual({});
  });
  it.each([
    ["ENOTFOUND", "dns"],
    ["EAI_AGAIN", "dns"],
    ["CERT_HAS_EXPIRED", "tls"],
    ["ERR_TLS_CERT_ALTNAME_INVALID", "tls"],
    ["ECONNRESET", "socket"],
    ["ECONNREFUSED", "socket"],
    ["UND_ERR_CONNECT_TIMEOUT", "timeout"],
  ])("retains nested %s without private context", (code, transportPhase) => {
    const error = new Error("PRIVATE_CANARY", {
      cause: Object.assign(new Error("PRIVATE_CANARY"), {
        code,
        hostname: "PRIVATE_CANARY",
        address: "PRIVATE_CANARY",
        syscall: "PRIVATE_CANARY",
      }),
    });
    const result = classifyICloudError("calendar", error);
    expect(result).toMatchObject({ transportCode: code, transportPhase, disposition: "retry" });
    expect(JSON.stringify(result)).not.toContain("PRIVATE_CANARY");
  });
  it("handles aggregate errors and cycles with bounded traversal", () => {
    const cycle: { cause?: unknown } = {};
    cycle.cause = cycle;
    expect(
      classifyICloudError("mail", new AggregateError([cycle, { code: "EPIPE" }])),
    ).toMatchObject({ transportCode: "EPIPE", transportPhase: "socket" });
    expect(classifyICloudError("mail", cycle).transportCode).toBeUndefined();
  });
  it("does not infer diagnostics from messages or arbitrary codes", () => {
    expect(
      classifyICloudError("calendar", { code: "PRIVATE_CANARY", message: "ENOTFOUND" })
        .transportCode,
    ).toBeUndefined();
    expect(classifyICloudError("calendar", { code: "toString" }).transportCode).toBeUndefined();
  });
});

it("bounds diagnostic traversal of large and deeply nested error graphs", () => {
  let nested: unknown = { code: "ENOTFOUND" };
  for (let i = 0; i < 20; i++) nested = { cause: nested };
  expect(transportDiagnostics(nested)).toEqual({});
  expect(
    transportDiagnostics(new AggregateError([...Array(20).fill(null), { code: "EPIPE" }])),
  ).toEqual({});
  for (const value of [null, undefined, "ENOTFOUND", 1, { code: 1 }]) {
    expect(transportDiagnostics(value)).toEqual({});
  }
});
