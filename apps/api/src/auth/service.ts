import { randomBytes, randomUUID } from "node:crypto";
import {
  accessTokens,
  accountActionTokens,
  calendarAccounts,
  calendars,
  type Database,
  invitations,
  oauthAuthorizationCodes,
  oauthRefreshTokens,
  sessions,
  users,
  waitlistEntries,
} from "@personal-os/database";
import type {
  AccessScope,
  AccountSetupWorkspace,
  CreateAccessTokenInput,
  CreateInvitationInput,
  CredentialPermissions,
  Invitation,
  LoginInput,
  RegisterInput,
  UpdateAccountSetupInput,
  UpdateUserInput,
  User,
} from "@personal-os/domain";
import { accountEntitlementsSchema, addressSource } from "@personal-os/domain";
import { and, desc, eq, gt, isNotNull, isNull, or, sql } from "drizzle-orm";
import { ensureAgentAccount } from "../agents/account-service.js";
import { activeHostConnectionGrant } from "../agents/automation-host-grant.js";
import { endComputerAccess } from "../computers/access.js";
import { requireDatabaseRecord } from "../database.js";
import { AppError, isUniqueViolation } from "../errors.js";
import {
  emailCode,
  encryptJson,
  generateInvitationCode,
  generateToken,
  hashPassword,
  hashToken,
  secretMatches,
  verifyPassword,
} from "../security.js";
import { serializeUser } from "../serialization.js";
import { textingPhoneFingerprint } from "../texting/security.js";
import { queueEmailChangedNotice } from "./account-email-service.js";
import {
  type AuthenticatedPrincipal,
  accountEntitlementFields,
  accountEntitlements,
  entitledPrincipal,
  listedCredentialPermissions,
  requireCredentialIssuance,
  unrestricted,
} from "./account-entitlements.js";
import { withholdGoogleWorkspaces } from "./google-agent-access.js";
import { assertPhoneAvailable } from "./invitation-phone.js";

/** Fit a display name in the 80-unit registration limit without splitting a code point. */
export function truncateDisplayName(name: string, limit = 80): string {
  let result = "";
  for (const character of name) {
    if (result.length + character.length > limit) break;
    result += character;
  }
  return result;
}

const allScopes = new Set<AccessScope>([
  "knowledge:read",
  "knowledge:write",
  "audit:read",
  "today:read",
  "today:delegate",
  "today:publish",
  "automations:read",
  "automations:write",
  "bookmarks:read",
  "calendar:read",
  "calendar:write",
  "mail:read",
  "mail:write",
  "goals:read",
  "goals:write",
  "notes:read",
  "notes:write",
  "tracking:read",
  "tracking:write",
  "finances:read",
  "finances:write",
  "finances:maintain",
  "reminders:read",
  "reminders:write",
  "storage:read",
  "storage:write",
  "texting:read",
  "texting:write",
  "tasks:read",
  "tasks:write",
]);
const inactiveNewTokenScopes = new Set<AccessScope>(["automations:write"]);
/** Checked when no account matches, so a faster answer never reveals who has one. */
const absentPasswordHash = [
  "scrypt",
  randomBytes(16).toString("base64url"),
  randomBytes(64).toString("base64url"),
].join("$");

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
/** A code is short enough to guess, so it stops working long before the link beside it. */
const EMAIL_LINK_MS = 24 * 60 * 60_000;
const EMAIL_CODE_MS = 30 * 60_000;
type AccountActionPurpose = "email_verification" | "password_reset";

export type ClientMetadata = {
  ipAddress: string | null;
  userAgent: string | null;
};

export type SessionResult = {
  expiresAt: string;
  token: string;
  user: User;
};

export type SessionSummary = {
  createdAt: string;
  expiresAt: string;
  id: string;
  isCurrent: boolean;
  ipAddress: string | null;
  lastSeenAt: string;
  userAgent: string | null;
};

export type AccessTokenSummary = CredentialPermissions & {
  createdAt: string;
  expiresAt: string | null;
  id: string;
  lastUsedAt: string | null;
  name: string;
  revokedAt: string | null;
};

export type CreatedAccessToken = AccessTokenSummary & { token: string };

const accessTokenSummaryFields = {
  createdAt: accessTokens.createdAt,
  expiresAt: accessTokens.expiresAt,
  id: accessTokens.id,
  lastUsedAt: accessTokens.lastUsedAt,
  name: accessTokens.name,
  revokedAt: accessTokens.revokedAt,
  scopes: accessTokens.scopes,
};

function invitationGrants(value: unknown) {
  const result = accountEntitlementsSchema.shape.workspaces.safeParse(value);
  return result.success ? result.data : null;
}

type AuthServiceOptions = {
  db: Database;
  now: () => Date;
  ownerEmails?: readonly string[];
  registrationMode?: "invite" | "open";
  sessionTtlDays: number;
  /** Set by GOOGLE_AGENT_ACCESS_WITHHELD. */
  withholdGoogleFromAgents?: boolean;
};

export function createAuthService(options: AuthServiceOptions) {
  const { db, now, sessionTtlDays } = options;
  const ownerEmails = new Set(options.ownerEmails ?? []);
  const registrationMode = options.registrationMode ?? "invite";
  const agentAccess = async (principal: AuthenticatedPrincipal) =>
    options.withholdGoogleFromAgents ? withholdGoogleWorkspaces(db, principal) : principal;
  /** An owner address counts once the person who holds it has confirmed it. */
  const holdsOwnerEmail = (user: Pick<typeof users.$inferSelect, "email" | "emailVerifiedAt">) =>
    user.emailVerifiedAt !== null && ownerEmails.has(user.email);
  const serializeUserWithCapabilities = (user: typeof users.$inferSelect): User => ({
    ...serializeUser(user),
    entitlementRevision: accountEntitlements(user).revision,
    workspaces: user.workspaceGrants,
    canManageInvitations: holdsOwnerEmail(user) && unrestricted(user.workspaceGrants),
  });

  async function createSession(
    transaction: Transaction,
    row: typeof users.$inferSelect,
    metadata: ClientMetadata,
  ): Promise<SessionResult> {
    const user = serializeUserWithCapabilities(row);
    const token = generateToken("sess");
    const expiresAt = new Date(now().getTime() + sessionTtlDays * 86_400_000);
    await transaction.insert(sessions).values({
      expiresAt,
      ipAddress: metadata.ipAddress,
      tokenHash: hashToken(token),
      userAgent: metadata.userAgent,
      userId: user.id,
    });
    return { expiresAt: expiresAt.toISOString(), token, user };
  }

  /** Null when the account no longer has the address the link is about to be sent to. */
  async function createAccountActionToken(
    userId: string,
    sentTo: string,
    purpose: AccountActionPurpose,
    prefix: "reset" | "verify",
    ttlMs: number,
  ): Promise<string | null> {
    const token = generateToken(prefix);
    const currentTime = now();
    return db.transaction(async (transaction) => {
      // Holds the address still until the link is stored; changing it deletes stored links.
      const [user] = await transaction
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1)
        .for("share");
      if (user?.email !== sentTo) return null;
      await transaction
        .delete(accountActionTokens)
        .where(
          and(
            eq(accountActionTokens.userId, userId),
            eq(accountActionTokens.purpose, purpose),
            isNull(accountActionTokens.usedAt),
          ),
        );
      await transaction.insert(accountActionTokens).values({
        expiresAt: new Date(currentTime.getTime() + ttlMs),
        purpose,
        tokenHash: hashToken(token),
        userId,
      });
      return token;
    });
  }

  async function markEmailVerified(transaction: Transaction, userId: string): Promise<User> {
    const user = requireDatabaseRecord(
      (
        await transaction
          .update(users)
          .set({ emailVerifiedAt: now(), updatedAt: now() })
          .where(eq(users.id, userId))
          .returning()
      )[0],
      "The account could not be verified.",
    );
    return serializeUserWithCapabilities(user);
  }

  // The single-use claim and the account change must commit together.
  async function consumeAccountActionToken(
    transaction: Transaction,
    token: string,
    purpose: AccountActionPurpose,
  ): Promise<string> {
    const currentTime = now();
    const [used] = await transaction
      .update(accountActionTokens)
      .set({ usedAt: currentTime })
      .where(
        and(
          eq(accountActionTokens.tokenHash, hashToken(token)),
          eq(accountActionTokens.purpose, purpose),
          isNull(accountActionTokens.usedAt),
          gt(accountActionTokens.expiresAt, currentTime),
        ),
      )
      .returning({ userId: accountActionTokens.userId });
    if (!used) throw new AppError("invalid_request", "This link is invalid or has expired.");
    return used.userId;
  }

  // Never 401: the apps read that as this session having ended.
  const wrongPassword = () => new AppError("forbidden", "That password is incorrect.");

  /**
   * The password hash that approved moving the account to `input.email`, or null when the address
   * stays the same. A borrowed session must not be enough to take the account.
   */
  async function confirmEmailChange(
    userId: string,
    input: UpdateUserInput,
  ): Promise<string | null> {
    const [current] = await db
      .select({ email: users.email, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!current || current.email === input.email) return null;
    if (!input.currentPassword)
      throw new AppError(
        "forbidden",
        "Enter your password to change your email. If nohmi doesn’t ask for it, update the app.",
      );
    if (!(await verifyPassword(input.currentPassword, current.passwordHash))) throw wrongPassword();
    return current.passwordHash;
  }

  /** Personal tokens, connected agents, sign-ins they have not finished, and their renewals. */
  async function endAgentAccess(transaction: Transaction, userId: string): Promise<void> {
    // Issuing or renewing access holds this row for sharing, so nothing new slips in alongside.
    await transaction
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for("update");
    const at = now();
    await transaction
      .update(oauthAuthorizationCodes)
      .set({ expiresAt: at })
      .where(
        and(
          eq(oauthAuthorizationCodes.userId, userId),
          isNull(oauthAuthorizationCodes.usedAt),
          gt(oauthAuthorizationCodes.expiresAt, at),
        ),
      );
    const ended = await transaction
      .update(accessTokens)
      .set({ revokedAt: at })
      .where(and(eq(accessTokens.userId, userId), isNull(accessTokens.revokedAt)))
      .returning({ connectionId: accessTokens.authorizationConnectionId });
    await endComputerAccess(
      transaction,
      [...new Set(ended.map(({ connectionId }) => connectionId))],
      at,
    );
    await transaction
      .update(oauthRefreshTokens)
      .set({ replacedAt: at })
      .where(and(eq(oauthRefreshTokens.userId, userId), isNull(oauthRefreshTokens.replacedAt)));
  }

  function serializeInvitation(record: typeof invitations.$inferSelect): Invitation {
    return {
      createdAt: record.createdAt.toISOString(),
      email: record.email,
      expiresAt: record.expiresAt.toISOString(),
      id: record.id,
      redeemedAt: record.redeemedAt?.toISOString() ?? null,
      workspaces: record.workspaceGrants,
    };
  }

  return {
    async authenticateAccessToken(
      token: string,
      audience?: string,
      requestId: string = randomUUID(),
      requireExactAudience = false,
    ): Promise<AuthenticatedPrincipal> {
      const currentTime = now();
      const [credential] = await db
        .select({
          token: accessTokens,
          user: accountEntitlementFields,
        })
        .from(accessTokens)
        .innerJoin(users, eq(users.id, accessTokens.userId))
        .where(
          and(
            eq(accessTokens.tokenHash, hashToken(token)),
            audience
              ? requireExactAudience
                ? eq(accessTokens.audience, audience)
                : or(isNull(accessTokens.audience), eq(accessTokens.audience, audience))
              : isNull(accessTokens.audience),
            isNull(accessTokens.revokedAt),
            or(isNull(accessTokens.expiresAt), gt(accessTokens.expiresAt, currentTime)),
          ),
        )
        .limit(1);
      if (!credential) {
        throw new AppError("unauthorized", "The access token is invalid or expired.");
      }
      const record = credential.token;
      const principal = entitledPrincipal(
        {
          actorId: record.id,
          authorizationConnectionId: record.authorizationConnectionId,
          actorType: "agent",
          scopes: new Set(record.scopes),
          userId: record.userId,
        },
        credential.user,
      );
      await db
        .update(accessTokens)
        .set({ lastUsedAt: currentTime })
        .where(eq(accessTokens.id, record.id));
      // Do not provision an agent account as a side effect of a restricted request.
      if (principal.narrowed) return agentAccess(principal);
      await db.transaction((tx) =>
        ensureAgentAccount(
          tx,
          { principal, requestId },
          record.authorizationConnectionId,
          "unknown",
          currentTime,
        ),
      );
      return agentAccess(principal);
    },

    async authenticateSession(token: string): Promise<AuthenticatedPrincipal> {
      const currentTime = now();
      const [record] = await db
        .select({ session: sessions, user: users })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, currentTime)))
        .limit(1);
      if (!record) {
        throw new AppError("unauthorized", "The session is invalid or expired.");
      }
      const principal = entitledPrincipal(
        {
          actorId: record.user.id,
          actorType: "user",
          sessionId: record.session.id,
          scopes: allScopes,
          userId: record.user.id,
        },
        record.user,
      );
      await db
        .update(sessions)
        .set({ lastSeenAt: currentTime })
        .where(eq(sessions.id, record.session.id));
      return principal;
    },

    async createAccessToken(
      userId: string,
      input: CreateAccessTokenInput,
      sessionId?: string,
    ): Promise<CreatedAccessToken> {
      if (input.scopes.some((scope) => inactiveNewTokenScopes.has(scope))) {
        throw new AppError(
          "invalid_request",
          "Legacy automation write access is inactive and cannot be added to new tokens.",
        );
      }
      return db.transaction(async (tx) => {
        (await requireCredentialIssuance(tx, userId, sessionId))(input.scopes);
        const token = generateToken("pos");
        const record = requireDatabaseRecord(
          (
            await tx
              .insert(accessTokens)
              .values({
                expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
                name: input.name,
                scopes: input.scopes,
                tokenHash: hashToken(token),
                userId,
              })
              .returning()
          )[0],
          "The access token could not be created.",
        );
        return { ...serializeAccessToken(record), token };
      });
    },

    async getUser(userId: string): Promise<User> {
      const [record] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
      if (!record) {
        throw new AppError("not_found", "The user was not found.");
      }
      return serializeUserWithCapabilities(record);
    },

    async isOwner(userId: string): Promise<boolean> {
      const [user] = await db
        .select({ email: users.email, emailVerifiedAt: users.emailVerifiedAt })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      return user ? holdsOwnerEmail(user) : false;
    },

    async createInvitation(
      userId: string,
      input: CreateInvitationInput,
    ): Promise<Invitation & { code: string }> {
      // Finances is the one workspace whose routes, alerts and agents were reviewed to run alone.
      if (
        input.workspaces &&
        !unrestricted(input.workspaces) &&
        !(input.workspaces.length === 1 && input.workspaces[0] === "finances")
      )
        throw new AppError(
          "invalid_request",
          "An invitation can open every workspace or only Finances.",
        );
      const code = generateInvitationCode();
      return db.transaction(async (tx) => {
        if (input.email) {
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${"waitlist-email:" + input.email}, 0))`,
          );
          if (
            await tx.query.users.findFirst({
              columns: { id: true },
              where: eq(users.email, input.email),
            })
          )
            throw new AppError("conflict", "An account already exists for this email.");
        }
        // Decide delivery once, under the address lock: the API emails this code only
        // when the address had already confirmed its waitlist request.
        const confirmed =
          input.email &&
          (await tx.query.waitlistEntries.findFirst({
            columns: { email: true },
            where: and(
              eq(waitlistEntries.email, input.email),
              isNotNull(waitlistEntries.verifiedAt),
            ),
          }));
        const [record] = await tx
          .insert(invitations)
          .values({
            codeHash: hashToken(code),
            workspaceGrants: input.workspaces,
            createdByUserId: userId,
            delivery: confirmed ? "waitlist_email" : "manual",
            email: input.email ?? null,
            expiresAt: new Date(now().getTime() + input.expiresInDays * 86_400_000),
          })
          .returning();
        return {
          ...serializeInvitation(
            requireDatabaseRecord(record, "The invitation could not be created."),
          ),
          code,
        };
      });
    },

    async revokeUndeliveredInvitation(id: string) {
      await db
        .delete(invitations)
        .where(and(eq(invitations.id, id), isNull(invitations.redeemedAt)));
    },

    async listInvitations(): Promise<Invitation[]> {
      const records = await db.select().from(invitations).orderBy(desc(invitations.createdAt));
      return records.map(serializeInvitation);
    },

    async updateUser(userId: string, input: UpdateUserInput): Promise<User> {
      // Checked before the transaction, so a slow hash never holds a connection.
      const confirmedHash =
        input.email === undefined ? null : await confirmEmailChange(userId, input);
      try {
        return await db.transaction(async (transaction) => {
          const [current] = await transaction
            .select()
            .from(users)
            .where(eq(users.id, userId))
            .limit(1)
            .for("update");
          if (!current) throw new AppError("not_found", "The user was not found.");
          const nextWorkdayStartMinute = input.workdayStartMinute ?? current.workdayStartMinute;
          const nextWorkdayEndMinute = input.workdayEndMinute ?? current.workdayEndMinute;
          const emailChanged = input.email !== undefined && input.email !== current.email;
          if (emailChanged && confirmedHash !== current.passwordHash) throw wrongPassword();
          if (nextWorkdayStartMinute >= nextWorkdayEndMinute) {
            throw new AppError("invalid_request", "Workday end must be after the start.");
          }
          const user = requireDatabaseRecord(
            (
              await transaction
                .update(users)
                .set({
                  ...(input.accentColor === undefined ? {} : { accentColor: input.accentColor }),
                  ...(input.displayName === undefined ? {} : { displayName: input.displayName }),
                  ...(input.email === undefined ? {} : { email: input.email }),
                  ...(input.theme === undefined ? {} : { theme: input.theme }),
                  ...(emailChanged ? { emailVerifiedAt: null } : {}),
                  ...(input.planningTimezone === undefined
                    ? {}
                    : { planningTimezone: input.planningTimezone }),
                  ...(input.homeLocation === undefined ? {} : { homeLocation: input.homeLocation }),
                  ...(input.workdayEndMinute === undefined
                    ? {}
                    : { workdayEndMinute: input.workdayEndMinute }),
                  ...(input.workdayStartMinute === undefined
                    ? {}
                    : { workdayStartMinute: input.workdayStartMinute }),
                  updatedAt: now(),
                })
                .where(eq(users.id, userId))
                .returning()
            )[0],
            "The user could not be updated.",
          );
          // A link proves only the address it was sent to, never the one that replaced it.
          if (emailChanged) {
            await transaction
              .delete(accountActionTokens)
              .where(
                and(eq(accountActionTokens.userId, userId), isNull(accountActionTokens.usedAt)),
              );
            // An address nobody confirmed may be a stranger's, so it is not told.
            if (current.emailVerifiedAt)
              await queueEmailChangedNotice(transaction, userId, current.email, now());
          }
          return serializeUserWithCapabilities(user);
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new AppError("conflict", "That email address is already used by another account.");
        }
        throw error;
      }
    },

    async updateAccountSetup(userId: string, input: UpdateAccountSetupInput): Promise<User> {
      const currentTime = now();
      const values =
        input.action === "preferences"
          ? { setupSelectedWorkspaces: input.selectedWorkspaces, updatedAt: currentTime }
          : input.action === "progress"
            ? {
                setupCompletedAt: null,
                setupCurrentStep: input.currentStep,
                setupDismissedAt: null,
                ...(input.selectedWorkspaces === undefined
                  ? {}
                  : { setupSelectedWorkspaces: input.selectedWorkspaces }),
                setupStartedAt: sql`coalesce(${users.setupStartedAt}, ${currentTime})`,
                setupStatus: "in_progress" as const,
                updatedAt: currentTime,
              }
            : input.action === "dismiss"
              ? {
                  setupDismissedAt: currentTime,
                  setupStatus: "dismissed" as const,
                  updatedAt: currentTime,
                }
              : {
                  setupCompletedAt: currentTime,
                  setupCurrentStep: "ready" as const,
                  setupDismissedAt: null,
                  setupStatus: "complete" as const,
                  updatedAt: currentTime,
                };
      return db.transaction(async (transaction) => {
        const user = requireDatabaseRecord(
          (await transaction.update(users).set(values).where(eq(users.id, userId)).returning())[0],
          "The setup progress could not be saved.",
        );
        return serializeUserWithCapabilities(user);
      });
    },

    async createEmailVerificationToken(userId: string, sentTo?: string): Promise<string> {
      const [user] = await db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (!user) throw new AppError("not_found", "The user was not found.");
      const token = await createAccountActionToken(
        userId,
        sentTo ?? user.email,
        "email_verification",
        "verify",
        EMAIL_LINK_MS,
      );
      if (!token) throw new AppError("conflict", "Your email address changed. Request a new link.");
      return token;
    },

    async verifyEmail(token: string): Promise<User> {
      return db.transaction(async (transaction) =>
        markEmailVerified(
          transaction,
          await consumeAccountActionToken(transaction, token, "email_verification"),
        ),
      );
    },

    /** The same confirmation as the link, typed by the person who is signed in. */
    async verifyEmailCode(userId: string, code: string, key: string): Promise<User> {
      return db.transaction(async (transaction) => {
        const currentTime = now();
        const [stored] = await transaction
          .select({ id: accountActionTokens.id, tokenHash: accountActionTokens.tokenHash })
          .from(accountActionTokens)
          .where(
            and(
              eq(accountActionTokens.userId, userId),
              eq(accountActionTokens.purpose, "email_verification"),
              isNull(accountActionTokens.usedAt),
              gt(
                accountActionTokens.expiresAt,
                new Date(currentTime.getTime() + EMAIL_LINK_MS - EMAIL_CODE_MS),
              ),
            ),
          )
          .orderBy(desc(accountActionTokens.expiresAt))
          .limit(1)
          .for("update");
        if (!stored || !secretMatches(code, emailCode(stored.tokenHash, key)))
          throw new AppError(
            "invalid_request",
            "That code didn’t work. Check it or get a new one.",
          );
        await transaction
          .update(accountActionTokens)
          .set({ usedAt: currentTime })
          .where(eq(accountActionTokens.id, stored.id));
        return markEmailVerified(transaction, userId);
      });
    },

    async createPasswordResetToken(
      email: string,
    ): Promise<{ email: string; token: string } | null> {
      const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (!user) return null;
      const token = await createAccountActionToken(
        user.id,
        user.email,
        "password_reset",
        "reset",
        60 * 60 * 1000,
      );
      return token ? { email: user.email, token } : null;
    },

    /** Returns the account's email, which the person has just proved is theirs. */
    async resetPassword(
      token: string,
      password: string,
      disconnectAgents = false,
    ): Promise<string> {
      return db.transaction(async (transaction) => {
        const userId = await consumeAccountActionToken(transaction, token, "password_reset");
        const passwordHash = await hashPassword(password);
        const [user] = await transaction
          .update(users)
          .set({ passwordHash, updatedAt: now() })
          .where(eq(users.id, userId))
          .returning({ email: users.email });
        if (!user) throw new AppError("not_found", "The user was not found.");
        await transaction.delete(sessions).where(eq(sessions.userId, userId));
        if (disconnectAgents) await endAgentAccess(transaction, userId);
        return user.email;
      });
    },

    async listAccessTokens(userId: string): Promise<AccessTokenSummary[]> {
      const records = await db
        .select({
          token: { ...accessTokenSummaryFields, audience: accessTokens.audience },
          account: accountEntitlementFields,
        })
        .from(accessTokens)
        .innerJoin(users, eq(users.id, accessTokens.userId))
        .where(and(eq(accessTokens.userId, userId), isNull(accessTokens.clientId)))
        .orderBy(desc(accessTokens.createdAt));
      if (!records[0]) return [];
      const grants = accountEntitlements(records[0].account);
      const current = now();
      return records.map(({ token: record }) => {
        const active =
          record.audience === null &&
          record.revokedAt === null &&
          (record.expiresAt === null || record.expiresAt > current);
        return {
          ...serializeAccessToken(record),
          ...listedCredentialPermissions(
            grants,
            record.scopes,
            active ? "active_personal" : "inactive_personal",
          ),
        };
      });
    },

    async listSessions(userId: string, currentSessionToken?: string): Promise<SessionSummary[]> {
      const currentTokenHash = currentSessionToken ? hashToken(currentSessionToken) : undefined;
      const records = await db
        .select()
        .from(sessions)
        .where(eq(sessions.userId, userId))
        .orderBy(desc(sessions.createdAt));
      return records.map((record) => ({
        createdAt: record.createdAt.toISOString(),
        expiresAt: record.expiresAt.toISOString(),
        id: record.id,
        isCurrent: currentTokenHash !== undefined && record.tokenHash === currentTokenHash,
        ipAddress: record.ipAddress,
        lastSeenAt: record.lastSeenAt.toISOString(),
        userAgent: record.userAgent,
      }));
    },

    /** Whether this account is signed in right now from the network asking. */
    async signedInFrom(email: string, source: string): Promise<boolean> {
      const known = await db
        .select({ ipAddress: sessions.ipAddress })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .where(
          and(eq(users.email, email), gt(sessions.expiresAt, now()), isNotNull(sessions.ipAddress)),
        );
      return known.some(({ ipAddress }) => addressSource(ipAddress as string) === source);
    },

    async login(input: LoginInput, metadata: ClientMetadata): Promise<SessionResult> {
      const invalid = () => new AppError("unauthorized", "The email or password is incorrect.");
      const [credential] = await db
        .select({ id: users.id, passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.email, input.email))
        .limit(1);
      const verified = await verifyPassword(
        input.password,
        credential?.passwordHash ?? absentPasswordHash,
      );
      if (!credential || !verified) throw invalid();
      // Password verification must not hold a connection. A reset or account edit during
      // verification invalidates the old credentials before this short issuance lock.
      return db.transaction(async (transaction) => {
        const [user] = await transaction
          .select()
          .from(users)
          .where(eq(users.id, credential.id))
          .limit(1)
          .for("share");
        if (!user || user.email !== input.email || user.passwordHash !== credential.passwordHash)
          throw invalid();
        return createSession(transaction, user, metadata);
      });
    },

    async invitationDetails(inviteCode: string) {
      const [record] = await db
        .select({
          workspaceGrants: invitations.workspaceGrants,
          email: waitlistEntries.email,
          firstName: waitlistEntries.firstName,
          lastName: waitlistEntries.lastName,
        })
        .from(invitations)
        .leftJoin(
          waitlistEntries,
          and(
            eq(invitations.delivery, "waitlist_email"),
            eq(invitations.email, waitlistEntries.email),
            isNotNull(waitlistEntries.verifiedAt),
          ),
        )
        .leftJoin(users, eq(invitations.email, users.email))
        .where(
          and(
            eq(invitations.codeHash, hashToken(inviteCode)),
            or(eq(invitations.delivery, "manual"), isNotNull(waitlistEntries.verifiedAt)),
            isNull(invitations.redeemedAt),
            isNull(users.id),
            gt(invitations.expiresAt, now()),
          ),
        )
        .limit(1);
      if (!record || !invitationGrants(record.workspaceGrants)) return { valid: false };
      return {
        valid: true,
        ...(record.email
          ? {
              waitlist: {
                email: record.email,
                displayName: truncateDisplayName([record.firstName, record.lastName].join(" ")),
              },
            }
          : {}),
      };
    },

    async register(
      input: RegisterInput,
      metadata: ClientMetadata,
      verified?: { phone: string; key: string },
    ): Promise<SessionResult> {
      const passwordHash = await hashPassword(input.password);
      try {
        return await db.transaction(async (transaction) => {
          let invitationId: string | null = null;
          let grants: AccountSetupWorkspace[] | undefined;
          let waitlistRedemption = false;
          // Configured owners bootstrap the first account, even after joining the waitlist.
          // Every other account in invite mode, or with a confirmed waitlist entry, redeems an invite.
          await transaction.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${"waitlist-email:" + input.email}, 0))`,
          );
          const entry = await transaction.query.waitlistEntries.findFirst({
            where: and(
              eq(waitlistEntries.email, input.email),
              isNotNull(waitlistEntries.verifiedAt),
            ),
          });
          if (
            input.inviteCode ||
            (!ownerEmails.has(input.email) && (registrationMode === "invite" || entry))
          ) {
            if (!input.inviteCode) {
              throw new AppError(
                "forbidden",
                "A valid invitation code is required to create an account.",
              );
            }
            const [invitation] = await transaction
              .select()
              .from(invitations)
              .where(
                and(
                  eq(invitations.codeHash, hashToken(input.inviteCode)),
                  isNull(invitations.redeemedAt),
                  gt(invitations.expiresAt, now()),
                  or(isNull(invitations.email), eq(invitations.email, input.email)),
                ),
              )
              .limit(1)
              .for("update");
            // Recheck the locked row even if preflight and phone verification succeeded.
            const storedGrants = invitation && invitationGrants(invitation.workspaceGrants);
            if (!invitation || !storedGrants) {
              throw new AppError(
                "forbidden",
                "This invitation is invalid, expired, or assigned to another email.",
              );
            }
            // Only a code emailed to the confirmed address proves that address. A manually
            // shared code keeps ordinary email verification, even for a waitlisted address.
            if (invitation.delivery === "waitlist_email") {
              if (!entry || invitation.email !== entry.email || !verified)
                throw new AppError(
                  "forbidden",
                  "Verify your phone with the invitation sent to your email.",
                );
              await assertPhoneAvailable(transaction, verified.phone, verified.key);
              waitlistRedemption = true;
            }
            invitationId = invitation.id;
            grants = storedGrants;
          }
          const createdUser = requireDatabaseRecord(
            (
              await transaction
                .insert(users)
                .values({
                  displayName: input.displayName,
                  email: input.email,
                  ...(waitlistRedemption && verified
                    ? {
                        encryptedVerifiedPhone: encryptJson({ e164: verified.phone }, verified.key),
                        verifiedPhoneFingerprint: textingPhoneFingerprint(
                          verified.phone,
                          verified.key,
                        ),
                        emailVerifiedAt: now(),
                      }
                    : {}),
                  passwordHash,
                  planningTimezone: input.planningTimezone,
                  setupStatus: "not_started",
                  workspaceGrants: grants,
                  setupSelectedWorkspaces: grants,
                })
                .returning()
            )[0],
            "The account could not be created.",
          );
          if (createdUser.workspaceGrants.includes("calendar")) {
            const account = requireDatabaseRecord(
              (
                await transaction
                  .insert(calendarAccounts)
                  .values({
                    label: "Personal",
                    provider: "local",
                    providerAccountId: createdUser.id,
                    userId: createdUser.id,
                  })
                  .returning()
              )[0],
              "The local calendar account could not be created.",
            );
            await transaction.insert(calendars).values({
              accountId: account.id,
              color: "#5B6CFF",
              isPrimary: true,
              isSelected: true,
              isWritable: true,
              name: "Personal",
              provider: "local",
              remoteCalendarId: createdUser.id,
              timezone: createdUser.planningTimezone,
              userId: createdUser.id,
            });
          }
          if (invitationId) {
            const [redeemed] = await transaction
              .update(invitations)
              .set({ redeemedAt: now(), redeemedByUserId: createdUser.id })
              .where(and(eq(invitations.id, invitationId), isNull(invitations.redeemedAt)))
              .returning({ id: invitations.id });
            if (!redeemed) {
              throw new AppError("forbidden", "This invitation has already been redeemed.");
            }
          }
          return createSession(transaction, createdUser, metadata);
        });
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw new AppError("conflict", "An account with this email already exists.");
        }
        throw error;
      }
    },

    // Old-token-only revocation intentionally remains one UPDATE. Its row write
    // serializes with canonical OAuth refresh's retained old-access SHARE; it
    // never takes a later owner/grant lock or revokes an already-issued successor.
    async revokeAccessToken(userId: string, tokenId: string): Promise<void> {
      await db.transaction(async (tx) => {
        const [record] = await tx
          .update(accessTokens)
          .set({ revokedAt: now() })
          .where(
            and(
              eq(accessTokens.id, tokenId),
              eq(accessTokens.userId, userId),
              isNull(accessTokens.revokedAt),
            ),
          )
          .returning({ connectionId: accessTokens.authorizationConnectionId });
        if (!record) throw new AppError("not_found", "The access token was not found.");
        // A renewed app goes on with its newer token, and so does what it may do.
        const [renewed] = await tx
          .select({ id: accessTokens.id })
          .from(accessTokens)
          .where(
            and(
              eq(accessTokens.userId, userId),
              eq(accessTokens.authorizationConnectionId, record.connectionId),
              activeHostConnectionGrant(now()),
            ),
          )
          .limit(1);
        if (!renewed) await endComputerAccess(tx, [record.connectionId], now());
      });
    },

    async revokeSession(userId: string, sessionId: string): Promise<void> {
      const [record] = await db
        .delete(sessions)
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId)))
        .returning({ id: sessions.id });
      if (!record) {
        throw new AppError("not_found", "The session was not found.");
      }
    },

    async revokeSessionToken(token: string): Promise<void> {
      await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
    },
  };
}

function serializeAccessToken(
  record: Pick<typeof accessTokens.$inferSelect, keyof typeof accessTokenSummaryFields>,
): AccessTokenSummary {
  return {
    createdAt: record.createdAt.toISOString(),
    expiresAt: record.expiresAt?.toISOString() ?? null,
    id: record.id,
    lastUsedAt: record.lastUsedAt?.toISOString() ?? null,
    name: record.name,
    revokedAt: record.revokedAt?.toISOString() ?? null,
    scopes: record.scopes,
  };
}
