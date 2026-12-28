import {
  ConnectorError,
  type DropboxConnector,
  type DropboxCredentials,
  driveNamesScope,
  driveTotalsScope,
  dropboxReach,
  type GoogleConnector,
  type GoogleCredentials,
} from "@personal-os/connectors";
import {
  auditEvents,
  calendarAccounts,
  cloudStorageAccounts,
  cloudStorageAnswers,
  cloudStorageChanges,
  cloudStorageFiles,
  cloudStorageReadings,
  credentialRevocations,
  type Database,
  users,
} from "@personal-os/database";
import {
  type AnswerCloudQuestionInput,
  type CloudAccount,
  type CloudAgentAccess,
  type CloudConnectProblem,
  type CloudCost,
  type CloudPart,
  type CloudProvider,
  type CloudQuestionKind,
  type CloudReach,
  type CloudStorage,
  type ConnectCloudInput,
  cloudAgentAccessSchema,
  cloudOutlook,
  cloudReachSchema,
  cloudStoragePath,
  connectCloudInputSchema,
  dateIn,
  guessICloudPlan,
  type ICloudReading,
  type UpdateCloudAccountInput,
} from "@personal-os/domain";
import { and, asc, eq, gte, inArray, isNotNull, lte, max, ne, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import { KEEP_REVOKING_MS } from "../auth/account-deletion-service.js";
import {
  connectionNotFound,
  createConnectorAuthorizationService,
} from "../connectors/authorization-service.js";
import { requireDatabaseRecord } from "../database.js";
import { AppError } from "../errors.js";
import { decryptJson, encryptJson } from "../security.js";
import type { Principal } from "../types.js";
import { cloudCosts } from "./costs.js";
import type { createCloudStorageFilesService } from "./files-service.js";
import { cloudQuestions } from "./questions.js";

export type CloudAccountRow = typeof cloudStorageAccounts.$inferSelect;
type Credentials = DropboxCredentials | GoogleCredentials;
type Numbers = { totalBytes: number | null; usedBytes: number; parts: CloudPart[] };
type MutationContext = { principal: Principal; requestId: string };
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Longer than every call one reading makes, so a pass that dies is picked up again. */
const CLAIM_MS = 5 * MINUTE;
const READ_EVERY_MS = 6 * HOUR;
const NAMES_RETRY_MS = 15 * MINUTE;
/** One failure is usually the network. This many in a row is worth telling the person about. */
const FAILURES_BEFORE_TELLING = 3;
/** Enough to see that nothing changed in half a year. */
const HISTORY_DAYS = 200;
const SHOWN_HISTORY_DAYS = 90;
const ICLOUD = "icloud";

const isGoogleReach = (scope: string, reach: CloudReach) => {
  const held = new Set(scope.split(/\s+/));
  return held.has(driveNamesScope) || (reach === "totals" && held.has(driveTotalsScope));
};

export function createCloudStorageService(options: {
  db: Database;
  dropbox: DropboxConnector;
  dropboxConfigured: boolean;
  dropboxRedirectUri: string;
  encryptionKey: string;
  files: Pick<ReturnType<typeof createCloudStorageFilesService>, "changes" | "syncNames">;
  google: Pick<GoogleConnector, "authorizationUrl" | "exchangeCode" | "getProfile" | "getStorage">;
  googleConfigured: boolean;
  googleRedirectUri: string;
  now: () => Date;
}) {
  const { db, dropbox, encryptionKey, google, now } = options;
  const authorization = createConnectorAuthorizationService({ db, encryptionKey, now });

  async function localDay(
    userId: string,
    executor: Pick<Database, "select"> = db,
  ): Promise<string> {
    const [owner] = await executor
      .select({ zone: users.planningTimezone })
      .from(users)
      .where(eq(users.id, userId));
    if (!owner) throw new AppError("not_found", "Account unavailable.");
    return dateIn(owner.zone, now());
  }

  async function ownedAccount(
    userId: string,
    id: string,
    executor: Pick<Database, "select"> = db,
  ): Promise<CloudAccountRow> {
    const [row] = await executor
      .select()
      .from(cloudStorageAccounts)
      .where(and(eq(cloudStorageAccounts.id, id), eq(cloudStorageAccounts.userId, userId)));
    if (!row) throw new AppError("not_found", "That storage account is no longer here.");
    return row;
  }

  /** Whether the grant behind these credentials is still the one the reading started with. */
  const sameGrant = (row: CloudAccountRow) =>
    and(
      eq(cloudStorageAccounts.id, row.id),
      row.encryptedCredentials
        ? sql`${cloudStorageAccounts.encryptedCredentials} = ${JSON.stringify(row.encryptedCredentials)}::jsonb`
        : undefined,
    );

  async function saveNumbers(
    tx: Transaction,
    row: Pick<CloudAccountRow, "id" | "userId">,
    numbers: Numbers,
  ): Promise<void> {
    const day = await localDay(row.userId, tx);
    await tx
      .insert(cloudStorageReadings)
      .values({ accountId: row.id, day, usedBytes: numbers.usedBytes })
      .onConflictDoUpdate({
        target: [cloudStorageReadings.accountId, cloudStorageReadings.day],
        set: { usedBytes: numbers.usedBytes },
      });
  }

  async function readNumbers(
    row: CloudAccountRow,
  ): Promise<{ credentials: Credentials; numbers: Numbers }> {
    const stored = requireDatabaseRecord(
      row.encryptedCredentials ?? undefined,
      "This account has nothing to sign in with.",
    );
    if (row.provider === "dropbox") {
      const { credentials, value } = await dropbox.getSpace(
        decryptJson<DropboxCredentials>(stored, encryptionKey),
      );
      return {
        credentials,
        numbers: { ...value, parts: [{ kind: "drive", bytes: value.usedBytes }] },
      };
    }
    if (!google.getStorage) throw new Error("Google storage is unavailable.");
    const { credentials, value } = await google.getStorage(
      decryptJson<GoogleCredentials>(stored, encryptionKey),
    );
    // Google counts Drive's trash as part of Drive.
    const parts: CloudPart[] = [
      { kind: "drive", bytes: Math.max(0, value.driveBytes - value.trashBytes) },
      { kind: "other", bytes: Math.max(0, value.usedBytes - value.driveBytes) },
      { kind: "trash", bytes: value.trashBytes },
    ];
    return {
      credentials,
      numbers: { totalBytes: value.totalBytes, usedBytes: value.usedBytes, parts },
    };
  }

  /** Brings file names up to date. The numbers are saved by now, so a failure here has its own say. */
  async function readNames(row: CloudAccountRow): Promise<boolean> {
    let next: { nextReadAt: Date; problem?: "reconnect" } | null = null;
    let failed = false;
    try {
      // A long list carries on in the next pass.
      if (!(await options.files.syncNames(row))) next = { nextReadAt: now() };
    } catch (error) {
      failed = true;
      next =
        error instanceof ConnectorError && error.disposition === "reconnect"
          ? { nextReadAt: new Date(now().getTime() + DAY), problem: "reconnect" }
          : { nextReadAt: new Date(now().getTime() + NAMES_RETRY_MS) };
    }
    if (next)
      await db
        .update(cloudStorageAccounts)
        .set(next)
        .where(
          and(
            eq(cloudStorageAccounts.id, row.id),
            // A new sign-in meanwhile asks to be read right away.
            eq(cloudStorageAccounts.nextReadAt, row.nextReadAt),
          ),
        );
    return !failed;
  }

  async function readAccount(row: CloudAccountRow): Promise<boolean> {
    try {
      const { credentials, numbers } = await readNumbers(row);
      await db.transaction(async (tx) => {
        const [saved] = await tx
          .update(cloudStorageAccounts)
          .set({
            encryptedCredentials: encryptJson(credentials, encryptionKey),
            failures: 0,
            nextReadAt: new Date(now().getTime() + READ_EVERY_MS),
            parts: numbers.parts,
            problem: null,
            readAt: now(),
            totalBytes: numbers.totalBytes,
            updatedAt: now(),
            usedBytes: numbers.usedBytes,
          })
          .where(sameGrant(row))
          .returning({ id: cloudStorageAccounts.id });
        // Disconnected or signed in again meanwhile: the newer state wins.
        if (saved) await saveNumbers(tx, row, numbers);
      });
      const [current] = await db
        .select()
        .from(cloudStorageAccounts)
        .where(eq(cloudStorageAccounts.id, row.id));
      return !current || (await readNames(current));
    } catch (error) {
      const failures = row.failures + 1;
      const reconnect = error instanceof ConnectorError && error.disposition === "reconnect";
      const wait = reconnect ? DAY : Math.min(2 ** failures * 5 * MINUTE, READ_EVERY_MS);
      await db
        .update(cloudStorageAccounts)
        .set({
          failures,
          nextReadAt: new Date(now().getTime() + wait),
          problem: reconnect
            ? "reconnect"
            : failures >= FAILURES_BEFORE_TELLING
              ? "unreachable"
              : row.problem,
          updatedAt: now(),
        })
        .where(sameGrant(row));
      return false;
    }
  }

  function present(
    row: CloudAccountRow,
    readings: { day: string; usedBytes: number }[],
    lastChanged: Date | null,
    cost: CloudCost | null,
    today: string,
  ): CloudAccount {
    const { totalBytes, usedBytes } = row;
    const shownFrom = new Date(Date.parse(today) - SHOWN_HISTORY_DAYS * DAY)
      .toISOString()
      .slice(0, 10);
    return {
      id: row.id,
      provider: row.provider,
      label: row.label,
      detail: row.detail,
      agentAccess: row.agentAccess,
      grantedAccess: row.grantedAccess,
      status:
        row.problem === "reconnect"
          ? "reconnect"
          : row.problem === "unreachable"
            ? "unreachable"
            : row.readAt
              ? "ready"
              : "waiting",
      readAt: row.readAt?.toISOString() ?? null,
      readBy: row.readBy,
      names:
        row.provider !== ICLOUD || row.detail !== "files"
          ? null
          : row.filesBlocked
            ? "blocked"
            : row.filesReadAt
              ? "ready"
              : "waiting",
      totalBytes,
      totalIsGuess: row.totalIsGuess,
      usedBytes,
      freeBytes:
        totalBytes === null || usedBytes === null ? null : Math.max(0, totalBytes - usedBytes),
      parts: row.parts,
      outlook: cloudOutlook(readings, totalBytes),
      history: readings.filter(({ day }) => day >= shownFrom),
      lastChangedOn: lastChanged?.toISOString().slice(0, 10) ?? null,
      cost,
    };
  }

  async function overview(principal: Principal): Promise<CloudStorage> {
    const { userId } = principal;
    const person = principal.actorType === "user";
    const today = await localDay(userId);
    const rows = (
      await db
        .select()
        .from(cloudStorageAccounts)
        .where(eq(cloudStorageAccounts.userId, userId))
        .orderBy(asc(cloudStorageAccounts.createdAt), asc(cloudStorageAccounts.id))
    ).filter((row) => person || row.agentAccess !== "off");
    const ids = rows.map(({ id }) => id);
    const [readings, changed, answers, googleAccounts, costs, changes] = await Promise.all([
      db
        .select()
        .from(cloudStorageReadings)
        .where(
          and(
            inArray(cloudStorageReadings.accountId, ids),
            gte(
              cloudStorageReadings.day,
              new Date(Date.parse(today) - HISTORY_DAYS * DAY).toISOString().slice(0, 10),
            ),
          ),
        )
        .orderBy(asc(cloudStorageReadings.day)),
      db
        .select({ accountId: cloudStorageFiles.accountId, at: max(cloudStorageFiles.modifiedAt) })
        .from(cloudStorageFiles)
        .where(
          and(inArray(cloudStorageFiles.accountId, ids), eq(cloudStorageFiles.isFolder, false)),
        )
        .groupBy(cloudStorageFiles.accountId),
      db.select().from(cloudStorageAnswers).where(inArray(cloudStorageAnswers.accountId, ids)),
      db
        .select({ email: calendarAccounts.email })
        .from(calendarAccounts)
        .where(
          and(
            eq(calendarAccounts.userId, userId),
            eq(calendarAccounts.provider, "google"),
            isNotNull(calendarAccounts.email),
          ),
        )
        .orderBy(asc(calendarAccounts.createdAt)),
      // A price is a Finance fact, so it follows Finance's own access.
      principal.scopes.has("finances:read") ? cloudCosts(db, userId, rows, today) : new Map(),
      options.files.changes(principal),
    ]);
    const historyOf = (id: string) =>
      readings
        .filter(({ accountId }) => accountId === id)
        .map(({ day, usedBytes }) => ({ day, usedBytes }));
    const accounts = rows.map((row) =>
      present(
        row,
        historyOf(row.id),
        // A listing in progress can still be missing the newest file.
        (row.filesReadAt && changed.find(({ accountId }) => accountId === row.id)?.at) ?? null,
        costs.get(row.id) ?? null,
        today,
      ),
    );
    const added = new Set(
      rows.flatMap(({ provider, label }) => (provider === "google" && label ? [label] : [])),
    );
    return {
      accounts,
      changes,
      questions: person
        ? cloudQuestions({
            accounts,
            answers: answers.filter(({ until }) => !until || until > now()),
            changes,
            historyOf,
            today,
          })
        : [],
      available: person
        ? [
            ...(rows.some(({ provider }) => provider === "icloud") ? [] : (["icloud"] as const)),
            ...(options.googleConfigured ? (["google"] as const) : []),
            ...(options.dropboxConfigured ? (["dropbox"] as const) : []),
          ]
        : [],
      googleAddresses: person
        ? [...new Set(googleAccounts.map(({ email }) => email as string))].filter(
            (email) => !added.has(email),
          )
        : [],
    };
  }

  async function record(
    executor: Pick<Database, "insert">,
    { principal, requestId }: MutationContext,
    action: string,
    row: Pick<CloudAccountRow, "id" | "provider">,
    before: Record<string, unknown> | null,
    after: Record<string, unknown> | null,
  ) {
    await executor.insert(auditEvents).values(
      auditValues({
        action: `cloud_storage.${action}`,
        entityId: row.id,
        entityType: "cloud_storage_account",
        before,
        after: after && { provider: row.provider, ...after },
        principal,
        requestId,
      }),
    );
  }

  /** Queues the end of a sign-in at its provider, which can be out of reach right now. */
  async function endAccess(tx: Transaction, row: CloudAccountRow): Promise<void> {
    if (!row.encryptedCredentials) return;
    const at = now();
    let credentials: Credentials;
    try {
      credentials = decryptJson<Credentials>(row.encryptedCredentials, encryptionKey);
    } catch {
      // Access that can't be read can't be ended, and must not keep anyone from signing in again.
      return;
    }
    await tx.insert(credentialRevocations).values({
      provider: row.provider as Exclude<CloudProvider, "icloud">,
      encryptedCredentials: encryptJson(
        { ...credentials, providerAccountId: row.providerAccountId },
        encryptionKey,
      ),
      nextAttemptAt: at,
      expiresAt: new Date(at.getTime() + KEEP_REVOKING_MS),
    });
  }

  /** What the provider granted, or null when the person left out what this sign-in was for. */
  async function identify(provider: "dropbox" | "google", credentials: Credentials) {
    if (provider === "dropbox") {
      const profile = await dropbox.getProfile(credentials);
      return { credentials: profile.credentials, email: profile.value.email, id: profile.value.id };
    }
    const profile = await google.getProfile(credentials);
    return { credentials: profile.credentials, email: profile.value.email, id: profile.value.id };
  }

  return {
    overview,

    async connect(userId: string, input: ConnectCloudInput): Promise<string> {
      const { provider, reach, address } = connectCloudInputSchema.parse(input);
      const attempt = await authorization.create({
        provider: provider === "google" ? "google_storage" : "dropbox",
        redirectUri: provider === "google" ? options.googleRedirectUri : options.dropboxRedirectUri,
        requestedServices: [reach],
        returnPath: cloudStoragePath,
        targetAccountId: null,
        userId,
      });
      try {
        return provider === "google"
          ? google.authorizationUrl(attempt.state, attempt.codeChallenge, address, [
              reach === "totals" ? "storage" : "storage_files",
            ])
          : dropbox.authorizationUrl(attempt.state, attempt.codeChallenge, reach);
      } catch (error) {
        if (error instanceof ConnectorError)
          throw new AppError("service_unavailable", error.message);
        throw error;
      }
    },

    /** Google has one callback address, so the state says whether a sign-in was for storage. */
    startedGoogle: (userId: string, state: string) =>
      authorization.started("google_storage", state, userId),

    /** Only saves the sign-in. The first reading happens right after, outside this request. */
    async finishConnecting(
      provider: "dropbox" | "google",
      input: {
        code?: string;
        error?: string;
        issuer?: string;
        requestId: string;
        state: string;
        userId: string;
      },
    ): Promise<{ accountId: string } | { problem: CloudConnectProblem }> {
      const consumed = await authorization.consume(
        provider === "google" ? "google_storage" : "dropbox",
        input.state,
        input.requestId,
        input.userId,
      );
      if (consumed.kind === "invalid") throw connectionNotFound();
      if (consumed.kind === "expired") return { problem: "expired" };
      const { attempt } = consumed;
      if (consumed.kind !== "ready")
        return attempt.connectedAccountId
          ? { accountId: attempt.connectedAccountId }
          : { problem: attempt.status === "cancelled" ? "cancelled" : "failed" };
      const close = async (problem: CloudConnectProblem, outcomeCode: string) => {
        await authorization.close({
          accountId: null,
          attemptId: attempt.id,
          outcomeCode,
          status:
            problem === "cancelled"
              ? "cancelled"
              : problem === "permission"
                ? "permission_incomplete"
                : "failed",
        });
        return { problem };
      };
      if (input.issuer && input.issuer !== "https://accounts.google.com")
        return close("failed", "authorization_issuer_invalid");
      if (input.error)
        return input.error === "access_denied"
          ? close("cancelled", "authorization_cancelled")
          : close("failed", "provider_authorization_failed");
      if (!input.code) return close("failed", "authorization_code_missing");
      const reach = cloudReachSchema.parse(attempt.requestedServices?.[0]);
      try {
        const exchanged =
          provider === "google"
            ? await google.exchangeCode(
                input.code,
                consumed.codeVerifier,
                attempt.redirectUri ?? options.googleRedirectUri,
              )
            : await dropbox.exchangeCode(
                input.code,
                consumed.codeVerifier,
                attempt.redirectUri ?? options.dropboxRedirectUri,
              );
        const order = cloudReachSchema.options;
        const held = provider === "dropbox" ? dropboxReach(exchanged.scope) : null;
        const enough =
          provider === "google"
            ? isGoogleReach(exchanged.scope, reach)
            : !!held && order.indexOf(held) >= order.indexOf(reach);
        if (!enough) return close("permission", "authorization_scopes_missing");
        const { credentials, email, id } = await identify(provider, exchanged);
        const access: CloudAgentAccess = reach === "read" || reach === "change" ? reach : "off";
        const values = {
          agentAccess: access,
          detail: reach === "totals" ? ("totals" as const) : ("files" as const),
          encryptedCredentials: encryptJson(credentials, encryptionKey),
          failures: 0,
          grantedAccess: access,
          label: email,
          nextReadAt: now(),
          problem: null,
        };
        const accountId = await db.transaction(async (tx) => {
          const [before] = await tx
            .select()
            .from(cloudStorageAccounts)
            .where(
              and(
                eq(cloudStorageAccounts.userId, attempt.userId),
                eq(cloudStorageAccounts.provider, provider),
                eq(cloudStorageAccounts.providerAccountId, id),
              ),
            )
            .for("update");
          const order = cloudAgentAccessSchema.options;
          // Signing in again must not turn agents back on. Only asking for more than before does.
          if (before && order.indexOf(access) <= order.indexOf(before.grantedAccess))
            values.agentAccess =
              order[Math.min(order.indexOf(access), order.indexOf(before.agentAccess))] ?? "off";
          // Dropbox keeps every sign-in alive until it is ended. Google has one for all of nohmi.
          if (before?.encryptedCredentials && provider === "dropbox") await endAccess(tx, before);
          const [saved] = await tx
            .insert(cloudStorageAccounts)
            .values({ ...values, provider, providerAccountId: id, userId: attempt.userId })
            .onConflictDoUpdate({
              target: [
                cloudStorageAccounts.userId,
                cloudStorageAccounts.provider,
                cloudStorageAccounts.providerAccountId,
              ],
              // A shorter reach also forgets the file names a longer one had read.
              set: { ...values, filesCursor: null, filesStartedAt: null, updatedAt: now() },
            })
            .returning({ id: cloudStorageAccounts.id, provider: cloudStorageAccounts.provider });
          const row = requireDatabaseRecord(saved, "The storage account could not be saved.");
          if (values.detail === "totals") {
            await tx.delete(cloudStorageFiles).where(eq(cloudStorageFiles.accountId, row.id));
            await tx
              .update(cloudStorageAccounts)
              .set({ filesReadAt: null })
              .where(eq(cloudStorageAccounts.id, row.id));
          }
          await authorization.close(
            {
              accountId: row.id,
              attemptId: attempt.id,
              outcomeCode: "connected",
              status: "connected",
            },
            tx,
          );
          const { userId } = attempt;
          await record(
            tx,
            {
              principal: { actorId: userId, actorType: "user", scopes: new Set(), userId },
              requestId: input.requestId,
            },
            "connected",
            row,
            null,
            { reach },
          );
          return row.id;
        });
        return { accountId };
      } catch (error) {
        const temporary =
          error instanceof ConnectorError &&
          (error.category === "temporary" || error.category === "transport");
        return close(
          "failed",
          temporary ? "provider_temporarily_unavailable" : "authorization_failed",
        );
      }
    },

    /** Adds iCloud, which has nothing to sign in to. A Mac of theirs sends the first reading. */
    async addICloud(context: MutationContext): Promise<string> {
      const { userId } = context.principal;
      return db.transaction(async (tx) => {
        const [added] = await tx
          .insert(cloudStorageAccounts)
          .values({ provider: ICLOUD, providerAccountId: ICLOUD, userId })
          .onConflictDoNothing()
          .returning({ id: cloudStorageAccounts.id, provider: cloudStorageAccounts.provider });
        if (added) {
          await record(tx, context, "connected", added, null, {});
          return added.id;
        }
        const [existing] = await tx
          .select({ id: cloudStorageAccounts.id })
          .from(cloudStorageAccounts)
          .where(
            and(eq(cloudStorageAccounts.userId, userId), eq(cloudStorageAccounts.provider, ICLOUD)),
          );
        return requireDatabaseRecord(existing, "iCloud could not be added.").id;
      });
    },

    /** Saves what a Mac read. Without iCloud added, a reading is dropped. */
    async recordICloud(userId: string, device: string, reading: ICloudReading): Promise<boolean> {
      return db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(cloudStorageAccounts)
          .where(
            and(eq(cloudStorageAccounts.userId, userId), eq(cloudStorageAccounts.provider, ICLOUD)),
          )
          .for("update");
        if (!row) return false;
        const { remainingBytes } = reading;
        const driveBytes = reading.driveBytes ?? (await listedBytes(tx, row));
        // More room than the whole plan means the plan grew since it was guessed or chosen.
        const known = row.totalBytes !== null && remainingBytes <= row.totalBytes;
        const totalBytes = known ? (row.totalBytes as number) : guessICloudPlan(remainingBytes);
        const usedBytes = totalBytes - remainingBytes;
        const drive = Math.min(driveBytes ?? 0, usedBytes);
        const parts: CloudPart[] = [
          ...(driveBytes === null ? [] : [{ kind: "drive" as const, bytes: drive }]),
          { kind: "other", bytes: usedBytes - drive },
        ];
        await tx
          .update(cloudStorageAccounts)
          .set({
            parts,
            readAt: now(),
            readBy: device,
            totalBytes,
            totalIsGuess: known ? row.totalIsGuess : true,
            updatedAt: now(),
            usedBytes,
          })
          .where(eq(cloudStorageAccounts.id, row.id));
        if (!known) await shiftReadings(tx, row, totalBytes);
        await saveNumbers(tx, row, { totalBytes, usedBytes, parts });
        return true;
      });
    },

    async update(
      id: string,
      input: UpdateCloudAccountInput,
      context: MutationContext,
    ): Promise<void> {
      await db.transaction(async (tx) => {
        // Held until the end, so a list that is coming in can't bring back names this turns off.
        await tx
          .select({ id: cloudStorageAccounts.id })
          .from(cloudStorageAccounts)
          .where(eq(cloudStorageAccounts.id, id))
          .for("update");
        const row = await ownedAccount(context.principal.userId, id, tx);
        const order = cloudAgentAccessSchema.options;
        if (
          input.agentAccess &&
          order.indexOf(input.agentAccess) > order.indexOf(row.grantedAccess)
        )
          throw new AppError(
            "conflict",
            row.provider === ICLOUD
              ? "Turn file names on before letting agents in."
              : "Sign in again to let agents do that.",
          );
        const names = input.detail === row.detail ? undefined : input.detail;
        if (names && row.provider !== ICLOUD)
          throw new AppError("invalid_request", "Sign in again to change what nohmi sees.");
        if (names === "totals") await forgetNames(tx, id);
        if (input.totalBytes !== undefined) {
          if (row.provider !== ICLOUD)
            throw new AppError("invalid_request", "This provider says how large the plan is.");
          const free = (row.totalBytes ?? 0) - (row.usedBytes ?? 0);
          if (input.totalBytes < free)
            throw new AppError("invalid_request", "You have more room left than that plan holds.");
        }
        const { totalBytes = null } = input;
        const grown = totalBytes === null ? 0 : totalBytes - (row.totalBytes ?? totalBytes);
        await tx
          .update(cloudStorageAccounts)
          .set({
            ...(input.agentAccess && names !== "totals" ? { agentAccess: input.agentAccess } : {}),
            ...(names === "files" ? { detail: names, grantedAccess: "change" as const } : {}),
            ...(totalBytes === null
              ? {}
              : {
                  totalBytes,
                  totalIsGuess: false,
                  usedBytes: row.usedBytes === null ? null : row.usedBytes + grown,
                  parts: row.parts.map((part) =>
                    part.kind === "other" ? { ...part, bytes: part.bytes + grown } : part,
                  ),
                }),
            updatedAt: now(),
          })
          .where(eq(cloudStorageAccounts.id, id));
        if (totalBytes !== null) await shiftReadings(tx, row, totalBytes);
        await record(
          tx,
          context,
          "updated",
          row,
          { agentAccess: row.agentAccess, detail: row.detail, totalBytes: row.totalBytes },
          input,
        );
      });
    },

    /** Forgets everything nohmi read and ends its access at the provider. No file is touched. */
    async disconnect(id: string, context: MutationContext): Promise<void> {
      await db.transaction(async (tx) => {
        const row = await ownedAccount(context.principal.userId, id, tx);
        await endAccess(tx, row);
        await tx.delete(cloudStorageAccounts).where(eq(cloudStorageAccounts.id, id));
        await record(tx, context, "disconnected", row, { provider: row.provider }, null);
      });
    },

    /** Asks for a new reading now. iCloud is read when its Mac next checks in. */
    async refresh(userId: string): Promise<void> {
      // Someone who just allowed it in macOS shouldn't wait for the next try.
      await db
        .update(cloudStorageAccounts)
        .set({ filesStartedAt: null })
        .where(
          and(
            eq(cloudStorageAccounts.userId, userId),
            eq(cloudStorageAccounts.provider, ICLOUD),
            eq(cloudStorageAccounts.filesBlocked, true),
          ),
        );
      await db
        .update(cloudStorageAccounts)
        .set({ nextReadAt: now() })
        .where(
          and(
            eq(cloudStorageAccounts.userId, userId),
            ne(cloudStorageAccounts.provider, ICLOUD),
            // A pull a moment after a reading would only repeat it.
            sql`(${cloudStorageAccounts.readAt} is null or ${cloudStorageAccounts.readAt} < ${new Date(now().getTime() - 2 * MINUTE).toISOString()}::timestamptz)`,
          ),
        );
    },

    async answer(
      id: string,
      { kind, yes }: AnswerCloudQuestionInput,
      { principal }: MutationContext,
    ): Promise<void> {
      const { accounts, questions } = await overview(principal);
      if (!questions.some((question) => question.accountId === id && question.kind === kind))
        throw new AppError("conflict", "That question was already settled.");
      const at = now();
      // Yes opens the provider's page. If nothing changed there after a while, it is asked again.
      const waitDays = kind === "empty_trash" ? (yes ? 3 : 30) : yes ? 30 : null;
      const values = {
        answeredAt: at,
        costCents: accounts.find((account) => account.id === id)?.cost?.amountCents ?? null,
        until: waitDays === null ? null : new Date(at.getTime() + waitDays * DAY),
      };
      await db
        .insert(cloudStorageAnswers)
        .values({ accountId: id, kind, ...values })
        .onConflictDoUpdate({
          target: [cloudStorageAnswers.accountId, cloudStorageAnswers.kind],
          set: values,
        });
    },

    async takeBackAnswer(userId: string, id: string, kind: CloudQuestionKind): Promise<void> {
      await ownedAccount(userId, id);
      await db
        .delete(cloudStorageAnswers)
        .where(and(eq(cloudStorageAnswers.accountId, id), eq(cloudStorageAnswers.kind, kind)));
    },

    /** Reads every account that is due. Moving `nextReadAt` first keeps two passes apart. */
    async readDue(): Promise<{ attempted: number; failed: number }> {
      const at = now();
      const due = await db
        .update(cloudStorageAccounts)
        .set({ nextReadAt: new Date(at.getTime() + CLAIM_MS) })
        .where(
          inArray(
            cloudStorageAccounts.id,
            db
              .select({ id: cloudStorageAccounts.id })
              .from(cloudStorageAccounts)
              .where(
                and(
                  lte(cloudStorageAccounts.nextReadAt, at),
                  ne(cloudStorageAccounts.provider, ICLOUD),
                ),
              )
              .orderBy(asc(cloudStorageAccounts.nextReadAt))
              .limit(10)
              .for("update", { skipLocked: true }),
          ),
        )
        .returning();
      const read = await Promise.all(due.map(readAccount));
      return { attempted: due.length, failed: read.filter((done) => !done).length };
    },
  };

  /** iCloud Drive's share, known once its names are. */
  async function listedBytes(tx: Transaction, row: CloudAccountRow): Promise<number | null> {
    if (!row.filesReadAt) return null;
    const [sum] = await tx
      .select({ bytes: sql<string>`coalesce(sum(${cloudStorageFiles.size}), 0)` })
      .from(cloudStorageFiles)
      .where(eq(cloudStorageFiles.accountId, row.id));
    return Number(sum?.bytes ?? 0);
  }

  /** Back to how full iCloud is: the names go, and so does everything built on them. */
  async function forgetNames(tx: Transaction, id: string): Promise<void> {
    await tx.delete(cloudStorageFiles).where(eq(cloudStorageFiles.accountId, id));
    await tx
      .update(cloudStorageChanges)
      .set({ status: "failed", problem: "You turned file names off.", finishedAt: now() })
      .where(
        and(
          eq(cloudStorageChanges.accountId, id),
          inArray(cloudStorageChanges.status, ["asked", "waiting"]),
        ),
      );
    await tx
      .update(cloudStorageChanges)
      .set({ status: "done", problem: "You turned file names off." })
      .where(and(eq(cloudStorageChanges.accountId, id), eq(cloudStorageChanges.status, "undoing")));
    await tx
      .update(cloudStorageAccounts)
      .set({
        agentAccess: "off",
        detail: "totals",
        filesBlocked: false,
        filesComputerId: null,
        filesCursor: null,
        filesHeldAt: null,
        filesReadAt: null,
        filesStartedAt: null,
        grantedAccess: "off",
      })
      .where(eq(cloudStorageAccounts.id, id));
  }

  /** iCloud says only what is left, so a corrected plan size moves every past reading with it. */
  async function shiftReadings(
    tx: Transaction,
    row: Pick<CloudAccountRow, "id" | "totalBytes">,
    totalBytes: number,
  ): Promise<void> {
    if (row.totalBytes === null || row.totalBytes === totalBytes) return;
    await tx
      .update(cloudStorageReadings)
      .set({
        usedBytes: sql`greatest(0, ${cloudStorageReadings.usedBytes} + ${totalBytes - row.totalBytes}::bigint)`,
      })
      .where(eq(cloudStorageReadings.accountId, row.id));
  }
}
