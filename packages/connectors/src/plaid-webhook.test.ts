import { createHash, generateKeyPairSync, type KeyObject, sign } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { PlaidWebhookVerificationKey } from "./plaid.js";
import { createPlaidWebhookVerifier, plaidWebhookPayloadSchema } from "./plaid-webhook.js";

const now = new Date("2026-12-05T12:00:00.000Z");
const iat = Math.floor(now.getTime() / 1000);

function signingKey(kid = "key-1", expiredAt: number | null = null) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const key: PlaidWebhookVerificationKey = {
    alg: "ES256",
    createdAt: iat - 86_400,
    crv: "P-256",
    expiredAt,
    kid,
    kty: "EC",
    x: String(jwk.x),
    y: String(jwk.y),
  };
  return { key, privateKey };
}

function encode(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function token(
  privateKey: KeyObject,
  body: string,
  options: { alg?: string; iat?: number; kid?: string; hash?: string } = {},
) {
  const header = encode({ alg: options.alg ?? "ES256", kid: options.kid ?? "key-1", typ: "JWT" });
  const claims = encode({
    iat: options.iat ?? iat,
    request_body_sha256: options.hash ?? createHash("sha256").update(body).digest("hex"),
  });
  const signature = sign("sha256", Buffer.from(`${header}.${claims}`), {
    dsaEncoding: "ieee-p1363",
    key: privateKey,
  }).toString("base64url");
  return `${header}.${claims}.${signature}`;
}

const body = JSON.stringify({
  environment: "sandbox",
  item_id: "item-1",
  webhook_code: "SYNC_UPDATES_AVAILABLE",
  webhook_type: "TRANSACTIONS",
});

function verifier(keys: PlaidWebhookVerificationKey[], clock = () => now) {
  const fetchKey = vi.fn(async (kid: string) => {
    const found = keys.find((key) => key.kid === kid);
    if (!found) throw new Error("unknown key");
    return found;
  });
  return { fetchKey, verifier: createPlaidWebhookVerifier({ fetchKey, now: clock }) };
}

describe("Plaid webhook verification", () => {
  it("accepts a fresh ES256 token whose hash matches the exact body and caches the key", async () => {
    const { key, privateKey } = signingKey();
    const { fetchKey, verifier: subject } = verifier([key]);
    const signature = token(privateKey, body);
    await expect(subject.verify({ body: Buffer.from(body), signature })).resolves.toEqual({
      ok: true,
    });
    await expect(subject.verify({ body: Buffer.from(body), signature })).resolves.toEqual({
      ok: true,
    });
    expect(fetchKey).toHaveBeenCalledTimes(1);
  });

  it("rejects missing, malformed and algorithm-swapped tokens without a key lookup", async () => {
    const { key, privateKey } = signingKey();
    const { fetchKey, verifier: subject } = verifier([key]);
    const bytes = Buffer.from(body);
    await expect(subject.verify({ body: bytes, signature: undefined })).resolves.toMatchObject({
      reason: "missing_signature",
    });
    await expect(subject.verify({ body: bytes, signature: "a.b" })).resolves.toMatchObject({
      reason: "malformed_signature",
    });
    await expect(
      subject.verify({ body: bytes, signature: "x".repeat(5_000) }),
    ).resolves.toMatchObject({ reason: "malformed_signature" });
    await expect(
      subject.verify({ body: bytes, signature: `${encode({ alg: "none", kid: "key-1" })}.e30.` }),
    ).resolves.toMatchObject({ reason: "unsupported_algorithm" });
    await expect(
      subject.verify({ body: bytes, signature: token(privateKey, body, { alg: "HS256" }) }),
    ).resolves.toMatchObject({ reason: "unsupported_algorithm" });
    await expect(
      subject.verify({ body: bytes, signature: `${encode({ alg: "ES256", kid: "k" })}.!!.sig` }),
    ).resolves.toMatchObject({ reason: "malformed_signature" });
    expect(fetchKey).not.toHaveBeenCalled();
  });

  it("rejects a changed body and stale or future tokens before fetching a key", async () => {
    const { key, privateKey } = signingKey();
    const { fetchKey, verifier: subject } = verifier([key]);
    const signature = token(privateKey, body);
    await expect(
      subject.verify({ body: Buffer.from(`${body} `), signature }),
    ).resolves.toMatchObject({ reason: "body_mismatch", retryable: false });
    await expect(
      subject.verify({
        body: Buffer.from(body),
        signature: token(privateKey, body, { iat: iat - 301 }),
      }),
    ).resolves.toMatchObject({ reason: "stale" });
    await expect(
      subject.verify({
        body: Buffer.from(body),
        signature: token(privateKey, body, { iat: iat + 301 }),
      }),
    ).resolves.toMatchObject({ reason: "stale" });
    expect(fetchKey).not.toHaveBeenCalled();
  });

  it("rejects a signature by a different key and a token signed after its key expired", async () => {
    const served = signingKey("key-1");
    const forger = signingKey("key-1");
    const { verifier: subject } = verifier([served.key]);
    await expect(
      subject.verify({ body: Buffer.from(body), signature: token(forger.privateKey, body) }),
    ).resolves.toMatchObject({ reason: "invalid_signature", retryable: false });

    const expired = signingKey("key-2", iat - 10);
    const { verifier: rotated } = verifier([expired.key]);
    await expect(
      rotated.verify({
        body: Buffer.from(body),
        signature: token(expired.privateKey, body, { kid: "key-2" }),
      }),
    ).resolves.toMatchObject({ reason: "key_expired" });
    await expect(
      rotated.verify({
        body: Buffer.from(body),
        signature: token(expired.privateKey, body, { iat: iat - 20, kid: "key-2" }),
      }),
    ).resolves.toEqual({ ok: true });
  });

  it("asks Plaid to redeliver when the key cannot be fetched and bounds lookups", async () => {
    const { privateKey } = signingKey();
    const { fetchKey, verifier: subject } = verifier([]);
    for (let index = 0; index < 12; index += 1) {
      await expect(
        subject.verify({
          body: Buffer.from(body),
          signature: token(privateKey, body, { kid: `unknown-${index}` }),
        }),
      ).resolves.toMatchObject({ reason: "key_unavailable", retryable: true });
    }
    expect(fetchKey).toHaveBeenCalledTimes(10);
  });

  it("shares a failed key lookup and verifies each redelivery independently after recovery", async () => {
    const { key, privateKey } = signingKey();
    const { fetchKey, verifier: subject } = verifier([key]);
    const deliveries = Array.from({ length: 10 }, (_, index) => {
      const payload = body.replace("item-1", `item-${index}`);
      return { body: Buffer.from(payload), signature: token(privateKey, payload) };
    });
    fetchKey.mockRejectedValue(new Error("offline"));
    const outage = await Promise.all(deliveries.map(subject.verify));
    for (const result of outage)
      expect(result).toEqual({ ok: false, reason: "key_unavailable", retryable: true });

    fetchKey.mockResolvedValue(key);
    const forged = { body: Buffer.from(body), signature: token(signingKey().privateKey, body) };
    const [invalid, ...recovered] = await Promise.all([forged, ...deliveries].map(subject.verify));
    expect(invalid).toMatchObject({ ok: false, reason: "invalid_signature" });
    expect(recovered).toEqual(deliveries.map(() => ({ ok: true })));
    expect(fetchKey).toHaveBeenCalledTimes(2);
  });

  it("keeps concurrent lookups separate during signing key rotation", async () => {
    const keys = [signingKey("old"), signingKey("new")];
    const { fetchKey, verifier: subject } = verifier(keys.map(({ key }) => key));
    const results = await Promise.all(
      keys.map(({ key, privateKey }) =>
        subject.verify({
          body: Buffer.from(body),
          signature: token(privateKey, body, { kid: key.kid }),
        }),
      ),
    );
    expect(results).toEqual([{ ok: true }, { ok: true }]);
    expect(fetchKey).toHaveBeenCalledTimes(2);
  });

  it("refreshes a cached key after a day", async () => {
    const { key, privateKey } = signingKey();
    let clock = now;
    const { fetchKey, verifier: subject } = verifier([key], () => clock);
    await subject.verify({ body: Buffer.from(body), signature: token(privateKey, body) });
    clock = new Date(now.getTime() + 24 * 60 * 60_000 + 1);
    const later = Math.floor(clock.getTime() / 1000);
    await expect(
      subject.verify({
        body: Buffer.from(body),
        signature: token(privateKey, body, { iat: later }),
      }),
    ).resolves.toEqual({ ok: true });
    expect(fetchKey).toHaveBeenCalledTimes(2);
  });

  it("reads only the bounded webhook routing fields", () => {
    expect(plaidWebhookPayloadSchema.parse({ ...JSON.parse(body), new_transactions: 3 })).toEqual({
      environment: "sandbox",
      item_id: "item-1",
      webhook_code: "SYNC_UPDATES_AVAILABLE",
      webhook_type: "TRANSACTIONS",
    });
  });
});
