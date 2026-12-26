import type { TwilioConnector } from "@personal-os/connectors";
import { type Database, textingConnections, users } from "@personal-os/database";
import { validateInvitationInputSchema, waitlistPhoneSchema } from "@personal-os/domain";
import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "../errors.js";
import { createFixedWindowRateLimiter } from "../rate-limit.js";
import { decryptJson, encryptJson, hashToken } from "../security.js";
import { textingPhoneFingerprint } from "../texting/security.js";

export const invitationPhoneInput = validateInvitationInputSchema.extend({
  phone: waitlistPhoneSchema,
});
export const invitationPhoneChallenge = z.object({ challenge: z.string() });

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export async function assertPhoneAvailable(
  tx: Transaction,
  phone: string,
  key: string,
  ownerId?: string,
) {
  const fingerprint = textingPhoneFingerprint(phone, key);
  // Serialize both ownership paths until the new account or texting connection commits.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${fingerprint}, 0))`);
  const account = await tx.query.users.findFirst({
    columns: { id: true },
    where: and(
      eq(users.verifiedPhoneFingerprint, fingerprint),
      ownerId ? ne(users.id, ownerId) : undefined,
    ),
  });
  const connection = await tx.query.textingConnections.findFirst({
    columns: { id: true },
    where: and(
      eq(textingConnections.phoneFingerprint, fingerprint),
      ne(textingConnections.state, "disconnected"),
      ownerId ? ne(textingConnections.userId, ownerId) : undefined,
    ),
  });
  if (account || connection) throw new AppError("conflict", "This phone is already in use.");
}

function isMissingVerification(error: unknown) {
  if (typeof error !== "object" || error === null) return false;
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 404 || code === 20404;
}

type Challenge = {
  purpose: string;
  inviteHash: string;
  phone: string;
  sid: string;
  expires: number;
};

export function invitationPhoneVerification(
  twilio: TwilioConnector | undefined,
  key: string,
  now: () => Date,
) {
  const sends = createFixedWindowRateLimiter({
    maxRequests: 3,
    windowMs: 15 * 60_000,
    now: () => now().getTime(),
  });
  function provider() {
    if (!twilio) throw new AppError("service_unavailable", "Phone verification is unavailable.");
    return twilio;
  }
  return {
    async start(inviteCode: string, phone: string) {
      if (
        !sends.check(hashToken(inviteCode)).allowed ||
        !sends.check(textingPhoneFingerprint(phone, key)).allowed
      )
        throw new AppError("rate_limited", "Try again shortly.");
      const { sid } = await provider().startVerification(phone);
      const payload: Challenge = {
        purpose: "waitlist-redemption",
        inviteHash: hashToken(inviteCode),
        phone,
        sid,
        expires: now().getTime() + 600_000,
      };
      return Buffer.from(JSON.stringify(encryptJson(payload, key))).toString("base64url");
    },
    async confirm(inviteCode: string, token: string, code: string) {
      const invalid = () =>
        new AppError("invalid_request", "Request a new phone verification code.");
      let challenge: Challenge;
      try {
        challenge = decryptJson(JSON.parse(Buffer.from(token, "base64url").toString()), key);
      } catch {
        throw invalid();
      }
      if (
        challenge.purpose !== "waitlist-redemption" ||
        challenge.inviteHash !== hashToken(inviteCode) ||
        challenge.expires <= now().getTime()
      )
        throw invalid();
      let status: Awaited<ReturnType<TwilioConnector["checkVerification"]>>;
      try {
        status = await provider().checkVerification(challenge.sid, code);
      } catch (error) {
        // Verify deletes a verification once it is approved, expired or exhausted.
        // That challenge can never succeed; other provider failures stay errors.
        if (isMissingVerification(error)) throw invalid();
        throw error;
      }
      if (status !== "approved")
        throw new AppError("invalid_request", "Check the verification code and try again.");
      return challenge.phone;
    },
  };
}
