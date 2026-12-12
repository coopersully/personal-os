import { calendarAccounts, mailboxes, mailMessages, mailThreads } from "@personal-os/database";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";

const own = "owner@example.test";
const day = 86_400_000;
/** The fixture clock reads 2026-10-11T15:00:00Z. */
const at = (daysAgo: number) => new Date(Date.parse("2026-10-11T15:00:00Z") - daysAgo * day);

describe("plain Mail rules through MCP", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });

  it("files receipts and newsletters, brings unanswered threads back and honors keep-in-inbox", async () => {
    const { client } = await f.connectAgent(["mail:read", "mail:write"]);
    const [account] = await f.db
      .insert(calendarAccounts)
      .values({
        email: own,
        label: "Rules",
        mailEnabled: true,
        provider: "google",
        userId: f.owner.id,
      })
      .returning();
    if (!account) throw Error("Missing account");
    await f.db.insert(mailboxes).values({
      accountId: account.id,
      name: "Inbox",
      provider: "google",
      remoteMailboxId: "INBOX",
      role: "inbox",
      userId: f.owner.id,
    });
    async function thread(
      key: string,
      from: string,
      options: {
        subject?: string;
        labels?: string[];
        unread?: boolean;
        receivedDaysAgo?: number;
        ownReplyDaysAgo?: number;
      } = {},
    ) {
      const receivedAt = at(options.receivedDaysAgo ?? 0.25);
      const [row] = await f.db
        .insert(mailThreads)
        .values({
          accountId: account?.id ?? "",
          bodyText: "Body",
          from: { address: from, name: null },
          messageCount: options.ownReplyDaysAgo === undefined ? 1 : 2,
          provider: "google",
          receivedAt,
          remoteMailboxIds: options.labels ?? ["INBOX"],
          remoteThreadId: key,
          snippet: "Snippet",
          subject: options.subject ?? key,
          unread: options.unread ?? false,
          userId: f.owner.id,
        })
        .returning();
      if (!row) throw Error("Missing thread");
      await f.db.insert(mailMessages).values({
        bodyText: "Body",
        from: { address: from, name: null },
        receivedAt,
        remoteMessageId: `${key}-1`,
        threadId: row.id,
      });
      if (options.ownReplyDaysAgo !== undefined)
        await f.db.insert(mailMessages).values({
          bodyText: "Reply",
          from: { address: own.toUpperCase(), name: null },
          receivedAt: at(options.ownReplyDaysAgo),
          remoteMessageId: `${key}-2`,
          threadId: row.id,
        });
      return row.id;
    }
    async function call(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      return (result.structuredContent as { result: unknown }).result;
    }
    const ids = async (rules: "sorted" | "filed") =>
      ((await call("list_mail", { mailboxRole: "inbox", rules })) as { id: string }[])
        .map((row) => row.id)
        .sort();

    const person = await thread("person", "alex@friend.example", { unread: true });
    const receipt = await thread("receipt", "receipts@shop.example", { subject: "Your receipt" });
    const promotion = await thread("promotion", "sam@brand.example", {
      labels: ["INBOX", "CATEGORY_PROMOTIONS"],
      receivedDaysAgo: 2,
    });
    const answeredToday = await thread("answered", "jo@friend.example", {
      ownReplyDaysAgo: 1,
      receivedDaysAgo: 2,
    });
    const returned = await thread("returned", "kim@friend.example", {
      labels: [],
      ownReplyDaysAgo: 5,
      receivedDaysAgo: 6,
    });
    await thread("stale", "lee@friend.example", {
      labels: [],
      ownReplyDaysAgo: 20,
      receivedDaysAgo: 21,
    });
    await thread("archived", "max@friend.example", { labels: [], unread: true });
    // Trashed or spam conversations never come back, even when the person wrote last.
    await thread("trashed", "pat@friend.example", {
      labels: ["TRASH"],
      ownReplyDaysAgo: 5,
      receivedDaysAgo: 6,
    });
    await thread("spam", "spam@friend.example", {
      labels: ["SPAM"],
      ownReplyDaysAgo: 5,
      receivedDaysAgo: 6,
    });

    expect(await ids("sorted")).toEqual([person, answeredToday, returned].sort());
    // Only the returned conversation is marked, so clients offer Snooze instead of Archive.
    const sorted = (await call("list_mail", { mailboxRole: "inbox", rules: "sorted" })) as {
      id: string;
      ruleReturned?: true;
    }[];
    expect(sorted.filter((row) => row.ruleReturned).map((row) => row.id)).toEqual([returned]);
    expect(await ids("filed")).toEqual([receipt, promotion].sort());
    // Without the parameter the provider inbox is unchanged for older clients and agents.
    expect(((await call("list_mail", { mailboxRole: "inbox" })) as { id: string }[]).length).toBe(
      4,
    );
    expect(await call("get_mail_rule_summary")).toEqual({
      checkedAt: null,
      filedToday: 1,
      handledToday: 1,
      needReply: 1,
      waiting: 2,
    });

    expect(await call("keep_mail_in_inbox", { id: receipt, kept: true })).toEqual({ kept: true });
    expect(await call("keep_mail_in_inbox", { id: receipt, kept: true })).toEqual({ kept: true });
    expect(await ids("sorted")).toContain(receipt);
    expect(await ids("filed")).toEqual([promotion]);
    expect(await call("get_mail_rule_summary")).toMatchObject({ filedToday: 0 });
    expect(await call("keep_mail_in_inbox", { id: receipt, kept: false })).toEqual({
      kept: false,
    });
    expect(await ids("filed")).toEqual([receipt, promotion].sort());

    const other = await f.connectAgent(["mail:read", "mail:write"], { ownerId: f.otherOwner.id });
    const foreign = await other.client.callTool({
      name: "keep_mail_in_inbox",
      arguments: { id: receipt, kept: true },
    });
    expect(foreign.isError).toBe(true);
  });
});
