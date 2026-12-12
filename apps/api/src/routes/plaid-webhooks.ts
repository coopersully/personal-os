import {
  type PlaidWebhookVerifier,
  plaidTransactionSyncWebhookCodes,
  plaidWebhookPayloadSchema,
} from "@personal-os/connectors";
import type { FinanceSyncRequestResult } from "@personal-os/domain";
import type { Hono } from "hono";
import { readBoundedRequestBytes } from "../request-body.js";
import type { AppEnv, RequestLog } from "../types.js";

/** Plaid webhook bodies are small JSON objects; anything larger is not one. */
export const PLAID_WEBHOOK_BODY_LIMIT_BYTES = 65_536;
const path = "/v1/webhooks/plaid";

/**
 * Public Plaid webhook receiver. A verified transaction webhook only makes its Item due for the
 * scheduler's ordinary claimed sync; this route never calls Plaid's data APIs or writes ledger
 * rows. 200 acknowledges a verified delivery (including ones nohmi ignores), 401 rejects an
 * unverifiable one, and 503 asks Plaid to redeliver when nohmi could not record the request.
 */
export function registerPlaidWebhookRoutes(options: {
  app: Hono<AppEnv>;
  environment: "sandbox" | "development" | "production";
  log?: (entry: RequestLog) => void;
  requestSync: (providerItemId: string) => Promise<FinanceSyncRequestResult>;
  verifier?: PlaidWebhookVerifier;
}) {
  const { app, log } = options;
  app.post(path, async (context) => {
    const startedAt = Date.now();
    const requestId = context.get("requestId");
    const observe = (event: RequestLog["event"], status: number, extra: Partial<RequestLog>) =>
      log?.({
        durationMs: Date.now() - startedAt,
        event,
        method: "WEBHOOK",
        path,
        provider: "plaid",
        requestId,
        status,
        ...extra,
      });
    const verifier = options.verifier;
    if (!verifier) return context.body(null, 404);
    const raw = await readBoundedRequestBytes(context.req.raw, PLAID_WEBHOOK_BODY_LIMIT_BYTES);
    if (raw === null) {
      observe("plaid_webhook_rejected", 413, { code: "payload_too_large" });
      return context.body(null, 413);
    }
    const verification = await verifier.verify({
      body: raw,
      signature: context.req.header("plaid-verification"),
    });
    if (!verification.ok) {
      const status = verification.retryable ? 503 : 401;
      observe("plaid_webhook_rejected", status, { code: verification.reason });
      return context.body(null, status);
    }
    let payload: ReturnType<typeof plaidWebhookPayloadSchema.safeParse>;
    try {
      payload = plaidWebhookPayloadSchema.safeParse(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)),
      );
    } catch {
      payload = plaidWebhookPayloadSchema.safeParse(null);
    }
    if (!payload.success) {
      observe("plaid_webhook_rejected", 400, { code: "malformed_payload" });
      return context.body(null, 400);
    }
    const webhook = payload.data;
    const code = `${webhook.webhook_type}:${webhook.webhook_code}`;
    // A sandbox delivery must never move a production schedule, or the reverse.
    if (webhook.environment !== undefined && webhook.environment !== options.environment) {
      observe("plaid_webhook_received", 200, { code, source: "environment_mismatch" });
      return context.body(null, 200);
    }
    if (
      webhook.webhook_type !== "TRANSACTIONS" ||
      !plaidTransactionSyncWebhookCodes.has(webhook.webhook_code) ||
      !webhook.item_id
    ) {
      observe("plaid_webhook_received", 200, { code, source: "ignored" });
      return context.body(null, 200);
    }
    try {
      const result = await options.requestSync(webhook.item_id);
      const matched =
        result.requested + result.alreadyDue + result.inFlight + result.fresh + result.unavailable;
      observe("plaid_webhook_received", 200, {
        code,
        matchedItemCount: matched,
        requestedItemCount: result.requested,
        source: matched === 0 ? "unknown_item" : "sync_requested",
      });
      return context.body(null, 200);
    } catch {
      observe("plaid_webhook_rejected", 503, { code: "sync_request_failed" });
      return context.body(null, 503);
    }
  });
}
