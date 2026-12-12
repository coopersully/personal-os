import {
  calendarAccounts,
  mailboxes,
  mailMessages,
  mailSenderSignals,
  mailThreads,
  managedMailProfiles,
} from "@personal-os/database";
import { eq } from "drizzle-orm";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";

const own = "owner@example.test";
/** The fixture clock reads 2026-10-11T15:00:00Z. */
const at = (daysAgo: number, minutes = 0) =>
  new Date(Date.parse("2026-10-11T15:00:00Z") - daysAgo * 86_400_000 + minutes * 60_000);

describe("learning what needs the person through MCP", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });

  it("learns sender habits from counts, asks before a domain rule, and lets each be undone", async () => {
    const { client } = await f.connectAgent(["mail:read", "mail:write"]);
    const [account] = await f.db
      .insert(calendarAccounts)
      .values({
        email: own,
        label: "Learn",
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
    let n = 0;
    async function thread(
      from: string,
      daysAgo: number,
      options: { reply?: boolean; unread?: boolean; labels?: string[] } = {},
    ) {
      n += 1;
      const [row] = await f.db
        .insert(mailThreads)
        .values({
          accountId: account?.id ?? "",
          bodyText: "Body",
          from: { address: from, name: null },
          messageCount: options.reply ? 2 : 1,
          provider: "google",
          receivedAt: at(daysAgo, options.reply ? 45 : 0),
          remoteMailboxIds: options.labels ?? ["INBOX"],
          remoteThreadId: `t${n}`,
          snippet: "Snippet",
          subject: `Subject ${n}`,
          unread: options.unread ?? false,
          userId: f.owner.id,
        })
        .returning();
      if (!row) throw Error("Missing thread");
      await f.db.insert(mailMessages).values({
        bodyText: "Body",
        from: { address: from, name: null },
        receivedAt: at(daysAgo),
        remoteMessageId: `t${n}-1`,
        threadId: row.id,
      });
      if (options.reply)
        await f.db.insert(mailMessages).values({
          bodyText: "Reply",
          from: { address: own, name: null },
          receivedAt: at(daysAgo, 45),
          remoteMessageId: `t${n}-2`,
          threadId: row.id,
        });
      return row.id;
    }
    async function call(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      return (result.structuredContent as { result: unknown }).result;
    }
    const needReply = async () =>
      ((await call("get_mail_rule_summary")) as { needReply: number }).needReply;
    type Learning = {
      habits: { key: string; kind: string; sender: string; signals: Record<string, unknown> }[];
      suggestions: { key: string; domain: string; senders: string[] }[];
      rules: { key: string }[];
    };
    const learning = async () => (await call("get_mail_learning")) as Learning;

    // Alex gets answered, twice; the third, read message still needs the person.
    await thread("alex@friend.example", 20, { reply: true });
    await thread("alex@friend.example", 10, { reply: true });
    await thread("alex@friend.example", 1);
    // Three people at one company are never opened; so is someone at a shared mail domain.
    for (const sender of ["ana", "ben", "cal"])
      for (let i = 0; i < 5; i += 1)
        await thread(`${sender}@deals.example`, 10 + i, { unread: true });
    for (let i = 0; i < 5; i += 1) await thread("dee@gmail.com", 10 + i, { unread: true });
    // One new person at the same company has no habit yet.
    await thread("eve@deals.example", 1, { unread: true });
    // A setup answer: the person disagreed that Sam's mail could wait.
    await f.db.insert(managedMailProfiles).values({
      userId: f.owner.id,
      profile: {
        calibration: [
          {
            agreed: false,
            answeredAt: at(5).toISOString(),
            sender: "Sam@Friend.example",
            threadId: await thread("sam@friend.example", 5),
            wouldFlag: false,
          },
        ],
      } as never,
    });

    // The status line learns on its first read too: of 21 unread conversations, only the two
    // that need the person count, without opening the learned preferences first.
    expect(await needReply()).toBe(2);

    const learned = await learning();
    expect(learned.habits.map((h) => [h.kind, h.sender])).toEqual([
      ["needs_you", "alex@friend.example"],
      ["not_needed", "ana@deals.example"],
      ["not_needed", "ben@deals.example"],
      ["not_needed", "cal@deals.example"],
      ["not_needed", "dee@gmail.com"],
    ]);
    expect(learned.habits[0]?.signals).toMatchObject({
      conversations: 3,
      replies: 2,
      replyMinutes: 45,
    });
    expect(learned.habits[1]?.signals).toMatchObject({ neverOpened: 5, replies: 0 });
    // Shared mail domains are never suggested; the company is, and only as a question.
    expect(learned.suggestions).toEqual([
      {
        domain: "deals.example",
        key: "not_needed_domain:deals.example",
        senders: ["ana@deals.example", "ben@deals.example", "cal@deals.example"],
        summary: "Mail from anyone at deals.example usually doesn’t need you.",
      },
    ]);
    expect(learned.rules).toEqual([]);
    // Habits apply silently: Eve and Alex's read message count; the ignored senders don't.
    expect(await needReply()).toBe(2);

    // The domain rule applies only after a yes, and Undo (restore) takes it back.
    await call("answer_mail_learning", {
      answer: "accept",
      key: "not_needed_domain:deals.example",
    });
    expect((await learning()).rules.map((r) => r.key)).toEqual(["not_needed_domain:deals.example"]);
    expect(await needReply()).toBe(1);
    await call("answer_mail_learning", {
      answer: "restore",
      key: "not_needed_domain:deals.example",
    });
    expect((await learning()).suggestions).toHaveLength(1);
    expect(await needReply()).toBe(2);
    await call("answer_mail_learning", {
      answer: "decline",
      key: "not_needed_domain:deals.example",
    });
    const declined = await learning();
    expect(declined.suggestions).toEqual([]);
    expect(declined.rules).toEqual([]);

    // Removing an accepted rule declines it; its Undo turns the rule back on, not unanswered.
    const rule = { key: "not_needed_domain:deals.example" };
    await call("answer_mail_learning", { ...rule, answer: "accept" });
    await call("answer_mail_learning", { ...rule, answer: "remove" });
    expect(await learning()).toMatchObject({ rules: [], suggestions: [] });
    await call("answer_mail_learning", { ...rule, answer: "accept" });
    expect((await learning()).rules.map((r) => r.key)).toEqual([rule.key]);
    await call("answer_mail_learning", { ...rule, answer: "remove" });

    // Removing a habit stops it applying; restoring brings it back.
    await call("answer_mail_learning", { answer: "remove", key: "needs_you:alex@friend.example" });
    expect((await learning()).habits.map((h) => h.sender)).not.toContain("alex@friend.example");
    expect(await needReply()).toBe(1);
    await call("answer_mail_learning", { answer: "restore", key: "needs_you:alex@friend.example" });
    expect(await needReply()).toBe(2);

    // A key that isn't on offer is refused, and nothing is recorded for it.
    const refused = await client.callTool({
      name: "answer_mail_learning",
      arguments: { answer: "accept", key: "not_needed_domain:gmail.com" },
    });
    expect(refused.isError).toBe(true);

    // Sam's one "this needs me" answer is counted but is not a habit on its own.
    const signals = await f.db
      .select()
      .from(mailSenderSignals)
      .where(eq(mailSenderSignals.address, "sam@friend.example"));
    expect(signals[0]).toMatchObject({ answeredNo: 0, answeredYes: 1, conversations: 1 });

    // Concurrent reads that each find the signals stale rebuild them one at a time.
    await f.db.delete(mailSenderSignals).where(eq(mailSenderSignals.userId, f.owner.id));
    const parallel = await Promise.all(
      Array.from({ length: 4 }, () =>
        client.callTool({ name: "get_mail_learning", arguments: {} }),
      ),
    );
    expect(parallel.map((result) => result.isError)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect((await learning()).habits.length).toBeGreaterThan(0);

    const other = await f.connectAgent(["mail:read"], { ownerId: f.otherOwner.id });
    const foreign = await other.client.callTool({ name: "get_mail_learning", arguments: {} });
    expect(foreign.structuredContent).toMatchObject({
      result: { habits: [], rules: [], suggestions: [] },
    });
  });
});
