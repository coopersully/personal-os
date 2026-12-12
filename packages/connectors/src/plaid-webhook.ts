import { createHash, createPublicKey, timingSafeEqual, verify } from "node:crypto";
import { z } from "zod";
import type { PlaidWebhookVerificationKey } from "./plaid.js";

/** Plaid's recommended bound on how old a signed webhook may be when it arrives. */
export const PLAID_WEBHOOK_MAX_AGE_MS = 5 * 60_000;
const maxTokenLength = 4_096;
const keyCacheMs = 24 * 60 * 60_000;
const maxCachedKeys = 16;
/** Unauthenticated requests choose the key id, so lookups of uncached keys are rate bounded. */
const maxKeyLookupsPerMinute = 10;

export type PlaidWebhookRejection =
  | "missing_signature"
  | "malformed_signature"
  | "unsupported_algorithm"
  | "key_unavailable"
  | "key_expired"
  | "invalid_signature"
  | "stale"
  | "body_mismatch";

export type PlaidWebhookVerification =
  | { ok: true }
  | {
      ok: false;
      reason: PlaidWebhookRejection;
      /** True only when Plaid should redeliver: nohmi could not reach Plaid for the key. */
      retryable: boolean;
    };

const headerSchema = z.object({
  alg: z.string(),
  kid: z.string().min(1).max(256),
});
const claimsSchema = z.object({
  iat: z.number().int().nonnegative(),
  request_body_sha256: z.string().regex(/^[a-f0-9]{64}$/u),
});

function decodeSegment(segment: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/u.test(segment)) return null;
  return Buffer.from(segment, "base64url");
}

function decodeJson(segment: string): unknown {
  const bytes = decodeSegment(segment);
  if (!bytes) return null;
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * Verifies the `Plaid-Verification` JWT against the exact request bytes: an ES256 signature by a
 * key Plaid serves for the token's `kid`, an issue time within five minutes, and a SHA-256 of the
 * raw body. Keys are cached in memory only; a lost cache costs one key lookup.
 */
export function createPlaidWebhookVerifier(options: {
  fetchKey: (keyId: string) => Promise<PlaidWebhookVerificationKey>;
  now: () => Date;
}) {
  const cache = new Map<string, { fetchedAt: number; key: PlaidWebhookVerificationKey }>();
  const pending = new Map<string, Promise<PlaidWebhookVerificationKey>>();
  let lookups: number[] = [];

  async function key(keyId: string): Promise<PlaidWebhookVerificationKey> {
    const nowMs = options.now().getTime();
    const cached = cache.get(keyId);
    if (cached && nowMs - cached.fetchedAt < keyCacheMs && cached.key.expiredAt === null)
      return cached.key;
    // Concurrent deliveries share only the key fetch. Each body and signature is checked separately.
    const active = pending.get(keyId);
    if (active) return active;
    lookups = lookups.filter((at) => nowMs - at < 60_000);
    if (lookups.length >= maxKeyLookupsPerMinute)
      throw new Error("Plaid webhook key lookups are rate limited.");
    lookups.push(nowMs);
    const lookup = options.fetchKey(keyId);
    pending.set(keyId, lookup);
    try {
      const fetched = await lookup;
      cache.delete(keyId);
      if (cache.size >= maxCachedKeys) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(keyId, { fetchedAt: nowMs, key: fetched });
      return fetched;
    } finally {
      pending.delete(keyId);
    }
  }

  function reject(reason: PlaidWebhookRejection, retryable = false): PlaidWebhookVerification {
    return { ok: false, reason, retryable };
  }

  return {
    async verify(input: {
      body: Uint8Array;
      signature: string | undefined;
    }): Promise<PlaidWebhookVerification> {
      const token = input.signature?.trim();
      if (!token) return reject("missing_signature");
      if (token.length > maxTokenLength) return reject("malformed_signature");
      const parts = token.split(".");
      if (parts.length !== 3) return reject("malformed_signature");
      const [encodedHeader = "", encodedClaims = "", encodedSignature = ""] = parts;
      const header = headerSchema.safeParse(decodeJson(encodedHeader));
      if (!header.success) return reject("malformed_signature");
      // Pin the algorithm before any key is fetched: never let the token choose it.
      if (header.data.alg !== "ES256") return reject("unsupported_algorithm");
      const claims = claimsSchema.safeParse(decodeJson(encodedClaims));
      const signature = decodeSegment(encodedSignature);
      if (!claims.success || !signature || signature.length !== 64)
        return reject("malformed_signature");

      // Cheap checks first: a replayed or reshaped request never costs a key lookup.
      const ageMs = options.now().getTime() - claims.data.iat * 1_000;
      if (ageMs > PLAID_WEBHOOK_MAX_AGE_MS || ageMs < -PLAID_WEBHOOK_MAX_AGE_MS)
        return reject("stale");
      const expected = Buffer.from(claims.data.request_body_sha256, "hex");
      const actual = createHash("sha256").update(input.body).digest();
      if (!timingSafeEqual(expected, actual)) return reject("body_mismatch");

      let jwk: PlaidWebhookVerificationKey;
      try {
        jwk = await key(header.data.kid);
      } catch {
        return reject("key_unavailable", true);
      }
      // A rotated key still verifies what it signed before it expired, never after.
      if (jwk.expiredAt !== null && claims.data.iat >= jwk.expiredAt) return reject("key_expired");
      let valid = false;
      try {
        valid = verify(
          "sha256",
          Buffer.from(`${encodedHeader}.${encodedClaims}`),
          {
            dsaEncoding: "ieee-p1363",
            key: createPublicKey({
              format: "jwk",
              key: { crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y },
            }),
          },
          signature,
        );
      } catch {
        valid = false;
      }
      if (!valid) return reject("invalid_signature");
      return { ok: true };
    },
  };
}

export type PlaidWebhookVerifier = ReturnType<typeof createPlaidWebhookVerifier>;

/** The fields nohmi reads from a verified Plaid webhook; anything else is ignored. */
export const plaidWebhookPayloadSchema = z.object({
  environment: z.string().max(32).optional(),
  item_id: z.string().min(1).max(256).optional(),
  webhook_code: z.string().min(1).max(64),
  webhook_type: z.string().min(1).max(64),
});
export type PlaidWebhookPayload = z.infer<typeof plaidWebhookPayloadSchema>;

/** Transaction webhook codes that mean "new data may be ready; run /transactions/sync". */
export const plaidTransactionSyncWebhookCodes: ReadonlySet<string> = new Set([
  "SYNC_UPDATES_AVAILABLE",
  "DEFAULT_UPDATE",
  "INITIAL_UPDATE",
  "HISTORICAL_UPDATE",
  "TRANSACTIONS_REMOVED",
]);
