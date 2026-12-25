import type {
  GoogleConnector,
  GoogleCredentials,
  PlaidConnector,
  XConnector,
  XCredentials,
} from "@personal-os/connectors";
import {
  calendarAccounts,
  credentialRevocations,
  type Database,
  type EncryptedCredentials,
  financeAccounts,
  financeConversationBatches,
  financeProviderItems,
  invitations,
  textInboundDeliveries,
  textingConsentEvents,
  users,
  waitlistEmailChallenges,
  waitlistEntries,
  xBookmarkAccounts,
} from "@personal-os/database";
import type { DeleteAccountInput } from "@personal-os/domain";
import { and, asc, eq, inArray, isNotNull, lte, ne, or, sql } from "drizzle-orm";
import { AppError } from "./errors.js";
import { decryptJson, encryptJson, verifyPassword } from "./security.js";
import { transactionWithRetry } from "./transaction-retry.js";

type Revocation =
  | { provider: "google"; credentials: GoogleCredentials }
  | { provider: "plaid"; credentials: { accessToken: string } }
  | { provider: "x"; credentials: XCredentials };

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** How long a provider that keeps failing is retried before its stored access is erased anyway. */
const KEEP_TRYING_MS = 30 * DAY;
/** Longer than a provider call can take, so a pass that dies mid-call is picked up again. */
const CLAIM_MS = 5 * MINUTE;
const LONGEST_WAIT_MS = 6 * 60 * MINUTE;

export function createAccountDeletionService(options: {
  db: Database;
  encryptionKey: string;
  google: Pick<GoogleConnector, "revokeAccess">;
  now: () => Date;
  plaid: Pick<PlaidConnector, "removeItem"> | undefined;
  x: Pick<XConnector, "revokeAccess">;
}) {
  const { db, encryptionKey, now } = options;

  function readable<T>(stored: EncryptedCredentials): T | null {
    try {
      return decryptJson<T>(stored, encryptionKey);
    } catch {
      // Access that cannot be read cannot be withdrawn, and must not keep an account alive.
      return null;
    }
  }

  /** Every token a provider still honors for this person. App passwords have nothing to call. */
  async function heldAccess(
    tx: Parameters<Parameters<Database["transaction"]>[0]>[0],
    userId: string,
  ): Promise<Revocation[]> {
    const found = new Map<string, Revocation>();
    const accounts = await tx
      .select({
        credentials: calendarAccounts.encryptedCredentials,
        providerAccountId: calendarAccounts.providerAccountId,
      })
      .from(calendarAccounts)
      .where(and(eq(calendarAccounts.userId, userId), eq(calendarAccounts.provider, "google")))
      .orderBy(asc(calendarAccounts.id))
      .for("update");
    for (const account of accounts) {
      const credentials = account.credentials && readable<GoogleCredentials>(account.credentials);
      if (!credentials) continue;
      // Google withdraws the whole grant, so it would also cut off anyone else who connected
      // this same Google account to their own nohmi account.
      if (account.providerAccountId) {
        const [shared] = await tx
          .select({ id: calendarAccounts.id })
          .from(calendarAccounts)
          .where(
            and(
              eq(calendarAccounts.provider, "google"),
              eq(calendarAccounts.providerAccountId, account.providerAccountId),
              ne(calendarAccounts.userId, userId),
              isNotNull(calendarAccounts.encryptedCredentials),
            ),
          )
          .limit(1);
        if (shared) continue;
      }
      found.set(`google:${credentials.refreshToken || credentials.accessToken}`, {
        provider: "google",
        credentials,
      });
    }
    const banks = [
      ...(await tx
        .select({ credentials: financeProviderItems.encryptedCredentials })
        .from(financeProviderItems)
        .where(eq(financeProviderItems.userId, userId))
        .for("update")),
      // Accounts linked before banks had their own record can still hold the only copy.
      ...(await tx
        .select({ credentials: financeAccounts.encryptedCredentials })
        .from(financeAccounts)
        .where(
          and(eq(financeAccounts.userId, userId), isNotNull(financeAccounts.encryptedCredentials)),
        )
        .for("update")),
    ];
    for (const bank of banks) {
      const accessToken =
        bank.credentials && readable<{ accessToken?: unknown }>(bank.credentials)?.accessToken;
      if (typeof accessToken === "string" && accessToken)
        found.set(`plaid:${accessToken}`, { provider: "plaid", credentials: { accessToken } });
    }
    for (const account of await tx
      .select({ credentials: xBookmarkAccounts.encryptedCredentials })
      .from(xBookmarkAccounts)
      .where(eq(xBookmarkAccounts.userId, userId))
      .for("update")) {
      const credentials = readable<XCredentials>(account.credentials);
      if (credentials)
        found.set(`x:${credentials.refreshToken || credentials.accessToken}`, {
          provider: "x",
          credentials,
        });
    }
    return [...found.values()];
  }

  async function revoke(revocation: Revocation): Promise<void> {
    // A server without the provider's keys throws, so the row waits for one that has them.
    if (revocation.provider === "google") {
      if (!options.google.revokeAccess) throw new Error("Google revocation is unavailable.");
      return options.google.revokeAccess(revocation.credentials);
    }
    if (revocation.provider === "x") {
      if (!options.x.revokeAccess) throw new Error("X revocation is unavailable.");
      return options.x.revokeAccess(revocation.credentials);
    }
    if (!options.plaid?.removeItem) throw new Error("Plaid revocation is unavailable.");
    return options.plaid.removeItem(revocation.credentials.accessToken);
  }

  return {
    /**
     * Erases the person and everything they own in one transaction. Deleting the user row cascades
     * to every table they own; the rest here has no owner to cascade from. Access held at Google,
     * Plaid and X is handed to `credential_revocations` in the same transaction, so a provider
     * outage neither blocks the deletion nor leaves the access behind.
     */
    async deleteAccount(userId: string, input: DeleteAccountInput): Promise<void> {
      const [account] = await db
        .select({ passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      // Never 401: the apps read that as this session having ended.
      const wrongPassword = () => new AppError("forbidden", "That password is incorrect.");
      if (!account || !(await verifyPassword(input.password, account.passwordHash)))
        throw wrongPassword();
      await transactionWithRetry(db, async (tx) => {
        const [user] = await tx
          .select({ email: users.email, passwordHash: users.passwordHash })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1)
          .for("update");
        if (!user || user.passwordHash !== account.passwordHash) throw wrongPassword();

        const access = await heldAccess(tx, userId);
        const at = now();
        if (access.length)
          await tx.insert(credentialRevocations).values(
            access.map(({ provider, credentials }) => ({
              provider,
              encryptedCredentials: encryptJson(credentials, encryptionKey),
              nextAttemptAt: at,
              expiresAt: new Date(at.getTime() + KEEP_TRYING_MS),
            })),
          );

        // These point at a schedule without cascading from it, so they have to go first.
        await tx
          .delete(financeConversationBatches)
          .where(eq(financeConversationBatches.userId, userId));
        // A number that texted STOP stays blocked for whoever uses it next. Only that one event is
        // kept, as a keyed fingerprint with no owner; the person's other texting history goes.
        await tx.execute(sql`
          DELETE FROM ${textingConsentEvents} event
          WHERE event.user_id = ${userId} AND NOT (
            event.kind IN ('provider_stop', 'provider_block') AND NOT EXISTS (
              SELECT 1 FROM ${textingConsentEvents} later
              WHERE later.phone_fingerprint = event.phone_fingerprint
                AND later.kind IN ('provider_stop', 'provider_start', 'provider_block')
                AND (later.occurred_at, later.kind <> 'provider_start', later.created_at, later.id)
                  > (event.occurred_at, true, event.created_at, event.id)))`);
        await tx
          .update(textingConsentEvents)
          .set({ providerEventId: null })
          .where(eq(textingConsentEvents.userId, userId));
        await tx.delete(textInboundDeliveries).where(eq(textInboundDeliveries.userId, userId));
        await tx.delete(waitlistEntries).where(eq(waitlistEntries.email, user.email));
        await tx
          .delete(waitlistEmailChallenges)
          .where(eq(waitlistEmailChallenges.email, user.email));
        await tx
          .delete(invitations)
          .where(or(eq(invitations.redeemedByUserId, userId), eq(invitations.email, user.email)));
        await tx.delete(users).where(eq(users.id, userId));
      });
    },

    /** One pass over the access deleted accounts left at a provider. */
    async revokeCredentials(): Promise<{ failed: number; expired: number }> {
      const at = now();
      const expired = await db
        .delete(credentialRevocations)
        .where(lte(credentialRevocations.expiresAt, at))
        .returning({ id: credentialRevocations.id });
      const claimed = await db
        .update(credentialRevocations)
        .set({
          attempts: sql`${credentialRevocations.attempts} + 1`,
          nextAttemptAt: new Date(at.getTime() + CLAIM_MS),
        })
        .where(
          inArray(
            credentialRevocations.id,
            db
              .select({ id: credentialRevocations.id })
              .from(credentialRevocations)
              .where(lte(credentialRevocations.nextAttemptAt, at))
              .orderBy(asc(credentialRevocations.nextAttemptAt))
              .limit(10)
              .for("update", { skipLocked: true }),
          ),
        )
        .returning();
      const outcomes = await Promise.all(
        claimed.map(async (row) => {
          try {
            await revoke({
              provider: row.provider,
              credentials: decryptJson(row.encryptedCredentials, encryptionKey),
            } as Revocation);
          } catch {
            const wait = Math.min(2 ** row.attempts * MINUTE, LONGEST_WAIT_MS);
            await db
              .update(credentialRevocations)
              .set({ nextAttemptAt: new Date(now().getTime() + wait) })
              .where(eq(credentialRevocations.id, row.id));
            return false;
          }
          await db.delete(credentialRevocations).where(eq(credentialRevocations.id, row.id));
          return true;
        }),
      );
      return { failed: outcomes.filter((done) => !done).length, expired: expired.length };
    },
  };
}
