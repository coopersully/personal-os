import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  financeAccounts,
  financeMerchants,
  financeTransactions,
  mailboxes,
  mailThreads,
  migrateDatabase,
  notePages,
  reminders,
  taskLists,
  users,
} from "@personal-os/database";
import { type SearchableWorkspace, workspaceSearchQuerySchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createWorkspaceSearchService } from "./service.js";

describe.sequential("workspace search results", () => {
  let database: DatabaseClient;
  let container: StartedPostgreSqlContainer;
  let userId: string;
  let accountId: string;
  const find = async (workspace: SearchableWorkspace, q: string, limit = 5) =>
    (
      await createWorkspaceSearchService(database.db).search(
        userId,
        workspace,
        workspaceSearchQuerySchema.parse({ q, limit }),
      )
    ).items;

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({
        email: "search-results@example.com",
        displayName: "Search",
        passwordHash: "unused",
        planningTimezone: "America/New_York",
      })
      .returning();
    if (!user) throw new Error("Missing test user");
    userId = user.id;
    const [bank] = await database.db
      .insert(financeAccounts)
      .values({
        userId,
        provider: "manual",
        institution: "Example bank",
        name: "Checking",
        kind: "cash",
      })
      .returning();
    if (!bank) throw new Error("Missing test bank");
    accountId = bank.id;
  }, 120_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("finds a transaction by the merchant name the ledger shows, on the day it shows", async () => {
    const [merchant] = await database.db
      .insert(financeMerchants)
      .values({ userId, displayName: "Corner Bakery", normalizedName: "crnr-bkry" })
      .returning();
    if (!merchant) throw new Error("Missing test merchant");
    await database.db.insert(financeTransactions).values({
      userId,
      accountId,
      merchantId: merchant.id,
      merchant: "SQ *CRNR BKRY 0412",
      amount: 640,
      // Still December 1 in New York.
      transactionDate: "2026-12-02T03:30:00.000Z",
      direction: "expense",
    });
    const [byName] = await find("finances", "corner bakery");
    expect(byName).toMatchObject({ kind: "Transaction", title: "Corner Bakery" });
    expect(byName?.preview).toContain(" · 2026-12-01 · ");
    // The bank's own text still finds it.
    expect((await find("finances", "crnr bkry"))[0]?.id).toBe(byName?.id);
  });

  it("finds pages by their words, says what they are in, and keeps hidden ones from agents", async () => {
    const [trip] = await database.db
      .insert(notePages)
      .values({ userId, title: "Lisbon trip", kind: "collection" })
      .returning();
    if (!trip) throw new Error("Missing test page");
    const page = (title: string, more: Partial<typeof notePages.$inferInsert> = {}) => ({
      userId,
      title,
      searchText: "Take the tram to the castle",
      ...more,
    });
    await database.db
      .insert(notePages)
      .values([
        page("Day one", { parentId: trip.id }),
        page("Hidden day", { private: true }),
        page("Old day", { trashedAt: new Date() }),
        page("Any day", { template: true }),
      ]);
    expect(await find("notes", "lisbon")).toMatchObject([{ kind: "Collection", id: trip.id }]);
    const ask = async (byPerson: boolean) =>
      (
        await createWorkspaceSearchService(database.db).search(
          userId,
          "notes",
          workspaceSearchQuerySchema.parse({ q: "castle tram" }),
          [],
          byPerson,
        )
      ).items;
    expect(await ask(false)).toMatchObject([
      { title: "Day one", kind: "Page", preview: "Lisbon trip · Take the tram to the castle" },
    ]);
    expect((await ask(true)).map(({ title }) => title).sort()).toEqual(["Day one", "Hidden day"]);
  });

  it("marks money spent with a minus, so it doesn't read like money received", async () => {
    const entry = (direction: "expense" | "income" | "transfer", amount: number) => ({
      userId,
      accountId,
      merchant: "Riverside Studio",
      amount,
      transactionDate: "2026-11-02",
      direction,
    });
    await database.db
      .insert(financeTransactions)
      .values([entry("expense", 4250), entry("income", 120000), entry("transfer", 5000)]);
    const amounts = (await find("finances", "riverside studio")).map(
      ({ preview }) => preview.split(" · ")[0],
    );
    expect(amounts.sort()).toEqual(["USD -42.50", "USD 1200.00", "USD 50.00"]);
  });

  it("says a conversation is in Spam instead of calling it archived", async () => {
    const [account] = await database.db
      .insert(calendarAccounts)
      .values({ userId, provider: "google", label: "Mail account", mailEnabled: true })
      .returning();
    if (!account) throw new Error("Missing test account");
    const mailbox = (remoteMailboxId: string, role: "inbox" | "spam") => ({
      userId,
      accountId: account.id,
      provider: "google" as const,
      remoteMailboxId,
      name: remoteMailboxId,
      role,
    });
    await database.db
      .insert(mailboxes)
      .values([mailbox("INBOX", "inbox"), mailbox("SPAM", "spam")]);
    const thread = (subject: string, remoteMailboxIds: string[]) => ({
      userId,
      accountId: account.id,
      provider: "google" as const,
      remoteThreadId: subject,
      subject,
      snippet: "Preview",
      bodyText: "Prize inside",
      from: { address: "sender@example.com", name: "Sender" },
      receivedAt: new Date("2026-12-01T12:00:00Z"),
      remoteMailboxIds,
    });
    await database.db
      .insert(mailThreads)
      .values([
        thread("Prize night tickets", ["INBOX"]),
        thread("Prize you won", ["SPAM"]),
        thread("Prize night photos", ["Label_1"]),
      ]);
    expect(
      Object.fromEntries((await find("mail", "prize")).map(({ title, state }) => [title, state])),
    ).toEqual({
      "Prize night tickets": null,
      "Prize night photos": "Archived",
      "Prize you won": "Spam",
    });
  });

  it("puts the nearest first when several results have the same name", async () => {
    const day = (days: number) => new Date(Date.now() + days * 86_400_000);
    await database.db.insert(financeTransactions).values(
      Array.from({ length: 30 }, (_, month) => ({
        userId,
        accountId,
        merchant: "Streaming service",
        amount: 1599,
        transactionDate: day(-30 * (month + 1))
          .toISOString()
          .slice(0, 10),
        direction: "expense" as const,
      })),
    );
    const latest = [1, 2, 3, 4, 5].map((month) =>
      day(-30 * month)
        .toISOString()
        .slice(0, 10),
    );
    const charges = await find("finances", "streaming service");
    expect(charges.map(({ preview }) => preview.split(" · ")[1])).toEqual(latest);

    await database.db.insert(reminders).values(
      Array.from({ length: 20 }, (_, week) => ({
        userId,
        title: "Water the plants",
        // Ten weeks back to nine weeks ahead; the nearest is tomorrow.
        dueAt: day(7 * (week - 10) + 1),
      })),
    );
    await database.db.insert(taskLists).values({
      userId,
      name: "Water the plants (summer)",
      normalizedName: "water the plants (summer)",
    });
    const planted = await find("tasks", "water the pl");
    expect(planted[0]?.kind).toBe("List");
    expect(planted.slice(1).map(({ preview }) => preview.split("Due ")[1])).toEqual(
      [1, -6, 8, -13].map((days) =>
        new Intl.DateTimeFormat("en-US", {
          timeZone: "America/New_York",
          month: "short",
          day: "2-digit",
          year: "numeric",
        }).format(day(days)),
      ),
    );
  });
});
