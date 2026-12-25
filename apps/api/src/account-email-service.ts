import { accountEmails, type Database, users } from "@personal-os/database";
import { and, asc, eq, inArray, lte, sql } from "drizzle-orm";

const MINUTE = 60_000;
/** Longer than a send can take, so a pass that dies mid-send is picked up again. */
const CLAIM_MS = 5 * MINUTE;
const LONGEST_WAIT_MS = 30 * MINUTE;
/** Nobody is waiting for a reset link an hour later; a warning is worth sending for days. */
const KEEP_TRYING_MS = { email_changed: 3 * 24 * 60 * MINUTE, password_reset: 60 * MINUTE };

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Account emails nobody waits for: stored with the request, then sent from here and retried. */
export function createAccountEmailService(options: {
  db: Database;
  now: () => Date;
  send: Record<keyof typeof KEEP_TRYING_MS, (address: string) => Promise<void>>;
}) {
  const { db, now } = options;
  return {
    /** Does the same work whether or not the address has an account, so timing says nothing. */
    async requestPasswordReset(email: string): Promise<void> {
      const at = now();
      // A retry of an earlier request would replace the link this one sends.
      await db
        .delete(accountEmails)
        .where(and(eq(accountEmails.kind, "password_reset"), eq(accountEmails.address, email)));
      await db.insert(accountEmails).select(
        db
          .select({
            id: sql<string>`gen_random_uuid()`.as("id"),
            userId: users.id,
            kind: sql<"password_reset">`'password_reset'`.as("kind"),
            address: users.email,
            attempts: sql<number>`0`.as("attempts"),
            nextAttemptAt: sql<Date>`${at.toISOString()}::timestamptz`.as("next_attempt_at"),
            expiresAt:
              sql<Date>`${new Date(at.getTime() + KEEP_TRYING_MS.password_reset).toISOString()}::timestamptz`.as(
                "expires_at",
              ),
            createdAt: sql<Date>`${at.toISOString()}::timestamptz`.as("created_at"),
          })
          .from(users)
          .where(eq(users.email, email)),
      );
    },

    /** One pass over the emails that are due. */
    async deliver(): Promise<{ failed: number; expired: number }> {
      const at = now();
      const expired = await db
        .delete(accountEmails)
        .where(lte(accountEmails.expiresAt, at))
        .returning({ id: accountEmails.id });
      const claimed = await db
        .update(accountEmails)
        .set({
          attempts: sql`${accountEmails.attempts} + 1`,
          nextAttemptAt: new Date(at.getTime() + CLAIM_MS),
        })
        .where(
          inArray(
            accountEmails.id,
            db
              .select({ id: accountEmails.id })
              .from(accountEmails)
              .where(lte(accountEmails.nextAttemptAt, at))
              .orderBy(asc(accountEmails.nextAttemptAt))
              .limit(10)
              .for("update", { skipLocked: true }),
          ),
        )
        .returning();
      const outcomes = await Promise.all(
        claimed.map(async (row) => {
          try {
            await options.send[row.kind](row.address);
          } catch {
            const wait = Math.min(2 ** (row.attempts - 1) * MINUTE, LONGEST_WAIT_MS);
            await db
              .update(accountEmails)
              .set({ nextAttemptAt: new Date(now().getTime() + wait) })
              .where(and(eq(accountEmails.id, row.id), eq(accountEmails.attempts, row.attempts)));
            return false;
          }
          await db.delete(accountEmails).where(eq(accountEmails.id, row.id));
          return true;
        }),
      );
      return { failed: outcomes.filter((sent) => !sent).length, expired: expired.length };
    },
  };
}

/** Tells the address an account just left, in the transaction that moves it. */
export async function queueEmailChangedNotice(
  tx: Transaction,
  userId: string,
  address: string,
  at: Date,
): Promise<void> {
  await tx.insert(accountEmails).values({
    address,
    expiresAt: new Date(at.getTime() + KEEP_TRYING_MS.email_changed),
    kind: "email_changed",
    nextAttemptAt: at,
    userId,
  });
}
