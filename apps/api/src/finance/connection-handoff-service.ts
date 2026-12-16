import { ConnectorError, type PlaidConnector } from "@personal-os/connectors";
import { type Database, financeAccountConnections } from "@personal-os/database";
import type { FinanceOutcome } from "@personal-os/domain";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { AppError } from "../errors.js";
import type { PlaidAccountIdentityMetadata } from "../finance-provider-item-service.js";
import { decryptJson, encryptJson } from "../security.js";
import type { RequestLog } from "../types.js";
import type { createFinanceAccountService } from "./account-service.js";
import {
  executeFinanceIdempotently,
  type FinanceMutationContext,
  type FinanceTransaction,
  requireFinanceExecution,
} from "./context.js";
import { markDirectLinkRetained, pruneDirectLinks } from "./plaid-link-intent.js";

// The same deadline column switches from hosted URL expiry to retained
// credential expiry only after the hosted URL is cleared.
const receiptTtl = 24 * 60 * 60 * 1000;
const claimTtl = 2 * 60 * 1000;
const connections = financeAccountConnections;
const deadline = sql`coalesce(${connections.externalHandoffExpiresAt}, ${connections.createdAt} + interval '24 hours')`;
const retained = and(
  eq(connections.provider, "plaid"),
  isNull(connections.externalHandoffUrl),
  isNotNull(connections.encryptedHandoffState),
);
const expiredError = {
  code: "handoff_expired",
  message: "Bank authorization expired. Start a new connection.",
  retryable: false,
};
const reconnectError = {
  code: "plaid_authorization_failed",
  message: "Bank authorization is no longer valid. Start a new bank sign-in.",
  retryable: false,
};
function terminalError(row: typeof connections.$inferSelect, cause?: unknown) {
  if (row.lastError?.code === "duplicate_bank_accounts")
    return new AppError(
      "conflict",
      "These bank accounts are already connected. Review your existing accounts.",
      {
        ...(cause instanceof AppError &&
        typeof cause.details === "object" &&
        cause.details !== null &&
        "accountIds" in cause.details
          ? { accountIds: cause.details.accountIds }
          : {}),
        connectionId: row.id,
        reason: "duplicate_bank_accounts",
        recovery: "review_existing_accounts",
      },
    );
  const message =
    row.lastError?.code === reconnectError.code
      ? reconnectError.message
      : row.lastError?.code === expiredError.code
        ? expiredError.message
        : "This connection has ended. Check existing accounts or start a new authorization.";
  return new AppError("conflict", message, {
    connectionId: row.id,
    recovery: "restart_connection",
  });
}
const stateSchema = z.discriminatedUnion("phase", [
  z.object({ phase: z.literal("waiting"), linkToken: z.string() }),
  z.object({ phase: z.literal("exchanging") }),
  z.object({
    phase: z.literal("exchanged"),
    accessToken: z.string(),
    itemId: z.string(),
    institution: z.string().optional(),
  }),
]);
/** Provider consent remains human-owned. The server stores credentials and never asks an agent for tokens. */
export function createFinanceConnectionHandoffService(options: {
  db: Database;
  now: () => Date;
  encryptionKey?: string;
  log?: (entry: RequestLog) => void;
  plaid?: PlaidConnector;
  /** Transaction webhook destination for the new Item; unset, none is requested. */
  webhookUrl?: string;
  accounts: ReturnType<typeof createFinanceAccountService>;
  findDuplicateAccounts?: (
    userId: string,
    metadata: PlaidAccountIdentityMetadata[],
  ) => Promise<string[]>;
  preparePersistence: (
    item: { accessToken: string; itemId: string; institution?: string | undefined },
    context: FinanceMutationContext,
  ) => Promise<(executor: FinanceTransaction) => Promise<Array<{ id: string }>>>;
}) {
  const { db, now } = options;
  function provider() {
    if (
      !options.plaid?.createHostedLink ||
      !options.plaid.getHostedLinkResult ||
      !options.encryptionKey
    )
      throw new AppError("service_unavailable", "Hosted bank authorization is unavailable.");
    return {
      plaid: options.plaid,
      createHostedLink: options.plaid.createHostedLink.bind(options.plaid),
      getHostedLinkResult: options.plaid.getHostedLinkResult.bind(options.plaid),
      key: options.encryptionKey,
    };
  }
  async function owned(id: string, userId: string) {
    const row = await db.query.financeAccountConnections.findFirst({
      where: and(
        eq(financeAccountConnections.id, id),
        eq(financeAccountConnections.userId, userId),
      ),
    });
    if (!row) throw new AppError("not_found", "The bank connection was not found.");
    return row;
  }
  async function pending(id: string, userId: string, executor: Pick<Database, "select"> = db) {
    const read = await options.accounts.getConnection(userId, id, executor, true);
    const failed = read.data.status === "failed" || read.data.status === "needs_reauth";
    const connected = read.data.status === "connected";
    const outcome: FinanceOutcome = connected
      ? "completed"
      : failed
        ? "failed"
        : read.data.externalHandoff
          ? "external_action_required"
          : "work_remaining";
    return {
      ...read,
      outcome,
      communication: {
        ...read.communication,
        headline: connected
          ? "Bank connection completed."
          : (read.data.lastError?.message ??
            (read.data.externalHandoff
              ? "Complete bank authorization with the provider."
              : "Bank authorization is unavailable. Complete this connection to check its receipt; otherwise start a new attempt.")),
      },
      remainingWork: {
        categories: connected
          ? []
          : [
              failed
                ? "connection_restart"
                : read.data.externalHandoff
                  ? "provider_authorization"
                  : read.data.lastError?.code === "handoff_creation_pending"
                    ? "handoff_creation"
                    : "connection_recovery",
            ],
        count: connected ? 0 : 1,
      },
    };
  }
  return {
    // Determine recovery from the receipt even after a lost response or a
    // competing completion. A terminal record cannot be saved again.
    async directRecoveryError(id: string, userId: string, error: unknown) {
      const row = await owned(id, userId);
      if (row.status !== "pending" && row.status !== "connected") return terminalError(row, error);
      if (row.status === "connected" || row.lastError?.code === "completion_in_progress")
        return new AppError("conflict", "Check Accounts for the latest bank connection status.", {
          connectionId: id,
          recovery: "check_connection",
        });
      if (
        !row.encryptedHandoffState ||
        (row.externalHandoffExpiresAt && row.externalHandoffExpiresAt <= now())
      )
        return terminalError(row);
      return new AppError(
        error instanceof AppError ? error.code : "service_unavailable",
        error instanceof AppError
          ? error.message
          : "Bank authorization was retained securely. Retry completion to save its accounts.",
        { connectionId: id, recovery: "complete_connection" },
      );
    },
    async listRecoverable(userId: string) {
      const at = now();
      const rows = await db
        .select({
          id: connections.id,
          createdAt: connections.createdAt,
          updatedAt: connections.updatedAt,
          expiresAt: connections.externalHandoffExpiresAt,
          lastError: connections.lastError,
        })
        .from(connections)
        .where(
          and(
            retained,
            eq(connections.userId, userId),
            eq(connections.status, "pending"),
            sql`${deadline} > ${at.toISOString()}::timestamptz`,
            sql`coalesce(${connections.lastError}->>'code', '') in ('','connection_persist_failed','completion_in_progress')`,
          ),
        )
        .orderBy(asc(connections.createdAt), asc(connections.id))
        .limit(20);
      return rows.map((row) => ({
        id: row.id,
        createdAt: row.createdAt.toISOString(),
        expiresAt: (row.expiresAt ?? new Date(row.createdAt.getTime() + receiptTtl)).toISOString(),
        busy:
          row.lastError?.code === "completion_in_progress" &&
          row.updatedAt.getTime() + claimTtl > at.getTime(),
      }));
    },
    async expireAbandoned() {
      const at = now();
      await pruneDirectLinks(db, at);
      // Bound each sweep. Recheck the predicate on update so another runtime's
      // successful completion cannot be marked expired.
      const due = and(
        retained,
        eq(connections.status, "pending"),
        sql`${deadline} <= ${at.toISOString()}::timestamptz`,
      );
      const abandoned = db
        .select({ id: connections.id })
        .from(connections)
        .where(due)
        .orderBy(connections.createdAt, connections.id)
        .limit(100);
      await db
        .update(connections)
        .set({
          status: "needs_reauth",
          encryptedHandoffState: null,
          lastError: expiredError,
          version: sql`${connections.version}+1`,
          updatedAt: at,
        })
        .where(and(due, inArray(connections.id, abandoned)));
      const duplicate = and(
        retained,
        eq(connections.status, "failed"),
        sql`${connections.lastError}->>'code' = 'duplicate_bank_accounts'`,
      );
      await db
        .update(connections)
        .set({ encryptedHandoffState: null, version: sql`${connections.version}+1`, updatedAt: at })
        .where(
          and(
            duplicate,
            inArray(
              connections.id,
              db.select({ id: connections.id }).from(connections).where(duplicate).limit(100),
            ),
          ),
        );
    },
    async retainExchange(
      id: string,
      item: { accessToken: string; itemId: string; institution?: string | undefined },
      context: FinanceMutationContext,
    ) {
      // The caller authorized the provider exchange already. Retain its known
      // external result even if policy changes now; complete reauthorizes before
      // reading the provider or committing any account projection.
      if (!options.encryptionKey)
        throw new AppError("service_unavailable", "Bank credential storage is unavailable.");
      const encryptedHandoffState = encryptJson(
        { phase: "exchanged", ...item },
        options.encryptionKey,
      );
      const startedAt = Date.now();
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          await db.transaction(async (tx) => {
            if (!(await markDirectLinkRetained(tx, id, context.userId, now))) return;
            await tx.insert(financeAccountConnections).values({
              id,
              userId: context.userId,
              provider: "plaid",
              encryptedHandoffState,
              createdAt: now(),
              updatedAt: now(),
              externalHandoffExpiresAt: new Date(now().getTime() + receiptTtl),
            });
          });
          return id;
        } catch (error) {
          if (error instanceof AppError) throw error;
          if (attempt < 2) continue;
          options.log?.({
            event: "connector_handoff_failed",
            code: "exchange_persistence_failed",
            provider: "plaid",
            category: "unexpected",
            durationMs: Date.now() - startedAt,
            method: "POST",
            path: "/v1/finances/plaid/exchange",
            requestId: context.requestId,
            status: 503,
          });
          throw new AppError(
            "service_unavailable",
            "Bank authorization completed, but its credentials could not be retained after bounded retries. Do not repeat the consumed token.",
          );
        }
      }
      throw new AppError("internal_error", "Bank exchange retention did not settle.");
    },
    async start(
      input: { provider: "plaid"; idempotencyKey: string },
      context: FinanceMutationContext,
    ) {
      await requireFinanceExecution(db, context, now());
      const { createHostedLink, key } = provider();
      let created = false;
      const receipt = await executeFinanceIdempotently(
        db,
        context,
        {
          operation: "finance.account_connection.start",
          idempotencyKey: input.idempotencyKey,
          payload: input,
        },
        async (tx) => {
          await requireFinanceExecution(tx, context, now());
          const [row] = await tx
            .insert(financeAccountConnections)
            .values({
              userId: context.userId,
              provider: "plaid",
              status: "pending",
              lastError: {
                code: "handoff_creation_pending",
                message:
                  "Provider link creation is in progress. If interrupted, start a new attempt; replay never repeats the provider request.",
                retryable: false,
              },
            })
            .returning();
          if (!row)
            throw new AppError("internal_error", "The bank connection could not be created.");
          created = true;
          return { data: { connectionId: row.id } };
        },
      );
      // The receipt and pending attempt are durable before contacting the provider.
      // A replay only reads this attempt; uncertain provider requests are never repeated.
      if (created) {
        let providerCompleted = false;
        const startedAt = Date.now();
        try {
          const link = await createHostedLink({
            clientName: "nohmi",
            countryCodes: ["US"],
            language: "en",
            linkCustomizationName: "default",
            products: ["transactions"],
            transactions: { daysRequested: 730 },
            userId: context.userId,
            ...(options.webhookUrl ? { webhook: options.webhookUrl } : {}),
          });
          providerCompleted = true;
          await db
            .update(financeAccountConnections)
            .set({
              externalHandoffUrl: link.url,
              externalHandoffExpiresAt: new Date(link.expiresAt),
              encryptedHandoffState: encryptJson(
                { phase: "waiting", linkToken: link.linkToken },
                key,
              ),
              lastError: null,
              updatedAt: now(),
            })
            .where(eq(financeAccountConnections.id, receipt.data.connectionId));
        } catch {
          const code = providerCompleted ? "handoff_persistence_failed" : "provider_handoff_failed";
          // Emit only allowlisted metadata before attempting another database write. A
          // database outage must remain observable without logging a URL or token.
          options.log?.({
            event: "connector_handoff_failed",
            code,
            provider: "plaid",
            category: "unexpected",
            durationMs: Date.now() - startedAt,
            method: "POST",
            path: "/v1/finances/account-connections",
            requestId: context.requestId,
            status: 503,
          });
          await db
            .update(financeAccountConnections)
            .set({
              status: "failed",
              lastError: {
                code,
                message: providerCompleted
                  ? "A provider session was created but could not be saved. Its state is uncertain; do not reuse it. Wait for it to expire before starting a new connection attempt."
                  : "The provider authorization request failed and its result may be uncertain. Do not repeat this attempt; wait before starting a new connection attempt.",
                retryable: false,
              },
              updatedAt: now(),
            })
            .where(eq(financeAccountConnections.id, receipt.data.connectionId));
        }
      }
      const read = await pending(receipt.data.connectionId, context.userId);
      return {
        ...read,
        data: {
          connectionId: receipt.data.connectionId,
          status: read.data.status,
          externalHandoff: read.data.externalHandoff,
        },
      };
    },
    async complete(id: string, context: FinanceMutationContext) {
      await requireFinanceExecution(db, context, now());
      let row = await owned(id, context.userId);
      if (row.status === "connected") return options.accounts.getConnection(context.userId, id);
      if (row.status !== "pending") throw terminalError(row);
      const plaid = options.plaid;
      const key = options.encryptionKey;
      if (!plaid || !key)
        throw new AppError("service_unavailable", "Bank authorization recovery is unavailable.");
      if (!row.encryptedHandoffState)
        throw new AppError(
          "conflict",
          "The provider link was not created or was interrupted. Inspect this attempt and start a new hosted connection.",
        );
      let state = stateSchema.parse(decryptJson(row.encryptedHandoffState, key));
      if (state.phase === "waiting") {
        const { getHostedLinkResult } = provider();
        const result = await getHostedLinkResult(state.linkToken);
        if (result.publicTokens.length === 0) {
          if (row.externalHandoffExpiresAt && row.externalHandoffExpiresAt <= now()) {
            await db
              .update(financeAccountConnections)
              .set({
                status: "needs_reauth",
                encryptedHandoffState: null,
                externalHandoffUrl: null,
                lastError: {
                  code: "handoff_expired",
                  message: "Bank authorization expired. Start a new connection.",
                  retryable: false,
                },
                updatedAt: now(),
              })
              .where(
                and(
                  eq(financeAccountConnections.id, id),
                  eq(financeAccountConnections.version, row.version),
                ),
              );
          }
          return pending(id, context.userId);
        }
        if (result.publicTokens.length !== 1)
          throw new AppError(
            "conflict",
            "This hosted session returned multiple bank connections; start a single-bank session.",
          );
        const publicToken = result.publicTokens[0];
        if (!publicToken)
          throw new AppError("conflict", "The provider consent receipt is unavailable.");
        const metadata = result.accountMetadata?.[publicToken];
        if (metadata && options.findDuplicateAccounts) {
          const duplicateIds = await options.findDuplicateAccounts(
            context.userId,
            metadata.accounts.map((account) => ({
              ...account,
              institutionId: metadata.institutionId,
            })),
          );
          if (duplicateIds.length > 0) {
            await db
              .update(financeAccountConnections)
              .set({
                status: "failed",
                encryptedHandoffState: null,
                externalHandoffUrl: null,
                externalHandoffExpiresAt: null,
                lastError: {
                  code: "duplicate_bank_accounts",
                  message:
                    "These bank accounts are already connected. Review existing accounts before reconnecting.",
                  retryable: false,
                },
                updatedAt: now(),
              })
              .where(
                and(
                  eq(financeAccountConnections.id, id),
                  eq(financeAccountConnections.version, row.version),
                ),
              );
            throw new AppError(
              "conflict",
              "These bank accounts are already connected. Review existing accounts before reconnecting.",
              {
                reason: "duplicate_bank_accounts",
                accountIds: duplicateIds,
              },
            );
          }
        }
        const claimed = await db.transaction(async (tx) => {
          await tx
            .select({ id: financeAccountConnections.id })
            .from(financeAccountConnections)
            .where(
              and(
                eq(financeAccountConnections.id, id),
                eq(financeAccountConnections.userId, context.userId),
              ),
            )
            .for("update");
          await requireFinanceExecution(tx, context, now());
          const [accepted] = await tx
            .update(financeAccountConnections)
            .set({
              encryptedHandoffState: encryptJson({ phase: "exchanging" }, key),
              externalHandoffUrl: null,
              externalHandoffExpiresAt: null,
              version: row.version + 1,
              updatedAt: now(),
              lastError: {
                code: "exchange_in_progress",
                message:
                  "Provider consent is being exchanged. An interrupted exchange must not be retried blindly.",
                retryable: false,
              },
            })
            .where(
              and(
                eq(financeAccountConnections.id, id),
                eq(financeAccountConnections.version, row.version),
              ),
            )
            .returning();
          return accepted;
        });
        if (!claimed)
          throw new AppError(
            "conflict",
            "This connection is already being completed. Reload its status.",
          );
        row = claimed;
        let exchanged: { accessToken: string; itemId: string };
        try {
          exchanged = await plaid.exchangePublicToken(publicToken);
        } catch (error) {
          await db
            .update(financeAccountConnections)
            .set({
              status: "needs_reauth",
              lastError: {
                code: "exchange_uncertain",
                message:
                  "The bank authorization exchange could not be confirmed. Start a new authorization; do not retry its consumed token.",
                retryable: false,
              },
              updatedAt: now(),
            })
            .where(eq(financeAccountConnections.id, id));
          throw error;
        }
        state = {
          phase: "exchanged",
          ...exchanged,
          ...(result.institutions?.[publicToken]
            ? { institution: result.institutions[publicToken] }
            : {}),
        };
        const encryptedState = encryptJson(state, key);
        const persistenceStartedAt = Date.now();
        // Reuse the known result; the single-use provider exchange must never be repeated.
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            const [persisted] = await db
              .update(financeAccountConnections)
              .set({
                encryptedHandoffState: encryptedState,
                lastError: null,
                externalHandoffExpiresAt: new Date(now().getTime() + receiptTtl),
                updatedAt: now(),
              })
              .where(
                and(
                  eq(financeAccountConnections.id, id),
                  eq(financeAccountConnections.userId, context.userId),
                  eq(financeAccountConnections.version, claimed.version),
                  eq(financeAccountConnections.status, "pending"),
                ),
              )
              .returning();
            if (!persisted)
              throw new AppError(
                "conflict",
                "The bank connection changed while saving its exchange.",
              );
            row = persisted;
            break;
          } catch {
            if (attempt < 2) continue;
            options.log?.({
              event: "connector_handoff_failed",
              code: "exchange_persistence_failed",
              provider: "plaid",
              category: "unexpected",
              durationMs: Date.now() - persistenceStartedAt,
              method: "POST",
              path: "/v1/finances/account-connections/:id/complete",
              requestId: context.requestId,
              status: 503,
            });
            await db
              .update(financeAccountConnections)
              .set({
                status: "needs_reauth",
                lastError: {
                  code: "exchange_persistence_failed",
                  message:
                    "Provider authorization completed, but its credentials could not be saved after bounded retries. This attempt needs recovery; do not repeat its consumed token.",
                  retryable: false,
                },
                updatedAt: now(),
              })
              .where(
                and(
                  eq(financeAccountConnections.id, id),
                  eq(financeAccountConnections.version, claimed.version),
                ),
              );
            throw new AppError(
              "service_unavailable",
              "Provider authorization completed, but its credentials could not be retained. Inspect connection recovery before reconnecting.",
            );
          }
        }
      }
      if (state.phase === "exchanging")
        throw new AppError(
          "conflict",
          "Bank token exchange is in progress or uncertain. Read connection status; an interrupted exchange requires fresh provider authorization.",
        );
      if (state.phase !== "exchanged") return pending(id, context.userId);
      // Reusing a durably stored exchange result never repeats the single-use provider exchange.
      await requireFinanceExecution(db, context, now());

      const at = now();
      const expiresAt =
        row.externalHandoffExpiresAt ?? new Date(row.createdAt.getTime() + receiptTtl);
      const ownedVersion = (version: number) =>
        and(
          eq(connections.id, id),
          eq(connections.userId, context.userId),
          eq(connections.status, "pending"),
          eq(connections.version, version),
        );
      if (expiresAt <= at) {
        await db
          .update(connections)
          .set({
            status: "needs_reauth",
            encryptedHandoffState: null,
            lastError: expiredError,
            updatedAt: at,
            version: row.version + 1,
          })
          .where(ownedVersion(row.version));
        throw new AppError("conflict", expiredError.message);
      }
      if (
        row.lastError?.code === "completion_in_progress" &&
        row.updatedAt.getTime() + claimTtl > at.getTime()
      )
        throw new AppError("conflict", "This bank connection is already being saved.");
      // Version is the lease fence. No provider I/O occurs under a database lock.
      const [claim] = await db
        .update(connections)
        .set({
          version: row.version + 1,
          updatedAt: at,
          lastError: {
            code: "completion_in_progress",
            message: "Bank accounts are being saved.",
            retryable: true,
          },
        })
        .where(ownedVersion(row.version))
        .returning();
      if (!claim) throw new AppError("conflict", "This bank connection changed. Check its status.");
      const claimVersion = claim.version;
      const exchanged = state;
      try {
        const persist = await options.preparePersistence(exchanged, context);
        await db.transaction(async (tx) => {
          const [current] = await tx
            .select()
            .from(financeAccountConnections)
            .where(
              and(
                eq(financeAccountConnections.id, id),
                eq(financeAccountConnections.userId, context.userId),
              ),
            )
            .for("update");
          if (!current) throw new AppError("not_found", "The bank connection was not found.");
          if (current.status === "connected") return;
          if (
            current.version !== claimVersion ||
            expiresAt <= now() ||
            now().getTime() >= at.getTime() + claimTtl ||
            !current.encryptedHandoffState ||
            stateSchema.parse(decryptJson(current.encryptedHandoffState, key)).phase !== "exchanged"
          )
            throw new AppError("conflict", "The bank connection changed. Reload its status.");
          await requireFinanceExecution(tx, context, now());
          const accounts = await persist(tx);
          if (expiresAt <= now() || now().getTime() >= at.getTime() + claimTtl)
            throw new AppError(
              "conflict",
              "The bank connection expired while saving. Check its status.",
            );
          await tx
            .update(financeAccountConnections)
            .set({
              status: "connected",
              accountIds: accounts.map((account) => account.id),
              encryptedHandoffState: null,
              externalHandoffUrl: null,
              externalHandoffExpiresAt: null,
              lastError: null,
              version: current.version + 1,
              updatedAt: now(),
            })
            .where(eq(financeAccountConnections.id, id));
        });
      } catch (error) {
        const duplicate =
          error instanceof AppError &&
          error.code === "conflict" &&
          typeof error.details === "object" &&
          error.details !== null &&
          "reason" in error.details &&
          error.details.reason === "duplicate_bank_accounts";
        const reconnect = error instanceof ConnectorError && error.disposition === "reconnect";
        const [saved] = await db
          .update(financeAccountConnections)
          .set({
            ...(duplicate || reconnect
              ? {
                  status: reconnect ? ("needs_reauth" as const) : ("failed" as const),
                  encryptedHandoffState: null,
                  externalHandoffExpiresAt: null,
                }
              : {}),
            version: claimVersion + 1,
            lastError: reconnect
              ? reconnectError
              : {
                  code: duplicate ? "duplicate_bank_accounts" : "connection_persist_failed",
                  message: duplicate
                    ? "These bank accounts are already connected. Review your existing accounts."
                    : "Authorized bank details were retained securely. Retry completion to save the accounts; provider consent will not be exchanged again.",
                  retryable: !duplicate,
                },
            updatedAt: now(),
          })
          .where(ownedVersion(claimVersion))
          .returning();
        if (saved && (duplicate || reconnect)) throw terminalError(saved, error);
        throw error;
      }
      return options.accounts.getConnection(context.userId, id);
    },
  };
}
