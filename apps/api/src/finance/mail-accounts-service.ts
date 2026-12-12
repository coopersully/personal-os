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
import { and, asc, desc, eq, isNull, lte, ne, or, sql } from "drizzle-orm";
import { auditValues } from "../audit.js";
import type { ConnectedMailGateway, MailboxScanOutcome } from "../connector-service.js";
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
      .where(and(eq(financeAccounts.userId, userId), ne(financeAccounts.provider, "manual")));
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
    const [mail] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(calendarAccounts)
      .where(and(eq(calendarAccounts.userId, userId), eq(calendarAccounts.mailEnabled, true)));
    const { linked } = await linkedContext(userId);
    const rows = await db
      .select()
      .from(financeMailAccountFinds)
      .where(
        and(eq(financeMailAccountFinds.userId, userId), isNull(financeMailAccountFinds.answer)),
      )
      .orderBy(desc(financeMailAccountFinds.receivedAt), desc(financeMailAccountFinds.id));
    // Pages arrive one at a time, so a bank's find without digits is left out here once the
    // same bank has one with digits, as collapsing does within a page.
    const withDigits = new Set(rows.filter((row) => row.last4).map((row) => row.institutionKey));
    const run = await latestRun(userId);
    return {
      mailConnected: (mail?.count ?? 0) > 0,
      // A bank linked since the scan answers its own find.
      finds: rows
        .filter((row) => row.last4 || !withDigits.has(row.institutionKey))
        .filter((row) => !financeMailAccountIsLinked(row, linked))
        .map(value),
      scan: run ? scanValue(run) : null,
    };
  }

  /** Starts a look, or returns the one already open or one that finished moments ago. */
  async function start(userId: string) {
    if (!gateway.listScannableMailboxes || !gateway.scanMailboxPage)
      throw new AppError("service_unavailable", "Mail search isn't available right now.");
    const mailboxes = (await gateway.listScannableMailboxes(userId)).slice(0, 20);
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
      const sameMailboxes =
        latest?.mailboxes.length === mailboxes.length &&
        latest.mailboxes.every((row) =>
          mailboxes.some((mailbox) => mailbox.mailAccountId === row.mailAccountId),
        );
      // A look where a mailbox failed is never reused: it may have been reconnected since.
      if (
        latest?.status === "done" &&
        sameMailboxes &&
        latest.mailboxes.every((row) => row.state !== "failed") &&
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
  ) {
    const stamp = now();
    return db.transaction(async (tx) => {
      const [held] = await tx
        .select({ found: financeMailScanRuns.found })
        .from(financeMailScanRuns)
        .where(fenced(run.id, claimId, stamp))
        .for("update");
      if (!held) throw lostLease();
      let inserted = 0;
      for (const find of finds) {
        const [row] = await tx
          .insert(financeMailAccountFinds)
          .values({
            userId: run.userId,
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
          })
          .returning({ inserted: sql<boolean>`(xmax = 0)` });
        if (row?.inserted) inserted += 1;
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
   * Which headers to open a body for: a known bank or one this person linked, whose provider
   * stamp (when it comes with the header) authenticates it, and at most
   * `bodiesPerInstitution` per bank so the body budget reaches every sender.
   */
  function opener(mailbox: Mailbox, own: Parameters<typeof financeMailSenderInstitution>[1]) {
    const counts = { ...mailbox.openedByInstitution };
    return (header: MailSearchHeader) => {
      const institution = financeMailSenderInstitution(header.from, own);
      if (!institution) return false;
      if (
        header.authenticationResults &&
        !financeMailSenderAuthenticated(
          mailProviderAuthentication(mailbox.provider, header.authenticationResults),
          institution.domains,
        )
      )
        return false;
      const count = counts[institution.key] ?? 0;
      if (count >= financeMailScanLimits.bodiesPerInstitution) return false;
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
        // Only the provider's own Authentication-Results count; a forged From finds nothing.
        const evidence = findFinanceMailAccount(
          {
            ...message,
            authentication: mailProviderAuthentication(
              mailbox.provider,
              message.authenticationResults,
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
          open: opener(mailbox, context.own),
        });
        let found: Found[] = [];
        if (!outcome.ok) mailbox = afterFailure(mailbox, outcome);
        else {
          const examined = mailbox.examined + outcome.page.examined;
          const opened = mailbox.opened + outcome.page.opened.length;
          // A page that read nothing and points where it started would never finish.
          const stalled =
            outcome.page.examined === 0 &&
            JSON.stringify(outcome.page.cursor) === JSON.stringify(mailbox.cursor);
          const over =
            stalled ||
            outcome.page.cursor === null ||
            examined >= limits.messagesPerMailbox ||
            opened >= limits.bodiesPerMailbox;
          found = readFinds(mailbox, outcome.page.opened, context);
          // Stopped at a limit with mail left: the provider's estimate stays as the total.
          const capped =
            !stalled &&
            outcome.page.cursor !== null &&
            (examined >= limits.messagesPerMailbox || opened >= limits.bodiesPerMailbox);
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
            state: over ? "done" : "running",
            examined,
            opened,
            openedByInstitution,
            capped,
            // Once finished, the total is exactly what was read, unless a limit stopped it.
            total: over && !capped ? examined : Math.max(estimate ?? 0, examined),
            cursor: over ? null : outcome.page.cursor,
            failure: null,
            attempts: 0,
            notBefore: null,
          };
        }
        mailboxes[index] = mailbox;
        run = await commitPage(run, claimId, mailboxes, found);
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

export type FinanceMailAccountsService = ReturnType<typeof createFinanceMailAccountsService>;
