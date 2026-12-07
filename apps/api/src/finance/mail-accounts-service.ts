import {
  auditEvents,
  calendarAccounts,
  type Database,
  financeAccounts,
  financeMailAccountFinds,
} from "@personal-os/database";
import {
  type AnswerFinanceMailAccountInput,
  type FinanceMailAccountEvidence,
  type FinanceMailAccountFind,
  type FinanceMailAccounts,
  financeMailAccountIsLinked,
  financeMailSearchQuery,
  financeMailSenderAddress,
  findFinanceMailAccount,
  mailProviderAuthentication,
} from "@personal-os/domain";
import { and, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import type { ConnectedMailGateway } from "../connector-service.js";
import { AppError } from "../errors.js";
import type { FinanceMutationContext } from "./context.js";

type Row = typeof financeMailAccountFinds.$inferSelect;
type Found = FinanceMailAccountEvidence & {
  mailAccountId: string;
  sender: string;
  remoteThreadId: string;
  receivedAt: Date;
};

/** The subjects an IMAP mailbox is searched for; Gmail runs `financeMailSearchQuery`. */
const imapSubjects = [
  "statement",
  "alert",
  "payment due",
  "ending in",
  "balance",
  "autopay",
  "payment received",
  "direct deposit",
] as const;
const scanLimit = 60;

const findKey = (find: Pick<Found, "institutionKey" | "last4">) =>
  `${find.institutionKey}:${find.last4 ?? "-"}`;

function value(row: Row): FinanceMailAccountFind {
  return {
    id: row.id,
    revision: row.revision,
    institution: row.institution,
    kind: row.kind,
    last4: row.last4,
    sender: row.sender,
    receivedAt: row.receivedAt.toISOString(),
    mailAccountId: row.mailAccountId,
    answer: row.answer,
  };
}

/** The sender's address alone, without a display name. */
const address = (from: string) => (financeMailSenderAddress(from) ?? "").slice(0, 320);

/**
 * One find per institution and last four, newest email first. A find without digits is dropped
 * when the same bank has one with digits, since it's most likely the same account.
 */
export function collapseFinds(found: readonly Found[]): Found[] {
  const byKey = new Map<string, Found>();
  for (const find of [...found].sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())) {
    const key = findKey(find);
    const known = byKey.get(key);
    if (!known) byKey.set(key, find);
    else if (known.kind === "account" && find.kind !== "account")
      byKey.set(key, { ...known, kind: find.kind });
  }
  const withDigits = new Set(
    [...byKey.values()].filter((find) => find.last4).map((find) => find.institutionKey),
  );
  return [...byKey.values()].filter((find) => find.last4 || !withDigits.has(find.institutionKey));
}

/**
 * Accounts found in connected Mail that aren't linked yet. The scan reads statements and alerts
 * through the provider's own search and keeps only the bank, kind, last four and a reference to
 * the email; the person's answer is kept so a find is asked about once.
 */
export function createFinanceMailAccountsService({
  db,
  now,
  gateway,
}: {
  db: Database;
  now: () => Date;
  gateway: Pick<ConnectedMailGateway, "searchConnectedMail">;
}) {
  async function linkedAccounts(userId: string) {
    return (
      await db
        .select({
          institution: financeAccounts.institution,
          mask: financeAccounts.providerAccountMask,
        })
        .from(financeAccounts)
        .where(and(eq(financeAccounts.userId, userId), ne(financeAccounts.provider, "manual")))
    ).map((row) => ({ institution: row.institution, mask: row.mask ?? null }));
  }

  async function list(userId: string): Promise<FinanceMailAccounts> {
    const [mail] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(calendarAccounts)
      .where(and(eq(calendarAccounts.userId, userId), eq(calendarAccounts.mailEnabled, true)));
    const linked = await linkedAccounts(userId);
    const rows = await db
      .select()
      .from(financeMailAccountFinds)
      .where(
        and(eq(financeMailAccountFinds.userId, userId), isNull(financeMailAccountFinds.answer)),
      )
      .orderBy(desc(financeMailAccountFinds.receivedAt), desc(financeMailAccountFinds.id));
    return {
      mailConnected: (mail?.count ?? 0) > 0,
      // A bank linked since the scan answers its own find.
      finds: rows.filter((row) => !financeMailAccountIsLinked(row, linked)).map(value),
    };
  }

  return {
    getFinanceMailAccounts: list,

    /** Searches connected Mail now and records what it finds, keeping every earlier answer. */
    async scanFinanceMailAccounts(context: FinanceMutationContext): Promise<FinanceMailAccounts> {
      const userId = context.userId;
      if (!gateway.searchConnectedMail)
        throw new AppError("service_unavailable", "Mail search isn't available right now.");
      const searched = await gateway.searchConnectedMail(userId, {
        gmailQuery: financeMailSearchQuery,
        since: new Date(now().getTime() - 365 * 86_400_000),
        subjects: imapSubjects,
        limit: scanLimit,
      });
      if (searched.length && searched.every((result) => result.failed))
        throw new AppError(
          "service_unavailable",
          "Couldn’t search Mail right now. Check the connection in Settings and try again.",
        );
      const linked = await linkedAccounts(userId);
      const found = collapseFinds(
        searched.flatMap((result) =>
          result.messages.flatMap((message) => {
            const evidence = findFinanceMailAccount({
              ...message,
              authentication: mailProviderAuthentication(
                result.provider,
                message.authenticationResults,
              ),
            });
            const receivedAt = new Date(message.receivedAt);
            return evidence && !Number.isNaN(receivedAt.getTime())
              ? [
                  {
                    ...evidence,
                    mailAccountId: result.mailAccountId,
                    sender: address(message.from),
                    remoteThreadId: message.remoteThreadId,
                    receivedAt,
                  },
                ]
              : [];
          }),
        ),
      ).filter((find) => !financeMailAccountIsLinked(find, linked));
      const stamp = now();
      for (const find of found)
        await db
          .insert(financeMailAccountFinds)
          .values({
            userId,
            mailAccountId: find.mailAccountId,
            findKey: findKey(find),
            institutionKey: find.institutionKey,
            institution: find.institution,
            kind: find.kind,
            last4: find.last4,
            sender: find.sender,
            remoteThreadId: find.remoteThreadId,
            receivedAt: find.receivedAt,
          })
          .onConflictDoUpdate({
            target: [financeMailAccountFinds.userId, financeMailAccountFinds.findKey],
            set: {
              mailAccountId: find.mailAccountId,
              kind: find.kind,
              sender: find.sender,
              remoteThreadId: find.remoteThreadId,
              receivedAt: find.receivedAt,
              updatedAt: stamp,
            },
            // Only a newer email replaces the reference; the answer is never touched.
            setWhere: sql`${financeMailAccountFinds.receivedAt} < ${find.receivedAt}`,
          });
      return list(userId);
    },

    /** Records Connect, Not mine or Closed for a find, or takes the answer back for Undo. */
    async answerFinanceMailAccount(
      id: string,
      input: AnswerFinanceMailAccountInput,
      context: FinanceMutationContext,
    ): Promise<{ find: FinanceMailAccountFind }> {
      return db.transaction(async (tx) => {
        const [before] = await tx
          .select()
          .from(financeMailAccountFinds)
          .where(
            and(
              eq(financeMailAccountFinds.id, id),
              eq(financeMailAccountFinds.userId, context.userId),
            ),
          )
          .for("update");
        if (!before) throw new AppError("not_found", "That account was not found.");
        if (before.revision !== input.revision)
          throw new AppError("conflict", "This changed since it was shown. Check again.");
        const stamp = now();
        const [after] = await tx
          .update(financeMailAccountFinds)
          .set({
            answer: input.answer,
            answeredAt: input.answer ? stamp : null,
            revision: sql`${financeMailAccountFinds.revision} + 1`,
            updatedAt: stamp,
          })
          .where(eq(financeMailAccountFinds.id, before.id))
          .returning();
        if (!after) throw new AppError("internal_error", "The answer could not be saved.");
        await tx.insert(auditEvents).values(
          auditValues({
            action: "finance.mail_account_answered",
            before: { answer: before.answer },
            after: { answer: after.answer, via: "finance_setup" },
            entityId: before.id,
            entityType: "finance_mail_account_find",
            principal: context,
            requestId: context.requestId,
          }),
        );
        return { find: value(after) };
      });
    },
  };
}
