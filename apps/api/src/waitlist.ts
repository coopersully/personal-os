import { users, waitlistEmailChallenges, waitlistEntries } from "@personal-os/database";
import { emailAddressSchema } from "@personal-os/domain";
import { and, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import type { EmailDelivery } from "./email-delivery.js";
import { AppError } from "./errors.js";
import { createFixedWindowRateLimiter } from "./rate-limit.js";
import { generateToken, hashToken } from "./security.js";
import type { AppDependencies } from "./types.js";

export const waitlistInput = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  email: z.string().trim().max(254).pipe(emailAddressSchema),
  intendedUse: z.string().trim().min(1).max(2000),
});

export function createWaitlist(deps: AppDependencies, email: EmailDelivery, now: () => Date) {
  const perRecipient = createFixedWindowRateLimiter({
    maxRequests: 3,
    windowMs: 15 * 60_000,
    now: () => now().getTime(),
  });
  return {
    async request(entry: z.infer<typeof waitlistInput>) {
      if (!deps.email && !(deps.config.emailFrom && deps.config.resendApiKey))
        throw new AppError("service_unavailable", "Email delivery is unavailable.");
      if (!perRecipient.check(hashToken(entry.email)).allowed) return;
      const token = generateToken("waitlist");
      const current = now();
      await deps.db
        .delete(waitlistEmailChallenges)
        .where(lte(waitlistEmailChallenges.expiresAt, current));
      await deps.db.insert(waitlistEmailChallenges).values({
        ...entry,
        tokenHash: hashToken(token),
        expiresAt: new Date(current.getTime() + 30 * 60_000),
      });
      const url = new URL("/", deps.config.appBaseUrl);
      url.hash = "waitlist-confirm=" + token;
      await email.send({
        to: entry.email,
        subject: "Confirm your nohmi waitlist request",
        text: `Confirm your email to join the nohmi waitlist. This link expires in 30 minutes.\n\n${url.href}`,
        html: `<p><a href="${url.href}">Confirm your waitlist request</a></p><p>This link expires in 30 minutes.</p>`,
      });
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
