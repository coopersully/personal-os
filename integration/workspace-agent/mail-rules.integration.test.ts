import { calendarAccounts, mailboxes, mailMessages, mailThreads } from "@personal-os/database";
import { eq } from "drizzle-orm";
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

  it("files receipts and newsletters, keeps sent mail out of the inbox and honors keep-in-inbox", async () => {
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
        bodyText?: string;
        starred?: boolean;
      } = {},
    ) {
      const receivedAt = at(options.receivedDaysAgo ?? 0.25);
      const [row] = await f.db
        .insert(mailThreads)
        .values({
          accountId: account?.id ?? "",
          bodyText: options.bodyText ?? "Body",
          from: { address: from, name: null },
          messageCount: options.ownReplyDaysAgo === undefined ? 1 : 2,
          provider: "google",
          receivedAt,
          remoteMailboxIds: options.labels ?? ["INBOX"],
          remoteThreadId: key,
          snippet: "Snippet",
          starred: options.starred ?? false,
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
    const unanswered = await thread("unanswered", "kim@friend.example", {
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
    // One starred mass email from a person's address: nobody waits for an answer to it.
    const invitation = await thread("invitation", "events@city.example", {
      bodyText: "Join us Friday at 5:00 p.m. Unsubscribe or change your email preferences.",
      starred: true,
    });
    // Trashed or spam conversations never count as waiting, even when the person wrote last.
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

    // Mail the person sent and heard nothing back on is under "waiting on", not in the inbox.
    expect(await ids("sorted")).toEqual([person, answeredToday, invitation].sort());
    expect(await ids("filed")).toEqual([receipt, promotion].sort());
    // Without the parameter the provider inbox is unchanged for older clients and agents.
    expect(((await call("list_mail", { mailboxRole: "inbox" })) as { id: string }[]).length).toBe(
      5,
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

    // Done with it: neither count includes the conversation until its next message.
    expect(await call("clear_mail_need", { id: unanswered, cleared: true })).toEqual({
      cleared: true,
    });
    // Clearing what was reviewed an hour before the newest message leaves that one waiting.
    await call("clear_mail_need", { id: person, cleared: true, through: at(0.3).toISOString() });
    expect(await call("get_mail_rule_summary")).toMatchObject({ needReply: 1, waiting: 1 });
    await call("clear_mail_need", { id: person, cleared: true, through: at(0).toISOString() });
    expect(await call("get_mail_rule_summary")).toMatchObject({ needReply: 0, waiting: 1 });
    await call("clear_mail_need", { id: unanswered, cleared: false });
    await f.db
      .update(mailThreads)
      .set({ receivedAt: at(0.1) })
      .where(eq(mailThreads.id, person));
    expect(await call("get_mail_rule_summary")).toMatchObject({ needReply: 1, waiting: 2 });

    // Filed mail groups by kind for the last week, and each group opens exactly what it counted.
    const build = await thread("build", "no-reply@builds.example", {
      subject: "Pocket Notes 3 is ready to test",
    });
    await thread("old", "news@paper.example", { receivedDaysAgo: 8 });
    expect(await call("get_mail_glance")).toMatchObject({
      filed: [
        { filing: "build", count: 1, senders: ["no-reply@builds.example"] },
        { filing: "newsletter", count: 1, senders: ["sam@brand.example"] },
        { filing: "receipt", count: 1, senders: ["receipts@shop.example"] },
      ],
    });
    expect(await call("list_mail", { rules: "filed", filing: "build" })).toMatchObject([
      { id: build },
    ]);
    // The older newsletter is filed too, but not in this week's group.
    expect(await call("list_mail", { rules: "filed", filing: "newsletter" })).toMatchObject([
      { id: promotion },
    ]);

    const other = await f.connectAgent(["mail:read", "mail:write"], { ownerId: f.otherOwner.id });
    const foreign = await other.client.callTool({
      name: "keep_mail_in_inbox",
      arguments: { id: receipt, kept: true },
    });
    expect(foreign.isError).toBe(true);
    const foreignClear = await other.client.callTool({
      name: "clear_mail_need",
      arguments: { id: person, cleared: true },
    });
    expect(foreignClear.isError).toBe(true);
  });
});
