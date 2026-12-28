import type {
  DropboxConnector,
  DropboxCredentials,
  GoogleConnector,
  GoogleCredentials,
  PlaidConnector,
  XConnector,
  XCredentials,
} from "@personal-os/connectors";
import {
  calendarAccounts,
  cloudStorageAccounts,
  credentialRevocations,
  type Database,
  type EncryptedCredentials,
  financeAccountConnections,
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
import { AppError } from "../errors.js";
import { decryptJson, encryptJson, verifyPassword } from "../security.js";
import { transactionWithRetry } from "../transaction-retry.js";

type Revocation =
  | { provider: "google"; credentials: GoogleCredentials & { providerAccountId?: string | null } }
  | { provider: "plaid"; credentials: { accessToken: string } }
  | { provider: "dropbox"; credentials: DropboxCredentials }
  | { provider: "x"; credentials: XCredentials };

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** How long a provider that keeps failing is retried before its stored access is erased anyway. */
export const KEEP_REVOKING_MS = 30 * DAY;
/** Longer than a provider call can take, so a pass that dies mid-call is picked up again. */
const CLAIM_MS = 5 * MINUTE;
const LONGEST_WAIT_MS = 6 * 60 * MINUTE;

export function createAccountDeletionService(options: {
  db: Database;
  dropbox: Pick<DropboxConnector, "revokeAccess">;
  encryptionKey: string;
  google: Pick<GoogleConnector, "revokeAccess">;
  now: () => Date;
  plaid: Pick<PlaidConnector, "removeItem"> | undefined;
  x: Pick<XConnector, "revokeAccess">;
}) {
  const { db, encryptionKey, now } = options;

  /** Google ends a whole grant at once, so it stays while anyone else's nohmi uses the account. */
  async function googleStillUsed(
    executor: Pick<Database, "select">,
    providerAccountId: string,
    exceptUserId?: string,
  ): Promise<boolean> {
    const [holder] = await executor
      .select({ id: calendarAccounts.id })
      .from(calendarAccounts)
      .where(
        and(
          eq(calendarAccounts.provider, "google"),
          eq(calendarAccounts.providerAccountId, providerAccountId),
          exceptUserId ? ne(calendarAccounts.userId, exceptUserId) : undefined,
          isNotNull(calendarAccounts.encryptedCredentials),
        ),
      )
      .limit(1);
    if (holder) return true;
    const [storage] = await executor
      .select({ id: cloudStorageAccounts.id })
      .from(cloudStorageAccounts)
      .where(
        and(
          eq(cloudStorageAccounts.provider, "google"),
          eq(cloudStorageAccounts.providerAccountId, providerAccountId),
          exceptUserId ? ne(cloudStorageAccounts.userId, exceptUserId) : undefined,
        ),
      )
      .limit(1);
    return !!storage;
  }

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
    const mailAccounts = await tx
      .select({
        credentials: calendarAccounts.encryptedCredentials,
        providerAccountId: calendarAccounts.providerAccountId,
      })
      .from(calendarAccounts)
      .where(and(eq(calendarAccounts.userId, userId), eq(calendarAccounts.provider, "google")))
      .orderBy(asc(calendarAccounts.providerAccountId), asc(calendarAccounts.id))
      .for("update");
    const storageAccounts = await tx
      .select({
        credentials: cloudStorageAccounts.encryptedCredentials,
        provider: cloudStorageAccounts.provider,
        providerAccountId: cloudStorageAccounts.providerAccountId,
      })
      .from(cloudStorageAccounts)
      .where(
        and(
          eq(cloudStorageAccounts.userId, userId),
          isNotNull(cloudStorageAccounts.encryptedCredentials),
        ),
      )
      .orderBy(asc(cloudStorageAccounts.providerAccountId), asc(cloudStorageAccounts.id))
      .for("update");
    for (const { credentials: stored, provider } of storageAccounts) {
      const credentials =
        provider === "dropbox" && stored ? readable<DropboxCredentials>(stored) : null;
      if (credentials)
        found.set(`dropbox:${credentials.refreshToken}`, { provider: "dropbox", credentials });
    }
    for (const account of [
      ...mailAccounts,
      ...storageAccounts.filter(({ provider }) => provider === "google"),
    ].sort((left, right) =>
      // One order for everyone, so two people who share accounts never wait on each other.
      (left.providerAccountId ?? "").localeCompare(right.providerAccountId ?? ""),
    )) {
      const credentials = account.credentials && readable<GoogleCredentials>(account.credentials);
      if (!credentials) continue;
      const { providerAccountId } = account;
      if (providerAccountId) {
        // Two people who share an account and delete together must not each count on the other.
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtextextended(${`google-grant:${providerAccountId}`}, 0))`,
        );
        if (await googleStillUsed(tx, providerAccountId, userId)) continue;
      }
      found.set(`google:${credentials.refreshToken || credentials.accessToken}`, {
        provider: "google",
        credentials: { ...credentials, providerAccountId },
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
      // A bank whose sign-in finished but whose setup did not is held only here.
      ...(await tx
        .select({ credentials: financeAccountConnections.encryptedHandoffState })
        .from(financeAccountConnections)
        .where(
          and(
            eq(financeAccountConnections.userId, userId),
            isNotNull(financeAccountConnections.encryptedHandoffState),
          ),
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
      const { providerAccountId, ...credentials } = revocation.credentials;
      // Someone may have connected this account since it was queued. Their access stays.
      if (providerAccountId && (await googleStillUsed(db, providerAccountId))) return;
      return options.google.revokeAccess(credentials);
    }
    if (revocation.provider === "dropbox")
      return options.dropbox.revokeAccess(revocation.credentials);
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
          .select({
            email: users.email,
            emailVerifiedAt: users.emailVerifiedAt,
            passwordHash: users.passwordHash,
          })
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
              expiresAt: new Date(at.getTime() + KEEP_REVOKING_MS),
            })),
          );

        // These point at a schedule without cascading from it, so they have to go first.
        await tx
          .delete(financeConversationBatches)
          .where(eq(financeConversationBatches.userId, userId));
        // Someone who opted back in also undoes an older STOP left behind by a deleted account.
        await tx.execute(sql`
          DELETE FROM ${textingConsentEvents} event
          WHERE event.user_id IS NULL AND EXISTS (
            SELECT 1 FROM ${textingConsentEvents} later
            WHERE later.user_id = ${userId}
              AND later.phone_fingerprint = event.phone_fingerprint
              AND later.kind = 'provider_start'
              AND later.occurred_at > event.occurred_at)`);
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
        // An address nobody confirmed may be someone else's, so its records are not this person's.
        const email = user.emailVerifiedAt ? user.email : null;
        if (email) {
          await tx.delete(waitlistEntries).where(eq(waitlistEntries.email, email));
          await tx.delete(waitlistEmailChallenges).where(eq(waitlistEmailChallenges.email, email));
        }
        await tx
          .delete(invitations)
          .where(
            or(
              eq(invitations.redeemedByUserId, userId),
              email ? eq(invitations.email, email) : undefined,
            ),
          );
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
