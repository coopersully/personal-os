import { randomUUID } from "node:crypto";
import type { MailSearchHeader } from "@personal-os/connectors";
import {
  auditEvents,
  calendarAccounts,
  type Database,
  type FinanceMailScanMailboxProgress,
  financeAccounts,
  financeMailAccountFinds,
  financeMailScanRuns,
  financeProviderItems,
} from "@personal-os/database";
import {
  type AnswerFinanceMailAccountInput,
  type FinanceMailAccountEvidence,
  type FinanceMailAccountFind,
  type FinanceMailAccounts,
  type FinanceMailScan,
  financeMailAccountIsLinked,
  financeMailDomainFromUrl,
  financeMailGmailQuery,
  financeMailImapSubjects,
  financeMailInstitutionFor,
  financeMailLinkedInstitutions,
  financeMailScanLimits,
  financeMailSenderAddress,
  financeMailSenderAuthenticated,
  financeMailSenderDomains,
  financeMailSenderInstitution,
  findFinanceMailAccount,
  mailProviderAuthentication,
} from "@personal-os/domain";
import { and, asc, desc, eq, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import type { ConnectedMailGateway, MailboxScanOutcome } from "../connectors/service.js";
import { AppError } from "../errors.js";
import type { FinanceMutationContext } from "./context.js";

type Row = typeof financeMailAccountFinds.$inferSelect;
type RunRow = typeof financeMailScanRuns.$inferSelect;
type Mailbox = FinanceMailScanMailboxProgress;
type Found = FinanceMailAccountEvidence & {
  mailAccountId: string;
  sender: string;
  remoteThreadId: string;
  receivedAt: Date;
};

/**
 * Bounds for the background look. A page reads at most 100 senders and subjects; a pass reads
 * at most two pages per mailbox, and passes are at least 30 seconds apart. That keeps one Gmail
 * mailbox near 2,000 quota units a minute at most (5 per list, 5 per message read), well inside
 * the per-user limit the Mail sync shares. The lease outlives one page (45 seconds) and is
 * renewed after each.
 */
export const financeMailScanTiming = {
  /** Gmail lists at most 100 per page; an IMAP page repeats its searches, so it reads more. */
  pageSize: { google: 100, icloud: 200 },
  pagesPerPass: 2,
  passIntervalMs: 30_000,
  leaseMs: 120_000,
  /** Transient failures before a mailbox is given up on for this look. */
  maxAttempts: 4,
  /** Passes that fail outright (not a provider failure) before the whole look is given up. */
  maxPassFailures: 3,
  retryDelaysMs: [30_000, 120_000, 300_000],
  /** The longest a provider's Retry-After may hold one mailbox back. */
  maxRetryAfterMs: 15 * 60_000,
  /** A finished look this recent is shown again rather than started over. */
  reuseFinishedMs: 60 * 60_000,
} as const;

// The last four alone cannot identify a product. Without a suffix the strongest
// source available is one provider thread in one of the owner's mailboxes.
const VERIFIED_FIND_PREFIX = "attested:v2:";
type FindIdentity = Pick<
  Found,
  "institutionKey" | "kind" | "last4" | "mailAccountId" | "remoteThreadId"
>;
const identityParts = (find: FindIdentity) =>
  [
    find.institutionKey,
    find.kind,
    find.last4 ?? ([find.mailAccountId, find.remoteThreadId] as const),
  ] as const;
const legacyFindKey = (find: FindIdentity) => JSON.stringify(identityParts(find));
const findKey = (find: FindIdentity) => VERIFIED_FIND_PREFIX + legacyFindKey(find);
const equivalentFindWhere = (userId: string, find: FindIdentity) => {
  const [institution, kind, suffix] = identityParts(find);
  return and(
    eq(financeMailAccountFinds.userId, userId),
    eq(financeMailAccountFinds.institutionKey, institution),
    eq(financeMailAccountFinds.kind, kind),
    typeof suffix === "string"
      ? eq(financeMailAccountFinds.last4, suffix)
      : and(
          isNull(financeMailAccountFinds.last4),
          eq(financeMailAccountFinds.mailAccountId, suffix[0]),
          eq(financeMailAccountFinds.remoteThreadId, suffix[1]),
        ),
  );
};

const legacyDecisionWhere = (userId: string, find: FindIdentity) =>
  and(
    equivalentFindWhere(userId, find),
    isNotNull(financeMailAccountFinds.answer),
    sql`${financeMailAccountFinds.findKey} NOT LIKE ${`${VERIFIED_FIND_PREFIX}%`}`,
  );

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

function scanValue(run: RunRow): FinanceMailScan {
  return {
    id: run.id,
    state: run.status,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString() ?? null,
    found: run.found,
    mailboxes: run.mailboxes.map((mailbox) => ({
      mailAccountId: mailbox.mailAccountId,
      provider: mailbox.provider,
      address: mailbox.address,
      state: mailbox.state,
      examined: mailbox.examined,
      total: mailbox.total,
      capped: mailbox.capped ?? false,
      failure: mailbox.failure,
    })),
  };
}

/** The sender's address alone, without a display name. */
const address = (from: string) => (financeMailSenderAddress(from) ?? "").slice(0, 320);

/** Only collapse equivalent evidence. A different thread without digits stays visible. */
export function collapseFinds(found: readonly Found[]): Found[] {
  const byKey = new Map<string, Found>();
  for (const find of [...found].sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime())) {
    const key = findKey(find);
    if (!byKey.has(key)) byKey.set(key, find);
  }
  return [...byKey.values()];
}

const finished = (mailbox: Mailbox) => mailbox.state === "done" || mailbox.state === "failed";

/**
 * Accounts found in connected Mail that aren't linked yet. A look through Mail runs in the
 * background as a durable, leased job: it reads senders and subjects for every match, opens a
 * body only from a known bank, and keeps only the bank, kind, last four and a reference to the
 * email. The person's answer is kept so a find is asked about once.
 */
export function createFinanceMailAccountsService({
  db,
  now,
  gateway,
  wake,
}: {
  db: Database;
  now: () => Date;
  gateway: Pick<ConnectedMailGateway, "listScannableMailboxes" | "scanMailboxPage">;
  /** Starts a pass soon after a look is queued; the scheduler picks it up regardless. */
  wake?: () => void;
}) {
  /**
   * The person's linked accounts with the bank each belongs to, and the banks they've linked
   * that aren't on the reviewed list, as institutions only their own mail is read for.
   */
  async function linkedContext(userId: string) {
    const rows = await db
      .select({
        institution: financeAccounts.institution,
        mask: financeAccounts.providerAccountMask,
        providerType: financeAccounts.providerType,
        subtype: financeAccounts.providerSubtype,
        url: sql<string | null>`${financeProviderItems.institutionBranding}->>'url'`,
      })
      .from(financeAccounts)
      .leftJoin(
        financeProviderItems,
        and(
          eq(financeProviderItems.id, financeAccounts.providerItemRecordId),
          eq(financeProviderItems.userId, financeAccounts.userId),
        ),
      )
      .where(
        and(
          eq(financeAccounts.userId, userId),
          ne(financeAccounts.provider, "manual"),
          eq(financeAccounts.status, "connected"),
        ),
      );
    const own = financeMailLinkedInstitutions(
      rows.map((row) => ({ institution: row.institution, url: row.url ?? null })),
    );
    const linked = rows.map((row) => {
      const domain = row.url ? financeMailDomainFromUrl(row.url) : null;
      const byDomain = domain
        ? (financeMailSenderInstitution(`bank@${domain}`, own)?.key ?? null)
        : null;
      return {
        institution: row.institution,
        mask: row.mask ?? null,
        kind: row.providerType === "credit" ? "credit_card" : (row.subtype ?? row.providerType),
        institutionKey: financeMailInstitutionFor(row.institution) ?? byDomain,
      };
    });
    return { own, linked };
  }

  async function latestRun(userId: string) {
    const [run] = await db
      .select()
      .from(financeMailScanRuns)
      .where(eq(financeMailScanRuns.userId, userId))
      .orderBy(desc(financeMailScanRuns.createdAt), desc(financeMailScanRuns.id))
      .limit(1);
    return run ?? null;
  }

  async function list(userId: string): Promise<FinanceMailAccounts> {
    const enabled = await db
      .select({ id: calendarAccounts.id, address: calendarAccounts.email })
      .from(calendarAccounts)
      .where(
        and(
          eq(calendarAccounts.userId, userId),
          eq(calendarAccounts.mailEnabled, true),
          ne(calendarAccounts.provider, "local"),
        ),
      );
    const { linked } = await linkedContext(userId);
    const rows = await db
      .select()
      .from(financeMailAccountFinds)
      .where(
        and(
          eq(financeMailAccountFinds.userId, userId),
          or(
            isNull(financeMailAccountFinds.answer),
            sql`${financeMailAccountFinds.findKey} NOT LIKE ${`${VERIFIED_FIND_PREFIX}%`}`,
          ),
        ),
      )
      .orderBy(desc(financeMailAccountFinds.receivedAt), desc(financeMailAccountFinds.id));
    const legacyDecisions = new Set(
      rows
        .filter((row) => row.answer !== null && !row.findKey.startsWith(VERIFIED_FIND_PREFIX))
        .map(findKey),
    );
    const enabledIds = new Set(enabled.map((row) => row.id));
    const run = await latestRun(userId);
    const unchecked = enabled.filter(
      (row) => !run?.mailboxes.some((mailbox) => mailbox.mailAccountId === row.id),
    );
    return {
      mailConnected: enabled.length > 0,
      ...(unchecked.length
        ? { uncheckedMailboxes: unchecked.map((row) => (row.address || "Mailbox").slice(0, 320)) }
        : {}),
      // A bank linked since the scan answers its own find.
      finds: rows
        .filter(
          (row) =>
            row.answer === null &&
            row.findKey.startsWith(VERIFIED_FIND_PREFIX) &&
            !legacyDecisions.has(findKey(row)),
        )
        .filter((row) => enabledIds.has(row.mailAccountId))
        .filter((row) => !financeMailAccountIsLinked(row, linked))
        .map(value),
      scan: run
        ? scanValue({
            ...run,
            mailboxes: run.mailboxes.filter((row) => enabledIds.has(row.mailAccountId)),
          })
        : null,
    };
  }

  /** Starts a look, or returns the one already open or one that finished moments ago. */
  async function start(userId: string) {
    if (!gateway.listScannableMailboxes || !gateway.scanMailboxPage)
      throw new AppError("service_unavailable", "Mail search isn't available right now.");
    const available = await gateway.listScannableMailboxes(userId);
    const stamp = now();
    return db.transaction(async (tx) => {
      // One look at a time per person, even when two requests start one together.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`finance-mail-scan:${userId}`}, 0))`,
      );
      const [latest] = await tx
        .select()
        .from(financeMailScanRuns)
        .where(eq(financeMailScanRuns.userId, userId))
        .orderBy(desc(financeMailScanRuns.createdAt), desc(financeMailScanRuns.id))
        .limit(1);
      if (latest && (latest.status === "queued" || latest.status === "running"))
        return { created: false };
      // Rotate the bounded batch on retry so the same first 20 never starve a later source.
      const last = latest?.mailboxes.at(-1)?.mailAccountId;
      const offset =
        available.length > 20 ? available.findIndex((row) => row.mailAccountId === last) + 1 : 0;
      const mailboxes = [...available.slice(offset), ...available.slice(0, offset)].slice(0, 20);
      const sameMailboxes =
        latest?.mailboxes.length === mailboxes.length &&
        latest.mailboxes.every((row) =>
          mailboxes.some((mailbox) => mailbox.mailAccountId === row.mailAccountId),
        );
      // A look where a mailbox failed is never reused: it may have been reconnected since.
      if (
        latest?.status === "done" &&
        sameMailboxes &&
        latest.mailboxes.every((row) => row.state !== "failed" && !row.capped) &&
        latest.finishedAt &&
        stamp.getTime() - latest.finishedAt.getTime() < financeMailScanTiming.reuseFinishedMs
      )
        return { created: false };
      if (!mailboxes.length) return { created: false };
      await tx.insert(financeMailScanRuns).values({
        userId,
        status: "queued",
        mailboxes: mailboxes.map(
          (mailbox): Mailbox => ({
            ...mailbox,
            state: "queued",
            examined: 0,
            total: null,
            opened: 0,
            cursor: null,
            failure: null,
            attempts: 0,
            notBefore: null,
          }),
        ),
        nextAttemptAt: stamp,
        startedAt: stamp,
        createdAt: stamp,
        updatedAt: stamp,
      });
      return { created: true };
    });
  }

  const due = (stamp: Date) =>
    or(
      and(eq(financeMailScanRuns.status, "queued"), lte(financeMailScanRuns.nextAttemptAt, stamp)),
      and(
        eq(financeMailScanRuns.status, "running"),
        lte(financeMailScanRuns.leaseExpiresAt, stamp),
      ),
    );

  /** Claims one due run: queued and due, or running with an expired lease. */
  async function claim(runId: string) {
    const claimId = randomUUID();
    const stamp = now();
    const [run] = await db
      .update(financeMailScanRuns)
      .set({
        status: "running",
        leaseClaimId: claimId,
        leaseExpiresAt: new Date(stamp.getTime() + financeMailScanTiming.leaseMs),
        updatedAt: stamp,
      })
      .where(and(eq(financeMailScanRuns.id, runId), due(stamp)))
      .returning();
    return run ? { run, claimId } : null;
  }

  /** Where `claimId` still holds the run's lease; every write under a claim checks it. */
  const fenced = (runId: string, claimId: string, stamp: Date) =>
    and(
      eq(financeMailScanRuns.id, runId),
      eq(financeMailScanRuns.status, "running"),
      eq(financeMailScanRuns.leaseClaimId, claimId),
      sql`${financeMailScanRuns.leaseExpiresAt} > ${stamp}`,
    );

  const lostLease = () =>
    new AppError("conflict", "The look through Mail was taken over by another pass.");

  /** Saves one page's progress and finds together, and renews the lease. */
  async function commitPage(
    run: RunRow,
    claimId: string,
    mailboxes: Mailbox[],
    finds: readonly Found[],
    mailboxIndex: number,
  ) {
    const stamp = now();
    return db.transaction(async (tx) => {
      const [held] = await tx
        .select({ found: financeMailScanRuns.found })
        .from(financeMailScanRuns)
        .where(fenced(run.id, claimId, stamp))
        .for("update");
      if (!held) throw lostLease();
      const source = mailboxes[mailboxIndex];
      if (!source) throw lostLease();
      const [consent] = await tx
        .select({ id: calendarAccounts.id })
        .from(calendarAccounts)
        .where(
          and(
            eq(calendarAccounts.id, source.mailAccountId),
            eq(calendarAccounts.userId, run.userId),
            eq(calendarAccounts.mailEnabled, true),
          ),
        )
        .for("share");
      if (!consent)
        mailboxes[mailboxIndex] = {
          ...source,
          state: "failed",
          failure: "unavailable",
          cursor: null,
          notBefore: null,
        };
      let inserted = 0;
      for (const find of consent ? finds : []) {
        const key = findKey(find);
        // Revalidate unanswered evidence in place. Historical decisions suppress equivalent
        // suggestions but never relabel their original, unverified source as trusted.
        const table = financeMailAccountFinds;
        const legacyMatches = and(
          eq(table.userId, run.userId),
          or(
            eq(table.findKey, legacyFindKey(find)),
            eq(table.findKey, [find.institutionKey, find.last4 ?? "-"].join(":")),
          ),
          eq(table.kind, find.kind),
          find.last4
            ? eq(table.last4, find.last4)
            : and(
                isNull(table.last4),
                eq(table.mailAccountId, find.mailAccountId),
                eq(table.remoteThreadId, find.remoteThreadId),
              ),
        );
        // All writers lock the attested row before related legacy decision rows.
        const [attested] = await tx
          .select({ id: table.id })
          .from(table)
          .where(and(eq(table.userId, run.userId), eq(table.findKey, key)))
          .for("update");
        const legacy = await tx
          .select({ id: table.id, answer: table.answer })
          .from(table)
          .where(legacyMatches)
          .orderBy(asc(table.createdAt), asc(table.id))
          .for("update");
        if (legacy.some((row) => row.answer !== null)) continue;
        const revalidateId = !attested ? legacy[0]?.id : undefined;
        const revalidated = revalidateId
          ? await tx
              .update(table)
              .set({
                findKey: key,
                revision: sql`${table.revision} + 1`,
                institution: find.institution,
                mailAccountId: find.mailAccountId,
                sender: find.sender,
                remoteThreadId: find.remoteThreadId,
                receivedAt: find.receivedAt,
                updatedAt: stamp,
              })
              .where(and(legacyMatches, eq(table.id, revalidateId), isNull(table.answer)))
              .returning({ id: table.id })
          : [];
        const [row] = await tx
          .insert(financeMailAccountFinds)
          .values({
            userId: run.userId,
            mailAccountId: find.mailAccountId,
            findKey: key,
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
              revision: sql`${table.revision} + 1`,
              institution: find.institution,
              mailAccountId: find.mailAccountId,
              kind: find.kind,
              sender: find.sender,
              remoteThreadId: find.remoteThreadId,
              receivedAt: find.receivedAt,
              updatedAt: stamp,
            },
            // Keep accepted evidence immutable so its original answer and Undo still agree.
            setWhere: sql`${table.answer} IS NULL AND ${table.receivedAt} < ${find.receivedAt}`,
          })
          .returning({ inserted: sql<boolean>`(xmax = 0)` });
        if (row?.inserted || revalidated.length > 0) {
          if (row?.inserted) inserted += 1;
          // A newly conflicting product warrants another look at an already open sibling,
          // not an answer carried over from a card rendered before this evidence arrived.
          await tx
            .update(table)
            .set({ revision: sql`${table.revision} + 1`, updatedAt: stamp })
            .where(
              and(
                eq(table.userId, run.userId),
                isNull(table.answer),
                eq(table.institutionKey, find.institutionKey),
                ne(table.kind, find.kind),
                find.last4
                  ? eq(table.last4, find.last4)
                  : and(
                      isNull(table.last4),
                      eq(table.mailAccountId, find.mailAccountId),
                      eq(table.remoteThreadId, find.remoteThreadId),
                    ),
              ),
            );
        }
      }
      const [updated] = await tx
        .update(financeMailScanRuns)
        .set({
          mailboxes,
          found: held.found + inserted,
          leaseExpiresAt: new Date(stamp.getTime() + financeMailScanTiming.leaseMs),
          updatedAt: stamp,
        })
        .where(eq(financeMailScanRuns.id, run.id))
        .returning();
      if (!updated) throw lostLease();
      return updated;
    });
  }

  /** Ends a pass: the run finishes when every mailbox has, or waits for its next pass. */
  async function release(run: RunRow, claimId: string, mailboxes: Mailbox[]) {
    const stamp = now();
    const open = mailboxes.filter((mailbox) => !finished(mailbox));
    const held = open.flatMap((mailbox) =>
      mailbox.notBefore ? [new Date(mailbox.notBefore).getTime()] : [],
    );
    // Wait out a provider's hold only when every open mailbox is held back.
    const nextAttemptAt = new Date(
      Math.max(
        stamp.getTime() + financeMailScanTiming.passIntervalMs,
        open.length && held.length === open.length ? Math.min(...held) : 0,
      ),
    );
    const [updated] = await db
      .update(financeMailScanRuns)
      .set({
        mailboxes,
        status: open.length
          ? "queued"
          : mailboxes.some((mailbox) => mailbox.state === "done")
            ? "done"
            : "failed",
        finishedAt: open.length ? null : stamp,
        leaseClaimId: null,
        leaseExpiresAt: null,
        nextAttemptAt,
        updatedAt: stamp,
      })
      .where(fenced(run.id, claimId, stamp))
      .returning();
    if (!updated) throw lostLease();
    return updated;
  }

  /**
   * Counts a pass that threw. After `maxPassFailures` the look stops as failed, with every
   * unfinished mailbox marked unavailable, instead of being retried forever.
   */
  async function recordPassFailure(runId: string, claimId: string) {
    const stamp = now();
    await db.transaction(async (tx) => {
      const [held] = await tx
        .select()
        .from(financeMailScanRuns)
        .where(fenced(runId, claimId, stamp))
        .for("update");
      if (!held) return;
      const passFailures = held.passFailures + 1;
      if (passFailures < financeMailScanTiming.maxPassFailures) {
        await tx
          .update(financeMailScanRuns)
          .set({ passFailures, updatedAt: stamp })
          .where(eq(financeMailScanRuns.id, runId));
        return;
      }
      const mailboxes = held.mailboxes.map((mailbox) =>
        finished(mailbox)
          ? mailbox
          : {
              ...mailbox,
              state: "failed" as const,
              failure: "unavailable" as const,
              cursor: null,
              notBefore: null,
            },
      );
      await tx
        .update(financeMailScanRuns)
        .set({
          passFailures,
          mailboxes,
          status: mailboxes.some((mailbox) => mailbox.state === "done") ? "done" : "failed",
          finishedAt: stamp,
          leaseClaimId: null,
          leaseExpiresAt: null,
          updatedAt: stamp,
        })
        .where(eq(financeMailScanRuns.id, runId));
    });
  }

  /** A failed page: who can fix it decides whether the mailbox waits or stops. */
  function afterFailure(
    mailbox: Mailbox,
    outcome: Extract<MailboxScanOutcome, { ok: false }>,
  ): Mailbox {
    if (outcome.recovery !== "retry")
      return { ...mailbox, state: "failed", failure: outcome.recovery, notBefore: null };
    const attempts = mailbox.attempts + 1;
    if (attempts >= financeMailScanTiming.maxAttempts)
      return { ...mailbox, state: "failed", failure: "unavailable", attempts, notBefore: null };
    const delays = financeMailScanTiming.retryDelaysMs;
    const delay = Math.min(
      financeMailScanTiming.maxRetryAfterMs,
      Math.max(outcome.retryAfterMs ?? 0, delays[Math.min(attempts, delays.length) - 1] ?? 0),
    );
    return {
      ...mailbox,
      state: "running",
      attempts,
      notBefore: new Date(now().getTime() + delay).toISOString(),
    };
  }

  /**
   * Open only a known or linked bank with connector-attested authentication. Missing provenance
   * marks this mailbox unavailable instead of implying there were no accounts. Open at most
   * `bodiesPerInstitution` per bank so the body budget reaches every sender.
   */
  function opener(
    mailbox: Mailbox,
    own: Parameters<typeof financeMailSenderInstitution>[1],
    onLimit: () => void,
    onUnavailable: () => void,
  ) {
    let remaining = financeMailScanLimits.bodiesPerMailbox - mailbox.opened;
    const counts = { ...mailbox.openedByInstitution };
    return (header: MailSearchHeader) => {
      const institution = financeMailSenderInstitution(header.from, own);
      if (!institution) return false;
      if (!header.authenticationEvidence) {
        onUnavailable();
        return false;
      }
      if (
        !financeMailSenderAuthenticated(
          mailProviderAuthentication(mailbox.provider, header.authenticationEvidence),
          institution.domains,
        )
      )
        return false;
      const count = counts[institution.key] ?? 0;
      // Providers can exhaust a body's budget on the very last search page.
      // An empty continuation does not establish that every eligible body was read.
      if (count >= financeMailScanLimits.bodiesPerInstitution || remaining <= 0) {
        onLimit();
        return false;
      }
      remaining--;
      counts[institution.key] = count + 1;
      return true;
    };
  }

  /** One page's opened bodies as finds, leaving out banks the person already linked. */
  function readFinds(
    mailbox: Mailbox,
    opened: Extract<MailboxScanOutcome, { ok: true }>["page"]["opened"],
    context: Awaited<ReturnType<typeof linkedContext>>,
  ): Found[] {
    return collapseFinds(
      opened.flatMap((message) => {
        // Only connector-attested evidence counts; raw provider-looking headers find nothing.
        const evidence = findFinanceMailAccount(
          {
            ...message,
            authentication: mailProviderAuthentication(
              mailbox.provider,
              message.authenticationEvidence,
            ),
          },
          context.own,
        );
        const receivedAt = new Date(message.receivedAt);
        return evidence && !Number.isNaN(receivedAt.getTime())
          ? [
              {
                ...evidence,
                mailAccountId: mailbox.mailAccountId,
                sender: address(message.from),
                remoteThreadId: message.remoteThreadId,
                receivedAt,
              },
            ]
          : [];
      }),
    ).filter((find) => !financeMailAccountIsLinked(find, context.linked));
  }

  /** One pass over a claimed run: a few pages per mailbox, each committed as it lands. */
  async function pass(claimed: { run: RunRow; claimId: string }, continuing: () => boolean) {
    let run = claimed.run;
    const { claimId } = claimed;
    const scan = gateway.scanMailboxPage;
    const mailboxes = run.mailboxes.map((mailbox) => ({ ...mailbox }));
    if (!scan) {
      return release(
        run,
        claimId,
        mailboxes.map((mailbox) =>
          finished(mailbox)
            ? mailbox
            : { ...mailbox, state: "failed" as const, failure: "unavailable" as const },
        ),
      );
    }
    const context = await linkedContext(run.userId);
    const domains = financeMailSenderDomains(context.own);
    const gmailQuery = financeMailGmailQuery(domains);
    const limits = financeMailScanLimits;
    // The year is fixed when the look starts, so a resumed page searches the same window.
    const since = new Date(run.startedAt.getTime() - limits.lookbackDays * 86_400_000);
    for (const [index, first] of mailboxes.entries()) {
      let mailbox = first;
      if (finished(mailbox)) continue;
      if (mailbox.notBefore && new Date(mailbox.notBefore).getTime() > now().getTime()) continue;
      for (let page = 0; page < financeMailScanTiming.pagesPerPass && continuing(); page += 1) {
        let skippedEligible = false;
        let authenticationUnavailable = mailbox.failure === "unavailable";
        const outcome = await scan(run.userId, mailbox.mailAccountId, {
          since,
          gmailQuery,
          subjects: financeMailImapSubjects,
          senderDomains: domains,
          cursor: mailbox.cursor,
          pageSize: Math.min(
            financeMailScanTiming.pageSize[mailbox.provider],
            limits.messagesPerMailbox - mailbox.examined,
          ),
          maxBodies: limits.bodiesPerMailbox - mailbox.opened,
          open: opener(
            mailbox,
            context.own,
            () => {
              skippedEligible = true;
            },
            () => {
              authenticationUnavailable = true;
            },
          ),
        });
        let found: Found[] = [];
        if (!outcome.ok) mailbox = afterFailure(mailbox, outcome);
        else {
          const examined = mailbox.examined + outcome.page.examined;
          const opened = mailbox.opened + outcome.page.opened.length;
          // A page that read nothing and points where it started would never finish.
          const stalled =
            outcome.page.cursor !== null &&
            outcome.page.examined === 0 &&
            JSON.stringify(outcome.page.cursor) === JSON.stringify(mailbox.cursor);
          const over =
            stalled ||
            outcome.page.cursor === null ||
            examined >= limits.messagesPerMailbox ||
            opened >= limits.bodiesPerMailbox;
          authenticationUnavailable ||= outcome.page.opened.some(
            (message) =>
              !message.authenticationEvidence &&
              !!financeMailSenderInstitution(message.from, context.own),
          );
          found = readFinds(mailbox, outcome.page.opened, context);
          // Stopped at a limit with mail left: the provider's estimate stays as the total.
          const capped =
            !!mailbox.capped ||
            skippedEligible ||
            stalled ||
            (outcome.page.cursor !== null &&
              (examined >= limits.messagesPerMailbox || opened >= limits.bodiesPerMailbox));
          const estimate =
            outcome.page.total === null
              ? mailbox.total
              : capped
                ? outcome.page.total
                : Math.min(limits.messagesPerMailbox, outcome.page.total);
          const openedByInstitution = { ...mailbox.openedByInstitution };
          for (const message of outcome.page.opened) {
            const key = financeMailSenderInstitution(message.from, context.own)?.key;
            if (key) openedByInstitution[key] = (openedByInstitution[key] ?? 0) + 1;
          }
          mailbox = {
            ...mailbox,
            state: over ? (authenticationUnavailable ? "failed" : "done") : "running",
            examined,
            opened,
            openedByInstitution,
            capped,
            // Once finished, the total is exactly what was read, unless a limit stopped it.
            total: over && !capped ? examined : Math.max(estimate ?? 0, examined),
            cursor: over ? null : outcome.page.cursor,
            failure: authenticationUnavailable ? "unavailable" : null,
            attempts: 0,
            notBefore: null,
          };
        }
        mailboxes[index] = mailbox;
        run = await commitPage(run, claimId, mailboxes, found, index);
        mailbox = mailboxes[index] ?? mailbox;
        if (finished(mailbox) || !outcome.ok) break;
      }
    }
    return release(run, claimId, mailboxes);
  }

  return {
    getFinanceMailAccounts: list,

    /**
     * Starts a look through connected Mail in the background, or returns the one already
     * running, with the finds so far. Earlier answers are always kept.
     */
    async scanFinanceMailAccounts(context: FinanceMutationContext): Promise<FinanceMailAccounts> {
      const { created } = await start(context.userId);
      if (created) wake?.();
      return list(context.userId);
    },

    /**
     * Runs one pass over each due look: queued ones whose wait is over, and running ones whose
     * lease expired because the process holding it stopped. Returns how many were claimed.
     */
    async runDueScans({
      limit = 5,
      continuing = () => true,
    }: {
      limit?: number;
      continuing?: () => boolean;
    } = {}): Promise<{ claimed: number }> {
      const rows = await db
        .select({ id: financeMailScanRuns.id })
        .from(financeMailScanRuns)
        .where(due(now()))
        .orderBy(asc(financeMailScanRuns.nextAttemptAt), asc(financeMailScanRuns.id))
        .limit(Math.max(1, Math.min(20, limit)));
      let claimed = 0;
      let failure: unknown = null;
      for (const { id } of rows) {
        if (!continuing()) break;
        const held = await claim(id);
        if (!held) continue;
        claimed += 1;
        try {
          await pass(held, continuing);
        } catch (error) {
          // A lost lease belongs to the pass that took it over. Anything else is counted: the
          // run resumes from its last committed cursor when the lease expires, until it has
          // failed a few times and is marked failed. It doesn't hold up other people's looks.
          if (!(error instanceof AppError && error.code === "conflict")) {
            failure ??= error;
            await recordPassFailure(held.run.id, held.claimId).catch(() => undefined);
          }
        }
      }
      if (failure) throw failure;
      return { claimed };
    },

    /** Records Connect, Not mine or Closed for a find, or takes the answer back for Undo. */
    async answerFinanceMailAccount(
      id: string,
      input: AnswerFinanceMailAccountInput,
      context: FinanceMutationContext,
    ): Promise<{ find: FinanceMailAccountFind }> {
      return db.transaction(async (tx) => {
        // Discover identity without locking, then lock canonical before legacy on Undo.
        const [candidate] = await tx
          .select()
          .from(financeMailAccountFinds)
          .where(
            and(
              eq(financeMailAccountFinds.id, id),
              eq(financeMailAccountFinds.userId, context.userId),
            ),
          );
        if (
          candidate &&
          input.answer === null &&
          !candidate.findKey.startsWith(VERIFIED_FIND_PREFIX)
        )
          await tx
            .select({ id: financeMailAccountFinds.id })
            .from(financeMailAccountFinds)
            .where(
              and(
                eq(financeMailAccountFinds.userId, context.userId),
                eq(financeMailAccountFinds.findKey, findKey(candidate)),
              ),
            )
            .for("update");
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
        if (
          !before.findKey.startsWith(VERIFIED_FIND_PREFIX) &&
          (input.answer !== null || before.answer === null)
        )
          throw new AppError(
            "conflict",
            "This account needs verified Mail evidence before it can be answered.",
          );
        if (input.answer !== null && before.findKey.startsWith(VERIFIED_FIND_PREFIX)) {
          const [prior] = await tx
            .select({ id: financeMailAccountFinds.id })
            .from(financeMailAccountFinds)
            .where(legacyDecisionWhere(context.userId, before))
            .for("share");
          if (prior)
            throw new AppError(
              "conflict",
              "A previous answer already covers this account. Undo that answer before reviewing it again.",
            );
        }
        const [enabled] = await tx
          .select({ id: calendarAccounts.id })
          .from(calendarAccounts)
          .where(
            and(
              eq(calendarAccounts.id, before.mailAccountId),
              eq(calendarAccounts.userId, context.userId),
              eq(calendarAccounts.mailEnabled, true),
            ),
          )
          .for("share");
        if (!enabled) throw new AppError("not_found", "That account was not found.");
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
        if (
          input.answer === null &&
          before.answer !== null &&
          !before.findKey.startsWith(VERIFIED_FIND_PREFIX)
        )
          await tx
            .update(financeMailAccountFinds)
            .set({ revision: sql`${financeMailAccountFinds.revision} + 1`, updatedAt: stamp })
            .where(
              and(
                eq(financeMailAccountFinds.userId, context.userId),
                eq(financeMailAccountFinds.findKey, findKey(before)),
                isNull(financeMailAccountFinds.answer),
              ),
            );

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

export type FinanceMailAccountsService = ReturnType<typeof createFinanceMailAccountsService>;
