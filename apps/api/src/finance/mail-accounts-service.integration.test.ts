import { resolve } from "node:path";
import {
  auditEvents,
  calendarAccounts,
  createDatabaseClient,
  financeAccounts,
  financeMailAccountFinds,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import type { MailSearchByAccount } from "../connector-service.js";
import { loadFinanceAuthorization } from "./context.js";
import { createFinanceMailAccountsService } from "./mail-accounts-service.js";

const now = new Date("2026-12-06T16:00:00Z");
function required<T>(value: T | undefined): T {
  if (!value) throw new Error("Missing mail accounts fixture");
  return value;
}
const message = (n: number, from: string, subject: string, text: string, day = 1) => ({
  remoteMessageId: `message-${n}`,
  remoteThreadId: `thread-${n}`,
  from,
  subject,
  text,
  receivedAt: `2026-11-${String(day).padStart(2, "0")}T12:00:00.000Z`,
  // Gmail's own stamp: DMARC passed for the From domain.
  authenticationResults: [
    `mx.google.com; dmarc=pass header.from=${/@([^>\s]+)/.exec(from)?.[1] ?? ""}`,
  ],
});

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

  async function fixture(search: (accountId: string) => MailSearchByAccount[]) {
    const db = database.db;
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
    const mailbox = required(
      (
        await db
          .insert(calendarAccounts)
          .values({
            userId: owner.id,
            provider: "google",
            label: "Personal",
            email: "owner@example.com",
            mailEnabled: true,
          })
          .returning()
      )[0],
    );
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
    const gateway = { searchConnectedMail: vi.fn(async () => search(mailbox.id)) };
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
    const service = createFinanceMailAccountsService({ db, now: () => now, gateway });
    return { owner, mailbox, gateway, context, service };
  }

  it("finds unlinked accounts in Mail, leaves out linked ones and keeps only what it needs", async () => {
    const f = await fixture((mailAccountId) => [
      {
        mailAccountId,
        provider: "google" as const,
        failed: false,
        messages: [
          // Linked already: Chase ending 4821.
          message(1, "Chase <alerts@chase.com>", "Your statement is ready", "Card ending in 4821"),
          // A second Chase card, twice; the newer email is kept.
          message(2, "Chase <alerts@chase.com>", "Statement", "Credit card ending in 9911", 3),
          message(3, "Chase <alerts@chase.com>", "Payment due", "Card ending in 9911", 9),
          message(4, "Ally <no-reply@ally.com>", "Your eStatement", "Online Savings statement"),
          message(5, "offers@capitalone.com", "You're pre-approved", "Statement credit"),
          message(6, "friend@example.com", "Dinner", "See you at 7"),
        ],
      },
    ]);
    const result = await f.service.scanFinanceMailAccounts(f.context);
    expect(f.gateway.searchConnectedMail).toHaveBeenCalledWith(
      f.owner.id,
      expect.objectContaining({ since: new Date("2025-12-06T16:00:00Z"), limit: 60 }),
    );
    expect(result.mailConnected).toBe(true);
    expect(result.finds).toEqual([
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
    const [stored] = await database.db
      .select()
      .from(financeMailAccountFinds)
      .where(eq(financeMailAccountFinds.findKey, "chase:9911"));
    expect(stored).toMatchObject({ remoteThreadId: "thread-3", mailAccountId: f.mailbox.id });
    expect(Object.keys(stored ?? {})).not.toContain("text");
  });

  it("ignores bank mail its provider didn't authenticate as the bank", async () => {
    const statement = message(1, "Chase <alerts@chase.com>", "Statement", "Card ending in 5150");
    const f = await fixture((mailAccountId) => [
      {
        mailAccountId,
        provider: "google" as const,
        failed: false,
        messages: [
          { ...statement, authenticationResults: [] },
          {
            ...statement,
            remoteMessageId: "message-2",
            authenticationResults: ["mx.google.com; dmarc=fail header.from=chase.com"],
          },
          {
            ...statement,
            remoteMessageId: "message-3",
            // Written by the sender, not stamped by Gmail.
            authenticationResults: ["mx.evil.example; dmarc=pass header.from=chase.com"],
          },
        ],
      },
    ]);
    expect((await f.service.scanFinanceMailAccounts(f.context)).finds).toEqual([]);
  });

  it("keeps an answer through later scans and offers Undo by taking it back", async () => {
    const f = await fixture((mailAccountId) => [
      {
        mailAccountId,
        provider: "google" as const,
        failed: false,
        messages: [message(1, "alerts@discover.com", "Statement", "Card ending 7710")],
      },
    ]);
    const [find] = (await f.service.scanFinanceMailAccounts(f.context)).finds;
    const answered = await f.service.answerFinanceMailAccount(
      required(find).id,
      { revision: 1, answer: "closed" },
      f.context,
    );
    expect(answered.find).toMatchObject({ answer: "closed", revision: 2 });
    expect((await f.service.scanFinanceMailAccounts(f.context)).finds).toEqual([]);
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

    const other = await fixture(() => []);
    await expect(
      other.service.answerFinanceMailAccount(
        required(find).id,
        { revision: 3, answer: "not_mine" },
        other.context,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("says when Mail couldn't be searched and when no mailbox is connected", async () => {
    const f = await fixture((mailAccountId) => [
      { mailAccountId, provider: "google" as const, failed: true, messages: [] },
    ]);
    await expect(f.service.scanFinanceMailAccounts(f.context)).rejects.toMatchObject({
      code: "service_unavailable",
    });
    await database.db
      .update(calendarAccounts)
      .set({ mailEnabled: false })
      .where(eq(calendarAccounts.id, f.mailbox.id));
    expect(await f.service.getFinanceMailAccounts(f.owner.id)).toEqual({
      mailConnected: false,
      finds: [],
    });
  });
});
