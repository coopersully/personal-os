import {
  cloudStoragePath,
  connectICloudInputSchema,
  connectImapInputSchema,
  startGoogleAuthorizationInputSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { createCloudStorageService } from "../cloud-storage/service.js";
import { GooglePubSubAuthError } from "../connectors/google-pubsub-auth.js";
import type { createConnectorService } from "../connectors/service.js";
import type { createXBookmarksService } from "../connectors/x-bookmarks-service.js";
import { readBoundedRequestBody } from "../request-body.js";
import type { AppDependencies, AppEnv, Principal } from "../types.js";
import { parseBody } from "./support.js";

type ConnectorService = ReturnType<typeof createConnectorService>;

const authorizationCallbackSchema = z.object({
  code: z.string().min(1).optional(),
  error: z.string().min(1).optional(),
  iss: z.string().min(1).optional(),
  state: z.string().min(1),
});
const gmailPushEnvelopeSchema = z.object({
  message: z.object({
    data: z.string().min(1).max(16_384),
    messageId: z.string().min(1).max(256),
  }),
  subscription: z.string().min(1).max(512),
});
const gmailPushDataSchema = z.object({
  emailAddress: z.email().max(320),
  historyId: z.string().regex(/^\d+$/u).max(64),
});
const calendarNotificationHeadersSchema = z.object({
  channelId: z.string().uuid(),
  messageNumber: z.string().regex(/^\d+$/u).max(64),
  resourceId: z.string().min(1).max(512),
  resourceState: z.enum(["exists", "not_exists", "sync"]),
  token: z.string().min(32).max(512),
});
const GMAIL_PUSH_BODY_LIMIT_BYTES = 32_768;

/** What Google, Dropbox and X call back: finished sign-ins and change notices. No session. */
export function registerConnectorCallbackRoutes({
  app,
  cloudStorage,
  config,
  connectors,
  log,
  readCloudStorage,
  verifyGooglePubSubToken,
  xBookmarks,
}: {
  app: Hono<AppEnv>;
  cloudStorage: ReturnType<typeof createCloudStorageService>;
  config: AppDependencies["config"];
  connectors: ConnectorService;
  log: AppDependencies["log"];
  /** Reads a newly connected account without holding up the redirect. */
  readCloudStorage: () => void;
  verifyGooglePubSubToken: AppDependencies["verifyGooglePubSubToken"] | null;
  xBookmarks: ReturnType<typeof createXBookmarksService>;
}) {
  const observeRejectedNotification = (
    requestId: string,
    status: number,
    subscriptionKind?: "gmail_mailbox",
  ) =>
    log?.({
      durationMs: 0,
      event: "connector_notification_received",
      method: "POST",
      notificationDisposition: "rejected",
      path: "/v1/connectors/google/notifications",
      provider: "google",
      requestId,
      status,
      subscriptionKind,
    });
  function connectorCallbackRedirect(
    context: Context<AppEnv>,
    returnPath: "/setup" | "/settings?section=connections",
    attemptId: string | null,
  ): Response {
    const location = new URL(returnPath, config.appBaseUrl);
    if (attemptId) location.searchParams.set("connection_attempt", attemptId);
    else location.searchParams.set("connection_result", "restart_required");
    return callbackRedirect(context, location);
  }
  function callbackRedirect(context: Context<AppEnv>, location: URL): Response {
    context.header("Cache-Control", "no-store");
    context.header("Pragma", "no-cache");
    context.header("Referrer-Policy", "no-referrer");
    context.header("X-Content-Type-Options", "nosniff");
    return context.redirect(location.toString(), 303);
  }
  async function completeConnectorCallback(
    context: Context<AppEnv>,
    provider: "google" | "x",
    operation: () => Promise<{
      attemptId: string | null;
      returnPath: "/setup" | "/settings?section=connections";
    }>,
  ): Promise<Response> {
    try {
      const result = await operation();
      return connectorCallbackRedirect(context, result.returnPath, result.attemptId);
    } catch {
      log?.({
        durationMs: 0,
        event: "connector_authorization_callback_failed",
        method: "GET",
        path: context.req.path,
        provider,
        requestId: context.get("requestId"),
        status: 503,
      });
      return connectorCallbackRedirect(context, "/settings?section=connections", null);
    }
  }
  async function completeCloudCallback(
    context: Context<AppEnv>,
    provider: "dropbox" | "google",
    query: z.infer<typeof authorizationCallbackSchema>,
  ): Promise<Response> {
    const location = new URL(cloudStoragePath, config.appBaseUrl);
    try {
      const result = await cloudStorage.finishConnecting(provider, {
        ...(query.code ? { code: query.code } : {}),
        ...(query.error ? { error: query.error } : {}),
        ...(query.iss ? { issuer: query.iss } : {}),
        requestId: context.get("requestId"),
        state: query.state,
      });
      if ("accountId" in result) {
        location.searchParams.set("connected", result.accountId);
        readCloudStorage();
      } else location.searchParams.set("problem", result.problem);
    } catch {
      log?.({
        durationMs: 0,
        event: "connector_authorization_callback_failed",
        method: "GET",
        path: context.req.path,
        provider,
        requestId: context.get("requestId"),
        status: 503,
      });
      location.searchParams.set("problem", "failed");
    }
    return callbackRedirect(context, location);
  }

  app.get("/v1/connectors/google/callback", async (context) => {
    const parsed = authorizationCallbackSchema.safeParse(context.req.query());
    if (!parsed.success) {
      return connectorCallbackRedirect(context, "/settings?section=connections", null);
    }
    const query = parsed.data;
    // Google sends every sign-in to this one address, and the state says what it was for.
    if (await cloudStorage.startedGoogle(query.state).catch(() => false))
      return completeCloudCallback(context, "google", query);
    return completeConnectorCallback(context, "google", () =>
      connectors.handleGoogleAuthorizationCallback({
        ...(query.code ? { code: query.code } : {}),
        ...(query.error ? { error: query.error } : {}),
        ...(query.iss ? { issuer: query.iss } : {}),
        requestId: context.get("requestId"),
        state: query.state,
      }),
    );
  });
  app.post("/v1/connectors/google/gmail/notifications", async (context) => {
    if (
      !config.googleGmailPushEnabled ||
      !verifyGooglePubSubToken ||
      !config.googleGmailPubsubSubscription
    ) {
      return context.body(null, 404);
    }
    const authorizationHeader = context.req.header("authorization") ?? "";
    const match = /^Bearer ([A-Za-z0-9._~-]+)$/u.exec(authorizationHeader);
    if (!match?.[1]) {
      observeRejectedNotification(context.get("requestId"), 401, "gmail_mailbox");
      return context.body(null, 401);
    }
    try {
      await verifyGooglePubSubToken(match[1]);
    } catch (error) {
      const status = error instanceof GooglePubSubAuthError && error.retryable ? 503 : 401;
      observeRejectedNotification(context.get("requestId"), status, "gmail_mailbox");
      return context.body(null, status);
    }
    const contentLength = Number(context.req.header("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > GMAIL_PUSH_BODY_LIMIT_BYTES) {
      observeRejectedNotification(context.get("requestId"), 413, "gmail_mailbox");
      return context.body(null, 413);
    }
    const raw = await readBoundedRequestBody(context.req.raw, GMAIL_PUSH_BODY_LIMIT_BYTES);
    if (raw === null) {
      observeRejectedNotification(context.get("requestId"), 413, "gmail_mailbox");
      return context.body(null, 413);
    }
    let envelope: z.infer<typeof gmailPushEnvelopeSchema>;
    let data: z.infer<typeof gmailPushDataSchema>;
    try {
      envelope = gmailPushEnvelopeSchema.parse(JSON.parse(raw));
      if (envelope.subscription !== config.googleGmailPubsubSubscription) {
        observeRejectedNotification(context.get("requestId"), 404, "gmail_mailbox");
        return context.body(null, 404);
      }
      const decoded = Buffer.from(envelope.message.data, "base64");
      if (decoded.length > 8_192) {
        observeRejectedNotification(context.get("requestId"), 413, "gmail_mailbox");
        return context.body(null, 413);
      }
      data = gmailPushDataSchema.parse(JSON.parse(decoded.toString("utf8")));
    } catch {
      observeRejectedNotification(context.get("requestId"), 400, "gmail_mailbox");
      return context.body(null, 400);
    }
    try {
      const result = await connectors.receiveGmailNotification(data.emailAddress, data.historyId);
      return context.body(null, result === "unknown" ? 404 : 204);
    } catch {
      observeRejectedNotification(context.get("requestId"), 503, "gmail_mailbox");
      return context.body(null, 503);
    }
  });
  app.post("/v1/connectors/google/calendar/notifications", async (context) => {
    if (!config.googleCalendarPushEnabled) return context.body(null, 404);
    const contentLength = Number(context.req.header("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > 0) {
      observeRejectedNotification(context.get("requestId"), 413);
      return context.body(null, 413);
    }
    const parsed = calendarNotificationHeadersSchema.safeParse({
      channelId: context.req.header("x-goog-channel-id"),
      messageNumber: context.req.header("x-goog-message-number"),
      resourceId: context.req.header("x-goog-resource-id"),
      resourceState: context.req.header("x-goog-resource-state"),
      token: context.req.header("x-goog-channel-token"),
    });
    if (!parsed.success) {
      observeRejectedNotification(context.get("requestId"), 400);
      return context.body(null, 400);
    }
    try {
      const result = await connectors.receiveCalendarNotification(parsed.data);
      return context.body(null, result === "unknown" ? 404 : 204);
    } catch {
      observeRejectedNotification(context.get("requestId"), 503);
      return context.body(null, 503);
    }
  });
  app.get("/v1/cloud-storage/callback/dropbox", async (context) => {
    const parsed = authorizationCallbackSchema.safeParse(context.req.query());
    if (parsed.success) return completeCloudCallback(context, "dropbox", parsed.data);
    const location = new URL(cloudStoragePath, config.appBaseUrl);
    location.searchParams.set("problem", "failed");
    return callbackRedirect(context, location);
  });
  app.get("/v1/x-bookmarks/callback", async (context) => {
    const parsed = authorizationCallbackSchema.safeParse(context.req.query());
    if (!parsed.success) {
      return connectorCallbackRedirect(context, "/settings?section=connections", null);
    }
    const query = parsed.data;
    return completeConnectorCallback(context, "x", () =>
      xBookmarks.handleAuthorizationCallback({
        ...(query.code ? { code: query.code } : {}),
        ...(query.error ? { error: query.error } : {}),
        requestId: context.get("requestId"),
        state: query.state,
      }),
    );
  });
}

/** A person's connected accounts. Who may call each one is decided in the composition root. */
export function registerConnectorRoutes({
  app,
  connectors,
  mutationContext,
}: {
  app: Hono<AppEnv>;
  connectors: ConnectorService;
  mutationContext: (context: Context<AppEnv>) => { principal: Principal; requestId: string };
}) {
  app.get("/v1/connectors", async (context) =>
    context.json({ accounts: await connectors.listAccounts(context.get("principal").userId) }),
  );
  app.get("/v1/connectors/authorization-attempts/:id", async (context) =>
    context.json({
      attempt: await connectors.authorizationOutcome(
        context.get("principal").userId,
        context.req.param("id"),
      ),
    }),
  );
  app.post("/v1/connectors/google/start", async (context) => {
    const input = startGoogleAuthorizationInputSchema.parse({
      ...(context.req.query("accountId") ? { accountId: context.req.query("accountId") } : {}),
      ...(context.req.query("returnTo") ? { returnTo: context.req.query("returnTo") } : {}),
      ...(context.req.query("services")
        ? { services: context.req.query("services")?.split(",") }
        : {}),
    });
    return context.json({
      url: await connectors.startGoogleAuthorization(context.get("principal").userId, input),
    });
  });
  app.post("/v1/connectors/icloud", async (context) => {
    const result = await connectors.connectICloud(
      context.get("principal").userId,
      await parseBody(context, connectICloudInputSchema),
      context.get("requestId"),
    );
    return context.json({ account: { accountId: result.accountId, email: result.email } }, 201);
  });
  app.post("/v1/connectors/imap/test", async (context) => {
    await connectors.testImap(await parseBody(context, connectImapInputSchema));
    return context.json({ ok: true });
  });
  app.post("/v1/connectors/imap", async (context) => {
    const result = await connectors.connectImap(
      context.get("principal").userId,
      await parseBody(context, connectImapInputSchema),
    );
    return context.json({ account: { accountId: result.accountId, email: result.email } }, 201);
  });
  app.post("/v1/connectors/:id/sync", async (context) =>
    context.json({
      result: await connectors.syncAccount(
        context.get("principal").userId,
        context.req.param("id"),
        { context: mutationContext(context) },
      ),
    }),
  );
  app.delete("/v1/connectors/:id", async (context) => {
    await connectors.disconnect(
      context.get("principal").userId,
      context.req.param("id"),
      context.get("requestId"),
      context.get("principal"),
    );
    return context.body(null, 204);
  });
}
