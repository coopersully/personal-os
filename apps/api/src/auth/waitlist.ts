import {
  type Database,
  users,
  waitlistEmailChallenges,
  waitlistEntries,
} from "@personal-os/database";
import { emailAddressSchema } from "@personal-os/domain";
import { and, eq, gt, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import type { EmailDelivery } from "../email-delivery.js";
import { AppError } from "../errors.js";
import { createFixedWindowRateLimiter } from "../rate-limit.js";
import { encryptJson, generateToken, hashToken } from "../security.js";
import { textingPhoneFingerprint } from "../texting/security.js";
import type { AppDependencies } from "../types.js";

// PostgreSQL text cannot store NUL; reject it as invalid input before any send or insert.
const storableText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !value.includes("\0"), "Remove unsupported characters.");

export const waitlistInput = z.object({
  firstName: storableText(100),
  lastName: storableText(100),
  email: z.string().trim().max(254).pipe(emailAddressSchema),
  intendedUse: storableText(2000),
});

export const waitlistConfirmInput = z.object({ token: z.string().min(1).max(128) });

export async function purgeWaitlistChallenges(db: Database, now: Date) {
  await db.delete(waitlistEmailChallenges).where(lte(waitlistEmailChallenges.expiresAt, now));
}

/** Finish the 0222 transition using the API's encryption key before opening the listener. */
export async function sealLegacySignupPhones(db: Database, key: string) {
  for (;;) {
    const sealed = await db.transaction(async (tx) => {
      const rows = await tx
        .select({ id: users.id, phone: users.verifiedPhone })
        .from(users)
        .where(isNotNull(users.verifiedPhone))
        .orderBy(users.id)
        .limit(100)
        .for("update");
      for (const row of rows) {
        if (row.phone === null) continue;
        await tx
          .update(users)
          .set({
            encryptedVerifiedPhone: encryptJson({ e164: row.phone }, key),
            verifiedPhoneFingerprint: textingPhoneFingerprint(row.phone, key),
            verifiedPhone: null,
          })
          .where(eq(users.id, row.id));
      }
      return rows.length;
    });
    if (sealed < 100) return;
  }
}

export function createWaitlist(deps: AppDependencies, email: EmailDelivery, now: () => Date) {
  const perRecipient = createFixedWindowRateLimiter({
    maxRequests: 3,
    windowMs: 15 * 60_000,
    now: () => now().getTime(),
  });
  return {
    async request(entry: z.infer<typeof waitlistInput>) {
      // The emailed link needs the browser confirmation page. Keep intake closed until
      // the release that ships that page turns it on.
      if (!deps.config.waitlistRequests)
        throw new AppError("service_unavailable", "The waitlist is not open yet.");
      if (!deps.email && !(deps.config.emailFrom && deps.config.resendApiKey))
        throw new AppError("service_unavailable", "Email delivery is unavailable.");
      if (!perRecipient.check(hashToken(entry.email)).allowed)
        throw new AppError("rate_limited", "Too many requests. Try again in 15 minutes.");
      const token = generateToken("waitlist");
      const current = now();
      await deps.db.insert(waitlistEmailChallenges).values({
        ...entry,
        tokenHash: hashToken(token),
        expiresAt: new Date(current.getTime() + 30 * 60_000),
      });
      const url = new URL("/welcome/", deps.config.appBaseUrl);
      url.hash = "waitlist-confirm=" + token;
      try {
        await email.send({
          to: entry.email,
          subject: "Confirm your nohmi waitlist request",
          text: `Confirm your email to join the nohmi waitlist. This link expires in 30 minutes.\n\n${url.href}`,
          html: `<p><a href="${url.href}">Confirm your waitlist request</a></p><p>This link expires in 30 minutes.</p>`,
        });
      } catch {
        await deps.db
          .delete(waitlistEmailChallenges)
          .where(eq(waitlistEmailChallenges.tokenHash, hashToken(token)));
        throw new AppError("service_unavailable", "Couldn’t send your confirmation email.");
      }
    },
    async confirm(token: string) {
      const current = now();
      await deps.db.transaction(async (tx) => {
        const [entry] = await tx
          .delete(waitlistEmailChallenges)
          .where(
            and(
              eq(waitlistEmailChallenges.tokenHash, hashToken(token)),
              gt(waitlistEmailChallenges.expiresAt, current),
            ),
          )
          .returning();
        if (!entry) throw new AppError("invalid_request", "Request a new confirmation email.");
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${"waitlist-email:" + entry.email}, 0))`,
        );
        const account = await tx.query.users.findFirst({
          columns: { id: true },
          where: eq(users.email, entry.email),
        });
        if (account) return;
        const profile = {
          firstName: entry.firstName,
          lastName: entry.lastName,
          intendedUse: entry.intendedUse,
          verifiedAt: current,
          phone: null,
        };
        await tx
          .insert(waitlistEntries)
          .values({ email: entry.email, ...profile })
          .onConflictDoUpdate({
            target: waitlistEntries.email,
            set: profile,
            setWhere: isNull(waitlistEntries.verifiedAt),
          });
      });
    },
  };
}
