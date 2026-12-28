import {
  cloudStoragePath,
  connectICloudInputSchema,
  connectImapInputSchema,
  type FinishConnectionInput,
  finishConnectionInputSchema,
  finishConnectionPath,
  startGoogleAuthorizationInputSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import { z } from "zod";
import type { createCloudStorageService } from "../cloud-storage/service.js";
import { connectionNotFound } from "../connectors/authorization-service.js";
import { GooglePubSubAuthError } from "../connectors/google-pubsub-auth.js";
import type { createConnectorService } from "../connectors/service.js";
import type { createXBookmarksService } from "../connectors/x-bookmarks-service.js";
import { AppError } from "../errors.js";
import { readBoundedRequestBody } from "../request-body.js";
import type { AppDependencies, AppEnv, Principal } from "../types.js";
import { parseBody } from "./support.js";

type ConnectorService = ReturnType<typeof createConnectorService>;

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
  config,
  connectors,
  log,
  verifyGooglePubSubToken,
}: {
  app: Hono<AppEnv>;
  config: AppDependencies["config"];
  connectors: ConnectorService;
  log: AppDependencies["log"];
  verifyGooglePubSubToken: AppDependencies["verifyGooglePubSubToken"] | null;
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
  /**
   * Nothing is connected here, because this address knows no one. The answer goes on to the app,
   * where the person who started the sign-in finishes it from their own session.
   */
  function handOver(
    context: Context<AppEnv>,
    provider: FinishConnectionInput["provider"],
    unusable: string,
  ): Response {
    const answer = finishConnectionInputSchema.safeParse({ ...context.req.query(), provider });
    const location = new URL(answer.success ? finishConnectionPath : unusable, config.appBaseUrl);
    if (answer.success)
      for (const [key, value] of Object.entries(answer.data))
        if (value) location.searchParams.set(key, value);
    context.header("Cache-Control", "no-store");
    context.header("Pragma", "no-cache");
    context.header("Referrer-Policy", "no-referrer");
    context.header("X-Content-Type-Options", "nosniff");
    return context.redirect(location.toString(), 303);
  }
  const restart = "/settings?section=connections&connection_result=restart_required";

  app.get("/v1/connectors/google/callback", (context) => handOver(context, "google", restart));
  app.get("/v1/x-bookmarks/callback", (context) => handOver(context, "x", restart));
  app.get("/v1/cloud-storage/callback/dropbox", (context) =>
    handOver(context, "dropbox", `${cloudStoragePath}?problem=failed`),
  );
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
}

/** A person's connected accounts. Who may call each one is decided in the composition root. */
export function registerConnectorRoutes({
  app,
  cloudStorage,
  connectors,
  log,
  mutationContext,
  readCloudStorage,
  xBookmarks,
}: {
  app: Hono<AppEnv>;
  cloudStorage: ReturnType<typeof createCloudStorageService>;
  connectors: ConnectorService;
  log: AppDependencies["log"];
  mutationContext: (context: Context<AppEnv>) => { principal: Principal; requestId: string };
  /** Reads a newly connected account without holding up the answer. */
  readCloudStorage: () => void;
  xBookmarks: ReturnType<typeof createXBookmarksService>;
}) {
  /** Finishes a provider's sign-in for the person who started it. Returns where to go next. */
  async function finishConnection(
    userId: string,
    requestId: string,
    { provider, state, code, error, iss }: FinishConnectionInput,
  ): Promise<string> {
    const input = {
      ...(code ? { code } : {}),
      ...(error ? { error } : {}),
      ...(iss ? { issuer: iss } : {}),
      requestId,
      state,
      userId,
    };
    // Google sends every sign-in to one address, and the state says what it was for.
    if (
      provider === "dropbox" ||
      (provider === "google" && (await cloudStorage.startedGoogle(userId, state)))
    ) {
      const result = await cloudStorage.finishConnecting(provider, input);
      if ("problem" in result) return `${cloudStoragePath}?problem=${result.problem}`;
      readCloudStorage();
      return `${cloudStoragePath}?connected=${result.accountId}`;
    }
    const { attemptId, returnPath } = await (provider === "google"
      ? connectors.handleGoogleAuthorizationCallback(input)
      : xBookmarks.handleAuthorizationCallback(input));
    if (!attemptId) throw connectionNotFound();
    return `${returnPath}${returnPath.includes("?") ? "&" : "?"}connection_attempt=${attemptId}`;
  }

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
  app.post("/v1/connectors/authorization-attempts/finish", async (context) => {
    const input = await parseBody(context, finishConnectionInputSchema);
    const requestId = context.get("requestId");
    try {
      const returnTo = await finishConnection(context.get("principal").userId, requestId, input);
      return context.json({ returnTo });
    } catch (error) {
      if (!(error instanceof AppError))
        log?.({
          durationMs: 0,
          event: "connector_authorization_callback_failed",
          method: "POST",
          path: context.req.path,
          provider: input.provider,
          requestId,
          status: 503,
        });
      throw error;
    }
  });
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
