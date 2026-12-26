import { resolve } from "node:path";
import type { MailSearchHeader, MailSearchMessage } from "@personal-os/connectors";
import {
  auditEvents,
  calendarAccounts,
  createDatabaseClient,
  financeAccounts,
  financeMailAccountFinds,
  financeMailScanRuns,
  financeProviderItems,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import type { MailboxScanOutcome, MailboxScanRequest } from "../connectors/service.js";
import { encryptJson } from "../security.js";
import { loadFinanceAuthorization } from "./context.js";
import {
  createFinanceMailAccountsService,
  financeMailScanTiming,
} from "./mail-accounts-service.js";

const start = new Date("2026-12-06T16:00:00Z");
const encryptionKey = Buffer.alloc(32, 3).toString("base64");
function required<T>(value: T | undefined | null): T {
  if (!value) throw new Error("Missing mail accounts fixture");
  return value;
}
const message = (
  n: number,
  from: string,
  subject: string,
  text: string,
  day = 1,
): MailSearchMessage => ({
  remoteMessageId: `message-${n}`,
  remoteThreadId: `thread-${n}`,
  from,
  subject,
  text,
  receivedAt: `2026-11-${String(day).padStart(2, "0")}T12:00:00.000Z`,
  authenticationResults: stamped(from),
  authenticationEvidence: { source: "provider", authenticationResults: stamped(from) },
});
/** What Gmail and iCloud stamp on mail that passed DMARC for its From domain. */
function stamped(from: string) {
  const domain = /@([^>\s]+)/.exec(from)?.[1] ?? "";
  return [
    `mx.google.com; dmarc=pass header.from=${domain}`,
    `icloud.com; dmarc=pass header.from=${domain}`,
  ];
}
function unverified<
  T extends { authenticationEvidence?: MailSearchMessage["authenticationEvidence"] },
>(value: T) {
  const { authenticationEvidence: _evidence, ...rest } = value;
  return rest;
}
const page = (
  opened: MailSearchMessage[],
  cursor: string | null,
  examined = 100,
  total: number | null = 1_200,
): MailboxScanOutcome => ({ ok: true, page: { examined, total, opened, cursor } });
const header = (from: string): MailSearchHeader => ({
  remoteMessageId: "m",
  remoteThreadId: "t",
  from,
  subject: "Statement",
  receivedAt: start.toISOString(),
  authenticationEvidence: { source: "provider", authenticationResults: stamped(from) },
});

type Step = MailboxScanOutcome | ((request: MailboxScanRequest) => MailboxScanOutcome);

describe.sequential("Finance accounts found in Mail", () => {
  let container: StartedPostgreSqlContainer;
  let database: ReturnType<typeof createDatabaseClient>;
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine")
      .withLabels({ "nohmi.test.owner": "finance-mail-accounts" })
      .start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
  }, 120_000);
  afterAll(async () => {
    await database.close();
    await container.stop();
  });

  /**
   * A person with a Gmail mailbox (and optionally iCloud), a linked Chase card ending 4821 and a
   * linked credit union off the reviewed list, and a scripted gateway: each mailbox answers its
   * pages in order.
   */
  async function fixture({
    icloud = false,
    linkCreditUnion = true,
    gmailId = crypto.randomUUID(),
  } = {}) {
    const db = database.db;
    let clock = start;
    const owner = required(
      (
        await db
          .insert(users)
          .values({
            displayName: "Mail owner",
            email: `${crypto.randomUUID()}@example.com`,
            passwordHash: "unused",
            planningTimezone: "America/New_York",
          })
          .returning()
      )[0],
    );
    const mailboxes = await db
      .insert(calendarAccounts)
      .values([
        {
          id: gmailId,
          userId: owner.id,
          provider: "google" as const,
          label: "Personal",
          email: "owner@gmail.com",
          mailEnabled: true,
        },
        ...(icloud
          ? [
              {
                userId: owner.id,
                provider: "icloud" as const,
                label: "iCloud",
                email: "owner@icloud.com",
                mailEnabled: true,
              },
            ]
          : []),
      ])
      .returning();
    const gmail = required(mailboxes[0]);
    const icloudMailbox = mailboxes[1] ?? null;
    await db.insert(financeAccounts).values({
      userId: owner.id,
      provider: "plaid",
      status: "connected",
      name: "Freedom",
      institution: "JPMorgan Chase",
      kind: "debt",
      providerType: "credit",
      providerSubtype: "credit card",
      providerAccountMask: "4821",
      balance: 0,
      currencyCode: "USD",
      ownershipType: "individual",
      ownershipShareBps: 10_000,
      syncState: "current",
    });
    if (linkCreditUnion) {
      const item = required(
        (
          await db
            .insert(financeProviderItems)
            .values({
              userId: owner.id,
              provider: "plaid",
              providerItemId: `item-${crypto.randomUUID()}`,
              encryptedCredentials: encryptJson({ accessToken: "unused" }, encryptionKey),
              syncState: "current",
              institutionBranding: {
                institutionId: "ins_hometown",
                logo: null,
                primaryColor: null,
                url: "https://www.online.hometowncu.org/",
              },
            })
            .returning()
        )[0],
      );
      await db.insert(financeAccounts).values({
        userId: owner.id,
        provider: "plaid",
        status: "connected",
        name: "Checking",
        institution: "Hometown Credit Union",
        kind: "cash",
        providerType: "depository",
        providerSubtype: "checking",
        providerAccountMask: "1100",
        providerItemRecordId: item.id,
        balance: 0,
        currencyCode: "USD",
        ownershipType: "individual",
        ownershipShareBps: 10_000,
        syncState: "current",
      });
    }
    const scripts = new Map<string, Step[]>();
    const requests: Array<{ mailAccountId: string; request: MailboxScanRequest }> = [];
    const gateway = {
      listScannableMailboxes: vi.fn(async () =>
        mailboxes.map((row) => ({
          mailAccountId: row.id,
          provider: row.provider as "google" | "icloud",
          address: row.email ?? "",
        })),
      ),
      scanMailboxPage: vi.fn(
        async (_userId: string, mailAccountId: string, request: MailboxScanRequest) => {
          requests.push({ mailAccountId, request });
          const step = scripts.get(mailAccountId)?.shift();
          if (!step) throw new Error(`No page scripted for ${mailAccountId}`);
          return typeof step === "function" ? step(request) : step;
        },
      ),
    };
    const wake = vi.fn();
    const context = await loadFinanceAuthorization({
      db,
      principal: {
        actorId: owner.id,
        actorType: "user",
        userId: owner.id,
        scopes: new Set(["finances:write"]),
      },
      requestId: "mail-accounts",
    });
    const service = createFinanceMailAccountsService({ db, now: () => clock, gateway, wake });
    return {
      owner,
      gmail,
      icloud: icloudMailbox,
      gateway,
      requests,
      wake,
      context,
      service,
      script: (mailAccountId: string, ...steps: Step[]) =>
        scripts.set(mailAccountId, [...(scripts.get(mailAccountId) ?? []), ...steps]),
      advance: (ms: number) => {
        clock = new Date(clock.getTime() + ms);
      },
      /** Runs passes, a pass interval apart, until nothing is due. */
      async drain(passes = 10) {
        for (let n = 0; n < passes; n += 1) {
          const { claimed } = await service.runDueScans();
          if (!claimed) return;
          clock = new Date(clock.getTime() + financeMailScanTiming.passIntervalMs);
        }
      },
    };
  }

  it("looks in the background, page by page, and keeps only the bank, kind, last four and a reference", async () => {
    // The mailbox UUID deliberately contains the same digits as the card below.
    const f = await fixture({ gmailId: "99110000-0000-4000-8000-000000000000" });
    f.script(
      f.gmail.id,
      page(
        [
          // Linked already: Chase ending 4821.
          message(1, "Chase <alerts@chase.com>", "Your statement is ready", "Card ending in 4821"),
          message(2, "Chase <alerts@chase.com>", "Statement", "Credit card ending in 9911", 3),
          message(3, "Chase <alerts@chase.com>", "Payment due", "Card ending in 9911", 9),
        ],
        "page-2",
        100,
        1_250,
      ),
      page(
        [
          message(4, "Ally <no-reply@ally.com>", "Your eStatement", "Online Savings statement"),
          message(5, "offers@capitalone.com", "You're pre-approved", "Statement credit"),
          // A forwarded statement: the sender isn't the bank, so it's never an account.
          message(6, "friend@example.com", "Fwd: Chase statement", "Card ending in 5555"),
        ],
        "page-3",
      ),
      page([], null, 40, 240),
    );

    const started = await f.service.scanFinanceMailAccounts(f.context);
    expect(f.gateway.scanMailboxPage).not.toHaveBeenCalled();
    expect(f.wake).toHaveBeenCalledTimes(1);
    expect(started).toMatchObject({
      mailConnected: true,
      finds: [],
      scan: {
        state: "queued",
        found: 0,
        finishedAt: null,
        mailboxes: [
          {
            mailAccountId: f.gmail.id,
            provider: "google",
            address: "owner@gmail.com",
            state: "queued",
            examined: 0,
            total: null,
            failure: null,
          },
        ],
      },
    });

    // The first pass reads two pages; finds arrive as each page lands.
    await f.service.runDueScans();
    const midway = await f.service.getFinanceMailAccounts(f.owner.id);
    expect(midway.scan).toMatchObject({
      state: "queued",
      found: 2,
      mailboxes: [{ state: "running", examined: 200, total: 1_200 }],
    });
    expect(midway.finds).toEqual([
      expect.objectContaining({
        institution: "Chase",
        kind: "credit_card",
        last4: "9911",
        sender: "alerts@chase.com",
        receivedAt: "2026-11-09T12:00:00.000Z",
        answer: null,
      }),
      expect.objectContaining({ institution: "Ally", kind: "savings", last4: null }),
    ]);
    const [first, second] = f.requests;
    expect(first?.request).toMatchObject({
      cursor: null,
      pageSize: 100,
      maxBodies: 300,
      since: new Date("2025-12-06T16:00:00Z"),
      gmailQuery: expect.stringContaining("from:(chase.com OR"),
    });
    expect(first?.request.gmailQuery).toContain("hometowncu.org");
    expect(second?.request.cursor).toBe("page-2");

    // Not due until the pass interval has passed.
    await expect(f.service.runDueScans()).resolves.toEqual({ claimed: 0 });
    f.advance(financeMailScanTiming.passIntervalMs);
    await f.service.runDueScans();
    const done = await f.service.getFinanceMailAccounts(f.owner.id);
    expect(done.scan).toMatchObject({
      state: "done",
      found: 2,
      finishedAt: expect.any(String),
      mailboxes: [{ state: "done", examined: 240, total: 240, failure: null }],
    });

    const [stored] = await database.db
      .select()
      .from(financeMailAccountFinds)
      .where(eq(financeMailAccountFinds.id, required(midway.finds[0]).id));
    expect(stored).toMatchObject({ remoteThreadId: "thread-3", mailAccountId: f.gmail.id });
    expect(Object.keys(stored ?? {}).sort()).toEqual(
      [
        "answer",
        "answeredAt",
        "createdAt",
        "findKey",
        "id",
        "institution",
        "institutionKey",
        "kind",
        "last4",
        "mailAccountId",
        "receivedAt",
        "remoteThreadId",
        "revision",
        "sender",
        "updatedAt",
        "userId",
      ].sort(),
    );
    const [run] = await database.db
      .select()
      .from(financeMailScanRuns)
      .where(eq(financeMailScanRuns.userId, f.owner.id));
    // Reject extra fields (including message content) at every level of the saved run.
    expect(run).toStrictEqual({
      id: expect.any(String),
      userId: f.owner.id,
      status: "done",
      found: 2,
      passFailures: 0,
      leaseClaimId: null,
      leaseExpiresAt: null,
      nextAttemptAt: expect.any(Date),
      startedAt: start,
      finishedAt: expect.any(Date),
      createdAt: start,
      updatedAt: expect.any(Date),
      mailboxes: [
        {
          mailAccountId: f.gmail.id,
          provider: "google",
          address: "owner@gmail.com",
          state: "done",
          examined: 240,
          total: 240,
          opened: 6,
          openedByInstitution: { chase: 3, ally: 1, capital_one: 1 },
          cursor: null,
          failure: null,
          attempts: 0,
          notBefore: null,
          capped: false,
        },
      ],
    });
  });

  it("opens a body only from a known bank, a reviewed credit union or the owner's own linked bank", async () => {
    const f = await fixture();
    const other = await fixture({ linkCreditUnion: false });
    const seen: Partial<Record<"owner" | "other", (h: MailSearchHeader) => boolean>> = {};
    f.script(f.gmail.id, (request) => {
      seen.owner = request.open;
      return page(
        [
          message(
            1,
            "SchoolsFirst <alerts@email.schoolsfirstfcu.org>",
            "Statement",
            "Account ending in 3030",
            5,
          ),
          message(
            2,
            "Hometown CU <notices@hometowncu.org>",
            "Your statement",
            "Visa card ending in 7788",
            4,
          ),
          // The owner's linked checking at the same credit union isn't asked about again.
          message(
            3,
            "Hometown CU <notices@hometowncu.org>",
            "Low balance",
            "Checking account ending in 1100",
          ),
          message(
            4,
            "Navy Federal <alerts@navyfederal.org>",
            "Account alert",
            "Savings ending in 4141",
            3,
          ),
        ],
        null,
        4,
        4,
      );
    });
    other.script(other.gmail.id, (request) => {
      seen.other = request.open;
      // Even if a page carried mail from it, another person's linked bank isn't a bank here.
      return page(
        [message(9, "notices@hometowncu.org", "Your statement", "Card ending in 7788")],
        null,
        1,
        1,
      );
    });
    // Passes claim any person's due look, so each person's look runs in turn here.
    await f.service.scanFinanceMailAccounts(f.context);
    await f.service.runDueScans();
    await other.service.scanFinanceMailAccounts(other.context);
    await other.service.runDueScans();
    const accept = required(seen.owner);
    const otherAccept = required(seen.other);
    expect(accept(header("Chase <alerts@chase.com>"))).toBe(true);
    expect(accept(header("alerts@email.schoolsfirstfcu.org"))).toBe(true);
    expect(accept(header("Golden 1 <statements@golden1.com>"))).toBe(true);
    expect(accept(header("notices@hometowncu.org"))).toBe(true);
    expect(accept(header("Chase <chase@lookalike-chase.com>"))).toBe(false);
    expect(accept(header("friend@example.com"))).toBe(false);
    expect(otherAccept(header("notices@hometowncu.org"))).toBe(false);
    expect(otherAccept(header("alerts@chase.com"))).toBe(true);

    const finds = (await f.service.getFinanceMailAccounts(f.owner.id)).finds;
    expect(finds.map((find) => [find.institution, find.kind, find.last4])).toEqual([
      ["SchoolsFirst FCU", "account", "3030"],
      ["Hometown Credit Union", "credit_card", "7788"],
      ["Navy Federal", "savings", "4141"],
    ]);
    expect((await other.service.getFinanceMailAccounts(other.owner.id)).finds).toEqual([]);
  });

  it("starts one look at a time and shows a recent finished one again", async () => {
    const f = await fixture();
    const [a, b] = await Promise.all([
      f.service.scanFinanceMailAccounts(f.context),
      f.service.scanFinanceMailAccounts(f.context),
    ]);
    expect(a.scan?.id).toBe(b.scan?.id);
    expect(f.wake).toHaveBeenCalledTimes(1);
    expect((await f.service.scanFinanceMailAccounts(f.context)).scan?.id).toBe(a.scan?.id);
    f.script(f.gmail.id, page([], null, 10, 10));
    await f.service.runDueScans();
    // Leaving and coming back shows the same finished look rather than starting over.
    f.advance(10 * 60_000);
    expect((await f.service.scanFinanceMailAccounts(f.context)).scan).toMatchObject({
      id: a.scan?.id,
      state: "done",
    });
    f.advance(financeMailScanTiming.reuseFinishedMs);
    const again = await f.service.scanFinanceMailAccounts(f.context);
    expect(again.scan).toMatchObject({ state: "queued" });
    expect(again.scan?.id).not.toBe(a.scan?.id);
    expect(f.wake).toHaveBeenCalledTimes(2);
    f.script(f.gmail.id, page([], null, 1, 1));
    await f.service.runDueScans();
  });

  it("resumes from its cursor when a pass stops and its lease expires", async () => {
    const f = await fixture();
    f.script(
      f.gmail.id,
      page([message(1, "alerts@discover.com", "Statement", "Card ending 7710")], "page-2"),
      () => {
        throw new Error("The process stopped mid-page.");
      },
    );
    await f.service.scanFinanceMailAccounts(f.context);
    await expect(f.service.runDueScans()).rejects.toThrow("stopped mid-page");
    const [held] = await database.db
      .select()
      .from(financeMailScanRuns)
      .where(eq(financeMailScanRuns.userId, f.owner.id));
    expect(held).toMatchObject({ status: "running", found: 1 });
    expect(held?.mailboxes[0]).toMatchObject({ examined: 100, cursor: "page-2" });

    // The lease still belongs to the stopped pass.
    f.advance(financeMailScanTiming.leaseMs - 1_000);
    await expect(f.service.runDueScans()).resolves.toEqual({ claimed: 0 });
    f.advance(2_000);
    f.script(f.gmail.id, page([], null, 50));
    await expect(f.service.runDueScans()).resolves.toEqual({ claimed: 1 });
    expect(f.requests.at(-1)?.request.cursor).toBe("page-2");
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).scan).toMatchObject({
      state: "done",
      found: 1,
      mailboxes: [{ state: "done", examined: 150 }],
    });
  });

  it("gives a look to the next pass when a page outlives its lease, and ends a stalled mailbox", async () => {
    const f = await fixture();
    f.script(f.gmail.id, (request) => {
      // The page took longer than the lease; another pass may already own the look.
      f.advance(financeMailScanTiming.leaseMs + 1_000);
      expect(request.cursor).toBeNull();
      return page([message(1, "alerts@discover.com", "Statement", "Card ending 7710")], "page-2");
    });
    await f.service.scanFinanceMailAccounts(f.context);
    await expect(f.service.runDueScans()).resolves.toEqual({ claimed: 1 });
    // Nothing from the late page was kept; the next pass reads it again.
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).finds).toEqual([]);
    f.script(
      f.gmail.id,
      (request) => {
        expect(request.cursor).toBeNull();
        return page([], "page-2", 100);
      },
      // An empty page pointing back where it started would never finish.
      page([], "page-2", 0),
    );
    await f.service.runDueScans();
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).scan).toMatchObject({
      state: "done",
      mailboxes: [{ state: "done", examined: 100, capped: true }],
    });
  });

  it("stops at the per-mailbox limits and stops passing when asked to", async () => {
    const quiet = await fixture();
    await quiet.service.scanFinanceMailAccounts(quiet.context);
    await expect(quiet.service.runDueScans({ continuing: () => false })).resolves.toEqual({
      claimed: 0,
    });
    quiet.script(quiet.gmail.id, page([], null, 1, 1));
    await quiet.service.runDueScans();

    const f = await fixture();
    const sizes: number[] = [];
    for (let n = 0; n < 25; n += 1)
      f.script(f.gmail.id, (request) => {
        sizes.push(request.pageSize);
        return page([], `page-${n + 2}`, request.pageSize, 9_999);
      });
    await f.service.scanFinanceMailAccounts(f.context);
    await f.drain(15);
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).scan).toMatchObject({
      state: "done",
      // Stopped at the limit with mail left: the provider's estimate stays, and says so.
      mailboxes: [{ state: "done", examined: 2_000, total: 9_999, capped: true }],
    });
    expect(sizes).toHaveLength(20);
  });

  it("finds nothing in bank mail its provider didn't authenticate as the bank", async () => {
    const f = await fixture();
    const statement = message(1, "Chase <alerts@chase.com>", "Statement", "Card ending in 5150");
    let accept: ((h: MailSearchHeader) => boolean) | undefined;
    f.script(f.gmail.id, (request) => {
      accept = request.open;
      return page(
        [
          { ...unverified(statement), authenticationResults: [] },
          {
            ...statement,
            remoteMessageId: "message-2",
            authenticationResults: ["mx.google.com; dmarc=fail header.from=chase.com"],
            authenticationEvidence: {
              source: "provider",
              authenticationResults: ["mx.google.com; dmarc=fail header.from=chase.com"],
            },
          },
          {
            ...unverified(statement),
            remoteMessageId: "message-3",
            // Written by the sender, not stamped by Gmail.
            authenticationResults: ["mx.evil.example; dmarc=pass header.from=chase.com"],
          },
        ],
        null,
        3,
        3,
      );
    });
    await f.service.scanFinanceMailAccounts(f.context);
    await f.drain();
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).finds).toEqual([]);
    // A header whose stamp already fails isn't opened at all.
    const open = required(accept);
    expect(
      open({
        ...header("alerts@chase.com"),
        authenticationResults: ["mx.google.com; dmarc=fail header.from=chase.com"],
        authenticationEvidence: {
          source: "provider",
          authenticationResults: ["mx.google.com; dmarc=fail header.from=chase.com"],
        },
      }),
    ).toBe(false);
    expect(
      open({ ...header("alerts@chase.com"), authenticationResults: stamped("alerts@chase.com") }),
    ).toBe(true);
  });

  it("reports missing provenance per mailbox while keeping another account's attested find", async () => {
    const f = await fixture({ icloud: true });
    const apple = required(f.icloud);
    f.script(f.gmail.id, (request) => {
      expect(
        request.open({
          ...unverified(header("alerts@chase.com")),
          authenticationResults: [
            "mx.google.com; dkim=pass",
            "mx.google.com; dmarc=pass header.from=chase.com",
          ],
        }),
      ).toBe(false);
      return page([], null, 1, 1);
    });
    f.script(
      apple.id,
      page([message(1, "alerts@chase.com", "Statement", "Card ending in 5150")], null, 1, 1),
    );
    await f.service.scanFinanceMailAccounts(f.context);
    await f.drain();
    const result = await f.service.getFinanceMailAccounts(f.owner.id);
    expect(result.finds).toHaveLength(1);
    expect(result.scan?.mailboxes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          mailAccountId: f.gmail.id,
          state: "failed",
          failure: "unavailable",
        }),
        expect.objectContaining({ mailAccountId: apple.id, state: "done", failure: null }),
      ]),
    );
  });

  it("keeps verified later pages while recording missing provenance on the same account", async () => {
    const f = await fixture();
    f.script(
      f.gmail.id,
      (request) => {
        expect(request.open(unverified(header("alerts@chase.com")))).toBe(false);
        return page([], "next-page", 1, 2);
      },
      page([message(2, "alerts@discover.com", "Statement", "Card ending 7710")], null, 1, 2),
    );
    await f.service.scanFinanceMailAccounts(f.context);
    await f.drain();
    const result = await f.service.getFinanceMailAccounts(f.owner.id);
    expect(result.finds).toHaveLength(1);
    expect(result.scan?.mailboxes).toEqual([
      expect.objectContaining({ state: "failed", failure: "unavailable", examined: 2 }),
    ]);
  });

  it("gates legacy finds until same-date attested evidence refreshes them without losing decisions", async () => {
    const f = await fixture();
    const evidence = [
      message(1, "alerts@discover.com", "Statement", "Card ending 7710"),
      message(2, "alerts@discover.com", "Statement", "Card ending 7711"),
    ];
    f.script(f.gmail.id, page(evidence, null));
    await f.service.scanFinanceMailAccounts(f.context);
    await f.drain();
    const finds = (await f.service.getFinanceMailAccounts(f.owner.id)).finds;
    const unanswered = required(finds.find((row) => row.last4 === "7710"));
    const answered = required(finds.find((row) => row.last4 === "7711"));
    await f.service.answerFinanceMailAccount(
      answered.id,
      { revision: answered.revision, answer: "closed" },
      f.context,
    );
    const legacyRows = await database.db
      .select()
      .from(financeMailAccountFinds)
      .where(eq(financeMailAccountFinds.userId, f.owner.id));
    for (const row of legacyRows)
      await database.db
        .update(financeMailAccountFinds)
        .set({ findKey: row.findKey.replace(/^attested:v2:/, "") })
        .where(eq(financeMailAccountFinds.id, row.id));
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).finds).toEqual([]);
    await expect(
      f.service.answerFinanceMailAccount(
        unanswered.id,
        { revision: unanswered.revision, answer: "closed" },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    for (let n = 0; n < 2; n++) {
      f.advance(financeMailScanTiming.reuseFinishedMs + 1);
      f.script(f.gmail.id, page(evidence, null));
      await f.service.scanFinanceMailAccounts(f.context);
      await f.drain();
    }
    const refreshed = (await f.service.getFinanceMailAccounts(f.owner.id)).finds;
    expect(refreshed).toHaveLength(1);
    expect(refreshed[0]).toMatchObject({ id: unanswered.id, revision: unanswered.revision + 1 });
    const stored = await database.db
      .select()
      .from(financeMailAccountFinds)
      .where(eq(financeMailAccountFinds.userId, f.owner.id));
    expect(stored).toHaveLength(2);
    expect(stored.find((row) => row.id === answered.id)).toMatchObject({
      answer: "closed",
      revision: answered.revision + 1,
    });
    await f.service.answerFinanceMailAccount(
      answered.id,
      { revision: answered.revision + 1, answer: null },
      f.context,
    );
    // Undo preserves the old decision without revealing its unverified source.
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).finds).toHaveLength(1);
    f.advance(financeMailScanTiming.reuseFinishedMs + 1);
    f.script(f.gmail.id, page(evidence, null));
    await f.service.scanFinanceMailAccounts(f.context);
    await f.drain();
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).finds).toHaveLength(2);
  });

  it.each([
    { attestedAnswer: null, legacyAnswer: null },
    { attestedAnswer: "not_mine" as const, legacyAnswer: null },
    { attestedAnswer: null, legacyAnswer: "closed" as const },
    { attestedAnswer: "not_mine" as const, legacyAnswer: "closed" as const },
  ])(
    "forward compatibility with pre-existing mixed keys %j",
    async ({ attestedAnswer, legacyAnswer }) => {
      const f = await fixture();
      f.script(
        f.gmail.id,
        page([message(1, "alerts@discover.com", "Statement", "Card ending 7710")], null),
      );
      await f.service.scanFinanceMailAccounts(f.context);
      await f.drain();
      const find = required((await f.service.getFinanceMailAccounts(f.owner.id)).finds[0]);
      if (attestedAnswer)
        await f.service.answerFinanceMailAccount(
          find.id,
          { revision: find.revision, answer: attestedAnswer },
          f.context,
        );
      const [attested] = await database.db
        .select()
        .from(financeMailAccountFinds)
        .where(eq(financeMailAccountFinds.id, find.id));
      const original = required(attested);
      const legacyId = crypto.randomUUID();
      await database.db.insert(financeMailAccountFinds).values({
        ...original,
        id: legacyId,
        findKey: original.findKey.replace(/^attested:v2:/, ""),
        sender: "unverified@example.net",
        answer: legacyAnswer,
        answeredAt: legacyAnswer ? start : null,
        revision: 1,
      });
      f.advance(financeMailScanTiming.reuseFinishedMs + 1);
      f.script(
        f.gmail.id,
        page([message(2, "alerts@discover.com", "Statement", "Card ending 7710", 20)], null),
      );
      await f.service.scanFinanceMailAccounts(f.context);
      await expect(f.service.runDueScans()).resolves.toMatchObject({ claimed: 1 });
      expect((await f.service.getFinanceMailAccounts(f.owner.id)).scan).toMatchObject({
        state: "done",
        mailboxes: [expect.objectContaining({ state: "done", failure: null })],
      });
      const stored = await database.db
        .select()
        .from(financeMailAccountFinds)
        .where(eq(financeMailAccountFinds.userId, f.owner.id));
      expect(stored).toHaveLength(2);
      expect(stored.filter((row) => row.findKey.startsWith("attested:v2:"))).toHaveLength(1);
      expect(stored.find((row) => row.id === find.id)).toMatchObject({
        findKey: original.findKey,
        sender: original.sender,
      });
      expect(stored.find((row) => row.id === legacyId)).toMatchObject({
        findKey: original.findKey.replace(/^attested:v2:/, ""),
        sender: "unverified@example.net",
        answer: legacyAnswer,
      });
      const actionable = (await f.service.getFinanceMailAccounts(f.owner.id)).finds;
      expect(actionable).toHaveLength(attestedAnswer || legacyAnswer ? 0 : 1);
      if (actionable.length) expect(actionable[0]?.id).toBe(find.id);
      if (legacyAnswer) {
        const current = required(stored.find((row) => row.id === find.id));
        await expect(
          f.service.answerFinanceMailAccount(
            find.id,
            { revision: current.revision, answer: "closed" },
            f.context,
          ),
        ).rejects.toMatchObject({ code: "conflict" });
        await f.service.answerFinanceMailAccount(
          legacyId,
          { revision: 1, answer: null },
          f.context,
        );
        expect((await f.service.getFinanceMailAccounts(f.owner.id)).finds).toHaveLength(
          attestedAnswer ? 0 : 1,
        );
        await expect(
          f.service.answerFinanceMailAccount(legacyId, { revision: 1, answer: null }, f.context),
        ).rejects.toMatchObject({ code: "conflict" });
        const [undone] = await database.db
          .select()
          .from(financeMailAccountFinds)
          .where(eq(financeMailAccountFinds.id, legacyId));
        expect(undone).toMatchObject({
          id: legacyId,
          revision: 2,
          answer: null,
          sender: "unverified@example.net",
          findKey: original.findKey.replace(/^attested:v2:/, ""),
        });
      }
      if (!attestedAnswer && !legacyAnswer) {
        const other = await fixture();
        expect((await other.service.getFinanceMailAccounts(other.owner.id)).finds).toEqual([]);
        await expect(
          other.service.answerFinanceMailAccount(
            find.id,
            { revision: find.revision, answer: "closed" },
            other.context,
          ),
        ).rejects.toMatchObject({ code: "not_found" });
      }
    },
  );

  it("revalidates at most one of two raw key formats without dropping history", async () => {
    const f = await fixture();
    const evidence = message(1, "alerts@discover.com", "Statement", "Card ending 7710");
    f.script(f.gmail.id, page([evidence], null));
    await f.service.scanFinanceMailAccounts(f.context);
    await f.drain();
    const find = required((await f.service.getFinanceMailAccounts(f.owner.id)).finds[0]);
    const [original] = await database.db
      .select()
      .from(financeMailAccountFinds)
      .where(eq(financeMailAccountFinds.id, find.id));
    const first = required(original),
      secondId = crypto.randomUUID();
    await database.db
      .update(financeMailAccountFinds)
      .set({ findKey: first.findKey.replace(/^attested:v2:/, "") })
      .where(eq(financeMailAccountFinds.id, first.id));
    await database.db
      .insert(financeMailAccountFinds)
      .values({ ...first, id: secondId, findKey: "discover:7710", sender: "legacy@example.net" });
    for (let n = 0; n < 2; n++) {
      f.advance(financeMailScanTiming.reuseFinishedMs + 1);
      f.script(f.gmail.id, page([evidence], null));
      await f.service.scanFinanceMailAccounts(f.context);
      await f.drain();
      expect((await f.service.getFinanceMailAccounts(f.owner.id)).scan?.state).toBe("done");
    }
    const stored = await database.db
      .select()
      .from(financeMailAccountFinds)
      .where(eq(financeMailAccountFinds.userId, f.owner.id));
    expect(stored.map((row) => row.id).sort()).toEqual([first.id, secondId].sort());
    expect(stored.filter((row) => row.findKey.startsWith("attested:v2:"))).toHaveLength(1);
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).finds).toHaveLength(1);
  });

  it("invalidates a visible sibling once when a hidden legacy product is revalidated", async () => {
    const f = await fixture();
    const card = message(1, "alerts@discover.com", "Statement", "Card ending 7710");
    const checking = message(
      2,
      "alerts@discover.com",
      "Statement",
      "Checking account ending in 7710",
    );
    f.script(f.gmail.id, page([card, checking], null));
    await f.service.scanFinanceMailAccounts(f.context);
    await f.drain();
    const initial = (await f.service.getFinanceMailAccounts(f.owner.id)).finds;
    const visible = required(initial.find((row) => row.kind === "checking"));
    const hidden = required(initial.find((row) => row.kind === "credit_card"));
    const [stored] = await database.db
      .select()
      .from(financeMailAccountFinds)
      .where(eq(financeMailAccountFinds.id, hidden.id));
    await database.db
      .update(financeMailAccountFinds)
      .set({ findKey: required(stored).findKey.replace(/^attested:v2:/, "") })
      .where(eq(financeMailAccountFinds.id, hidden.id));
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).finds).toHaveLength(1);
    const revisions: number[] = [];
    for (let n = 0; n < 2; n++) {
      f.advance(financeMailScanTiming.reuseFinishedMs + 1);
      f.script(f.gmail.id, page([card], null));
      await f.service.scanFinanceMailAccounts(f.context);
      await f.drain();
      revisions.push(
        required(
          (await f.service.getFinanceMailAccounts(f.owner.id)).finds.find(
            (row) => row.id === visible.id,
          ),
        ).revision,
      );
    }
    expect(revisions).toEqual([visible.revision + 1, visible.revision + 1]);
    await expect(
      f.service.answerFinanceMailAccount(
        visible.id,
        { revision: visible.revision, answer: "closed" },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("keeps old queued discovery and unverified finds gated independently of ingest consumers", async () => {
    const f = await fixture();
    const evidence = message(1, "alerts@discover.com", "Statement", "Card ending 7710");
    f.script(f.gmail.id, page([evidence], null));
    await f.service.scanFinanceMailAccounts(f.context);
    await f.drain();
    const find = required((await f.service.getFinanceMailAccounts(f.owner.id)).finds[0]);
    const [stored] = await database.db
      .select()
      .from(financeMailAccountFinds)
      .where(eq(financeMailAccountFinds.id, find.id));
    await database.db
      .update(financeMailAccountFinds)
      .set({ findKey: required(stored).findKey.replace(/^attested:v2:/, "") })
      .where(eq(financeMailAccountFinds.id, find.id));
    const [run] = await database.db
      .select()
      .from(financeMailScanRuns)
      .where(eq(financeMailScanRuns.userId, f.owner.id));
    await database.db
      .update(financeMailScanRuns)
      .set({
        status: "queued",
        finishedAt: null,
        nextAttemptAt: start,
        mailboxes: required(run).mailboxes.map((mailbox) => ({
          ...mailbox,
          state: "queued",
          cursor: null,
        })),
      })
      .where(eq(financeMailScanRuns.userId, f.owner.id));
    f.script(f.gmail.id, page([unverified(evidence)], null));
    await f.service.runDueScans();
    const result = await f.service.getFinanceMailAccounts(f.owner.id);
    expect(result.finds).toEqual([]);
    expect(result.scan?.mailboxes[0]).toMatchObject({ state: "failed", failure: "unavailable" });
    await expect(
      f.service.answerFinanceMailAccount(
        find.id,
        { revision: find.revision, answer: "closed" },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("marks a final page capped when an otherwise eligible body exceeded its limit", async () => {
    const f = await fixture();
    f.script(f.gmail.id, (request) => {
      for (let i = 0; i < 20; i++) expect(request.open(header("alerts@chase.com"))).toBe(true);
      expect(request.open(header("alerts@chase.com"))).toBe(false);
      return page(
        Array.from({ length: 20 }, (_, i) =>
          message(i + 1, "alerts@chase.com", "Payment due", "Card ending 1234"),
        ),
        null,
        21,
        21,
      );
    });
    await f.service.scanFinanceMailAccounts(f.context);
    await f.drain();
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).scan).toMatchObject({
      state: "done",
      mailboxes: [{ state: "done", capped: true, examined: 21 }],
    });
  });
  it("opens at most twenty bodies per bank, so the budget reaches every sender", async () => {
    const f = await fixture();
    const chase = Array.from({ length: 20 }, (_, n) =>
      message(100 + n, "alerts@chase.com", "Payment due", "Card ending in 9911"),
    );
    f.script(
      f.gmail.id,
      (request) => {
        // Within one page the opener counts what it accepts.
        const asked = Array.from({ length: 21 }, () => request.open(header("alerts@citi.com")));
        expect(asked.filter(Boolean)).toHaveLength(20);
        expect(asked.at(-1)).toBe(false);
        return page(chase, "page-2", 100);
      },
      (request) => {
        // Twenty Chase bodies were opened on the first page; the count carries over.
        expect(request.open(header("alerts@chase.com"))).toBe(false);
        expect(request.open(header("alerts@discover.com"))).toBe(true);
        return page([], null, 100);
      },
    );
    await f.service.scanFinanceMailAccounts(f.context);
    await f.drain();
    expect(f.requests).toHaveLength(2);
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).scan).toMatchObject({
      state: "done",
      mailboxes: [{ state: "done", examined: 200, total: 1200, capped: true }],
    });
  });

  it("marks a look failed after its passes keep failing instead of retrying forever", async () => {
    const f = await fixture();
    await f.service.scanFinanceMailAccounts(f.context);
    for (let n = 0; n < financeMailScanTiming.maxPassFailures; n += 1) {
      f.script(f.gmail.id, () => {
        throw new Error("The pass broke.");
      });
      await expect(f.service.runDueScans()).rejects.toThrow("pass broke");
      f.advance(financeMailScanTiming.leaseMs + 1_000);
    }
    const [run] = await database.db
      .select()
      .from(financeMailScanRuns)
      .where(eq(financeMailScanRuns.userId, f.owner.id));
    expect(run).toMatchObject({
      status: "failed",
      passFailures: financeMailScanTiming.maxPassFailures,
      leaseClaimId: null,
    });
    expect(run?.mailboxes[0]).toMatchObject({ state: "failed", failure: "unavailable" });
    await expect(f.service.runDueScans()).resolves.toEqual({ claimed: 0 });
  });

  it("reports each mailbox's failure on its own and fails only when every mailbox did", async () => {
    const f = await fixture({ icloud: true });
    const icloud = required(f.icloud);
    f.script(f.gmail.id, { ok: false, recovery: "reconnect", retryAfterMs: null });
    f.script(
      icloud.id,
      page([message(1, "alerts@citi.com", "Statement", "Card ending in 6060")], null, 30, 30),
    );
    await f.service.scanFinanceMailAccounts(f.context);
    await f.service.runDueScans();
    // An IMAP page repeats its searches, so it reads more at a time than Gmail.
    expect(f.requests.map((row) => row.request.pageSize)).toEqual([100, 200]);
    const partial = await f.service.getFinanceMailAccounts(f.owner.id);
    expect(partial.scan).toMatchObject({
      state: "done",
      mailboxes: [
        { provider: "google", state: "failed", failure: "reconnect" },
        { provider: "icloud", state: "done", examined: 30 },
      ],
    });
    expect(partial.finds).toEqual([
      expect.objectContaining({ institution: "Citi", last4: "6060" }),
    ]);
    // A look where a mailbox failed isn't shown again: it may have been reconnected since.
    f.advance(60_000);
    const fresh = await f.service.scanFinanceMailAccounts(f.context);
    expect(fresh.scan).toMatchObject({ state: "queued" });
    expect(fresh.scan?.id).not.toBe(partial.scan?.id);
    f.script(f.gmail.id, page([], null, 1, 1));
    f.script(icloud.id, page([], null, 1, 1));
    await f.service.runDueScans();
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).scan).toMatchObject({
      id: fresh.scan?.id,
      state: "done",
    });

    // A transient failure waits, honouring the provider's Retry-After, and gives up after a few.
    const g = await fixture({ icloud: true });
    const gIcloud = required(g.icloud);
    const busy: MailboxScanOutcome = { ok: false, recovery: "retry", retryAfterMs: 90_000 };
    g.script(g.gmail.id, busy, busy, busy, busy);
    g.script(gIcloud.id, { ok: false, recovery: "unavailable", retryAfterMs: null });
    await g.service.scanFinanceMailAccounts(g.context);
    await g.service.runDueScans();
    expect((await g.service.getFinanceMailAccounts(g.owner.id)).scan).toMatchObject({
      state: "queued",
      mailboxes: [
        { state: "running", failure: null },
        { state: "failed", failure: "unavailable" },
      ],
    });
    const [waiting] = await database.db
      .select()
      .from(financeMailScanRuns)
      .where(eq(financeMailScanRuns.userId, g.owner.id));
    expect(waiting?.nextAttemptAt.getTime()).toBe(start.getTime() + 90_000);
    g.advance(60_000);
    await expect(g.service.runDueScans()).resolves.toEqual({ claimed: 0 });
    for (let n = 0; n < 3; n += 1) {
      g.advance(financeMailScanTiming.maxRetryAfterMs);
      await g.service.runDueScans();
    }
    expect((await g.service.getFinanceMailAccounts(g.owner.id)).scan).toMatchObject({
      state: "failed",
      finishedAt: expect.any(String),
      mailboxes: [
        { state: "failed", failure: "unavailable" },
        { state: "failed", failure: "unavailable" },
      ],
    });
    expect(g.gateway.scanMailboxPage).toHaveBeenCalledTimes(5);
  });

  it("distinguishes matching suffixes and missing digits and rejects obsolete evidence", async () => {
    const f = await fixture();
    const scan = async (...messages: MailSearchMessage[]) => {
      f.script(f.gmail.id, page(messages, null));
      await f.service.scanFinanceMailAccounts(f.context);
      await f.service.runDueScans();
      f.advance(financeMailScanTiming.reuseFinishedMs + 1);
      return (await f.service.getFinanceMailAccounts(f.owner.id)).finds;
    };
    const msg = (n: number, text: string) =>
      message(n, "alerts@discover.com", "Statement", text, n);
    const first = required((await scan(msg(1, "Card ending 7710")))[0]);
    const next = required((await scan(msg(2, "Card ending 7710")))[0]);
    expect(next).toMatchObject({ id: first.id, revision: first.revision + 1 });
    const all = await scan(
      msg(3, "Checking account ending in 7710"),
      msg(4, "Savings"),
      msg(5, "Savings"),
    );
    expect(all).toHaveLength(4);
    expect(all.filter((a) => !a.last4)).toHaveLength(2);
    await expect(
      f.service.answerFinanceMailAccount(
        next.id,
        { revision: next.revision, answer: "closed" },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
  });
  it("keeps an answer through later looks and offers Undo by taking it back", async () => {
    const f = await fixture();
    f.script(
      f.gmail.id,
      page([message(1, "alerts@discover.com", "Statement", "Card ending 7710")], null),
    );
    await f.service.scanFinanceMailAccounts(f.context);
    await f.service.runDueScans();
    const [find] = (await f.service.getFinanceMailAccounts(f.owner.id)).finds;
    const answered = await f.service.answerFinanceMailAccount(
      required(find).id,
      { revision: 1, answer: "closed" },
      f.context,
    );
    expect(answered.find).toMatchObject({ answer: "closed", revision: 2 });
    f.advance(financeMailScanTiming.reuseFinishedMs + 1);
    f.script(
      f.gmail.id,
      page([message(2, "alerts@discover.com", "Statement", "Card ending 7710", 20)], null),
    );
    await f.service.scanFinanceMailAccounts(f.context);
    await f.service.runDueScans();
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).finds).toEqual([]);
    await expect(
      f.service.answerFinanceMailAccount(
        required(find).id,
        { revision: 1, answer: null },
        f.context,
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    await f.service.answerFinanceMailAccount(
      required(find).id,
      { revision: 2, answer: null },
      f.context,
    );
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).finds).toHaveLength(1);
    const audits = await database.db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.entityId, required(find).id));
    expect(audits).toHaveLength(2);

    const other = await fixture();
    await expect(
      other.service.answerFinanceMailAccount(
        required(find).id,
        { revision: 3, answer: "not_mine" },
        other.context,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("doesn't start without a connected mailbox or a Mail search", async () => {
    const f = await fixture();
    await database.db
      .update(calendarAccounts)
      .set({ mailEnabled: false })
      .where(eq(calendarAccounts.id, f.gmail.id));
    f.gateway.listScannableMailboxes.mockResolvedValueOnce([]);
    expect(await f.service.scanFinanceMailAccounts(f.context)).toEqual({
      mailConnected: false,
      finds: [],
      scan: null,
    });
    expect(f.wake).not.toHaveBeenCalled();
    const unavailable = createFinanceMailAccountsService({
      db: database.db,
      now: () => start,
      gateway: {},
    });
    await expect(unavailable.scanFinanceMailAccounts(f.context)).rejects.toMatchObject({
      code: "service_unavailable",
    });
    // A look queued before Mail search went away ends honestly rather than waiting forever.
    const queued = await fixture();
    await queued.service.scanFinanceMailAccounts(queued.context);
    await expect(unavailable.runDueScans()).resolves.toEqual({ claimed: 1 });
    expect((await queued.service.getFinanceMailAccounts(queued.owner.id)).scan).toMatchObject({
      state: "failed",
      mailboxes: [{ state: "failed", failure: "unavailable" }],
    });
  });

  it("ends a look done when one mailbox finished before the passes kept failing", async () => {
    const f = await fixture({ icloud: true });
    const icloud = required(f.icloud);
    f.script(f.gmail.id, page([], null, 40, 40));
    await f.service.scanFinanceMailAccounts(f.context);
    for (let n = 0; n < financeMailScanTiming.maxPassFailures; n += 1) {
      f.script(icloud.id, () => {
        throw new Error("The iCloud pass broke.");
      });
      await expect(f.service.runDueScans()).rejects.toThrow("iCloud pass broke");
      f.advance(financeMailScanTiming.leaseMs + 1_000);
    }
    // The finished mailbox is read once and its result kept.
    expect(f.requests.filter((row) => row.mailAccountId === f.gmail.id)).toHaveLength(1);
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).scan).toMatchObject({
      state: "done",
      finishedAt: expect.any(String),
      mailboxes: [
        { provider: "google", state: "done", examined: 40, failure: null },
        { provider: "icloud", state: "failed", failure: "unavailable" },
      ],
    });
  });

  it("holds back a mailbox on its own retry delay while the other keeps reading", async () => {
    const f = await fixture({ icloud: true });
    const icloud = required(f.icloud);
    const busy: MailboxScanOutcome = { ok: false, recovery: "retry", retryAfterMs: null };
    f.script(f.gmail.id, busy, busy);
    // The provider gives no estimate, so the total is what has been read so far.
    f.script(
      icloud.id,
      page([], "i-2", 100, null),
      page([], "i-3", 100, null),
      page([], "i-4", 100, null),
      page([], "i-5", 100, null),
      page([], "i-6", 100, null),
      page([], null, 100, null),
    );
    await f.service.scanFinanceMailAccounts(f.context);
    await f.service.runDueScans();
    const [first] = await database.db
      .select()
      .from(financeMailScanRuns)
      .where(eq(financeMailScanRuns.userId, f.owner.id));
    expect(first?.mailboxes[0]).toMatchObject({
      state: "running",
      attempts: 1,
      notBefore: new Date(start.getTime() + financeMailScanTiming.retryDelaysMs[0]).toISOString(),
    });
    expect(first?.mailboxes[1]).toMatchObject({ state: "running", examined: 200, total: 200 });

    f.advance(financeMailScanTiming.passIntervalMs);
    await f.service.runDueScans();
    f.advance(financeMailScanTiming.passIntervalMs);
    const before = f.requests.length;
    await f.service.runDueScans();
    // The held mailbox sat this pass out; only iCloud was read.
    expect(f.requests.slice(before).map((row) => row.mailAccountId)).toEqual([
      icloud.id,
      icloud.id,
    ]);
    const [held] = await database.db
      .select()
      .from(financeMailScanRuns)
      .where(eq(financeMailScanRuns.userId, f.owner.id));
    const resumeAt =
      start.getTime() +
      financeMailScanTiming.passIntervalMs +
      financeMailScanTiming.retryDelaysMs[1];
    expect(held).toMatchObject({ status: "queued" });
    expect(held?.nextAttemptAt.getTime()).toBe(resumeAt);
    expect(held?.mailboxes[0]).toMatchObject({
      state: "running",
      attempts: 2,
      notBefore: new Date(resumeAt).toISOString(),
    });
    expect(held?.mailboxes[1]).toMatchObject({
      state: "done",
      examined: 600,
      total: 600,
      cursor: null,
    });
  });

  it("ends only the unfinished mailboxes when Mail search goes away mid-look", async () => {
    const f = await fixture({ icloud: true });
    const icloud = required(f.icloud);
    f.script(f.gmail.id, page([], null, 25, 25));
    f.script(icloud.id, page([], "i-2", 100, 500), page([], "i-3", 100, 500));
    await f.service.scanFinanceMailAccounts(f.context);
    await f.service.runDueScans();
    f.advance(financeMailScanTiming.passIntervalMs);
    const unavailable = createFinanceMailAccountsService({
      db: database.db,
      now: () => new Date(start.getTime() + financeMailScanTiming.passIntervalMs),
      gateway: {},
    });
    await expect(unavailable.runDueScans()).resolves.toEqual({ claimed: 1 });
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).scan).toMatchObject({
      state: "done",
      mailboxes: [
        { provider: "google", state: "done", examined: 25, failure: null },
        { provider: "icloud", state: "failed", failure: "unavailable", examined: 200 },
      ],
    });
  });

  it("hides only a find whose linked account has the same last four and kind", async () => {
    const f = await fixture();
    await database.db.insert(financeAccounts).values({
      userId: f.owner.id,
      provider: "plaid",
      status: "connected",
      name: "Card",
      institution: "Discover",
      kind: "debt",
      providerType: "credit",
      providerSubtype: "credit card",
      balance: 0,
      currencyCode: "USD",
      ownershipType: "individual",
      ownershipShareBps: 10_000,
      syncState: "current",
    });
    // A linked bank without digits on file cannot say which product a find is.
    await database.db.insert(financeAccounts).values({
      userId: f.owner.id,
      provider: "plaid",
      status: "connected",
      name: "Rewards card",
      institution: "Citi",
      kind: "debt",
      providerType: "credit",
      providerSubtype: "credit card",
      providerAccountMask: "6060",
      balance: 0,
      currencyCode: "USD",
      ownershipType: "individual",
      ownershipShareBps: 10_000,
      syncState: "current",
    });
    f.script(
      f.gmail.id,
      page(
        [
          message(1, "alerts@discover.com", "Statement", "Card ending 7710"),
          message(2, "alerts@citi.com", "Statement", "Card ending in 6060"),
        ],
        null,
      ),
    );
    await f.service.scanFinanceMailAccounts(f.context);
    await f.service.runDueScans();
    expect((await f.service.getFinanceMailAccounts(f.owner.id)).finds).toEqual([
      expect.objectContaining({ institution: "Discover", last4: "7710", kind: "credit_card" }),
    ]);
  });

  it("lists the skipped mailbox and rotates the next batch", async () => {
    const f = await fixture();
    const extra = await database.db
      .insert(calendarAccounts)
      .values(
        Array.from({ length: 20 }, (_, n) => ({
          userId: f.owner.id,
          provider: "google" as const,
          label: `more${n}`,
          email: `more${n}@example.org`,
          mailEnabled: true,
        })),
      )
      .returning();
    const all = [f.gmail, ...extra];
    f.gateway.listScannableMailboxes.mockResolvedValue(
      all.map((row) => ({ mailAccountId: row.id, provider: "google", address: row.email ?? "" })),
    );
    for (const row of all) f.script(row.id, page([], null), page([], null));
    const first = await f.service.scanFinanceMailAccounts(f.context);
    expect(first.uncheckedMailboxes).toEqual(["more19@example.org"]);
    await f.service.runDueScans();
    f.advance(1000);
    const second = await f.service.scanFinanceMailAccounts(f.context);
    expect(second.scan?.mailboxes[0]?.address).toBe("more19@example.org");
    await f.service.runDueScans();
  });

  it("drops results when the mailbox is disabled during a page", async () => {
    const f = await fixture();
    f.gateway.scanMailboxPage.mockImplementationOnce(async () => {
      await database.db
        .update(calendarAccounts)
        .set({ mailEnabled: false })
        .where(eq(calendarAccounts.id, f.gmail.id));
      return page([message(1, "alerts@discover.com", "Statement", "Card ending 7710")], null);
    });
    await f.service.scanFinanceMailAccounts(f.context);
    await f.service.runDueScans();
    expect(await f.service.getFinanceMailAccounts(f.owner.id)).toMatchObject({
      mailConnected: false,
      finds: [],
      scan: { mailboxes: [] },
    });
    expect(
      await database.db
        .select()
        .from(financeMailAccountFinds)
        .where(eq(financeMailAccountFinds.userId, f.owner.id)),
    ).toHaveLength(0);
  });
});
