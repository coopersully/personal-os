import {
  calendarAccounts,
  mailboxes,
  mailDrafts,
  mailMessages,
  mailThreads,
  managedMailDecisions,
} from "@personal-os/database";
import { mailGlanceSchema } from "@personal-os/domain";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";

const own = "owner@example.test";
const day = 86_400_000;
/** The fixture clock reads 2026-10-11T15:00:00Z. */
const at = (daysAgo: number) => new Date(Date.parse("2026-10-11T15:00:00Z") - daysAgo * day);

describe("the Mail glance for widgets and Siri through MCP", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });

  it("names who needs a reply and who is waiting, longest first, per account", async () => {
    const { client } = await f.connectAgent(["mail:read"]);
    async function call(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      return (result.structuredContent as { result: unknown }).result;
    }

    // Nothing connected yet: a finished, empty glance rather than an error.
    expect(await call("get_mail_glance")).toMatchObject({
      accounts: [],
      checkedAt: null,
      counts: { handledToday: 0, needReply: 0, newSenders: 0, waiting: 0 },
      needsReply: [],
      nextNewSender: null,
      version: 1,
      waitingOn: [],
    });

    async function account(email: string, label: string) {
      const [row] = await f.db
        .insert(calendarAccounts)
        .values({ email, label, mailEnabled: true, provider: "google", userId: f.owner.id })
        .returning();
      if (!row) throw Error("Missing account");
      await f.db.insert(mailboxes).values({
        accountId: row.id,
        lastSyncedAt: at(label === "Home" ? 0.1 : 0.5),
        name: "Inbox",
        provider: "google",
        remoteMailboxId: "INBOX",
        role: "inbox",
        userId: f.owner.id,
      });
      return row;
    }
    const home = await account(own, "Home");
    const work = await account("owner@work.example", "Work");

    async function thread(
      accountId: string,
      key: string,
      from: { address: string; name: string | null },
      options: {
        daysAgo: number;
        unread?: boolean;
        reply?: { to: string; daysAgo: number };
        replyTo?: { address: string; name: string | null };
      },
    ) {
      const [row] = await f.db
        .insert(mailThreads)
        .values({
          accountId,
          bodyText: "Body",
          from,
          messageCount: options.reply ? 2 : 1,
          provider: "google",
          receivedAt: at(options.reply?.daysAgo ?? options.daysAgo),
          remoteMailboxIds: ["INBOX"],
          remoteThreadId: key,
          snippet: "Snippet",
          subject: key,
          unread: options.unread ?? false,
          userId: f.owner.id,
        })
        .returning();
      if (!row) throw Error("Missing thread");
      await f.db.insert(mailMessages).values({
        bodyText: "Body",
        from,
        receivedAt: at(options.daysAgo),
        remoteMessageId: `${key}-1`,
        replyTo: options.replyTo ? [options.replyTo] : [],
        threadId: row.id,
      });
      if (options.reply)
        await f.db.insert(mailMessages).values({
          bodyText: "Reply",
          from: { address: own, name: null },
          receivedAt: at(options.reply.daysAgo),
          remoteMessageId: `${key}-2`,
          threadId: row.id,
          to: [{ address: from.address, name: from.name }],
        });
      return row.id;
    }

    // Grant has corresponded before, so he is not a new sender.
    await thread(
      home.id,
      "Earlier",
      { address: "grant@friend.example", name: "Grant Lee" },
      {
        daysAgo: 60,
      },
    );
    const saturday = await thread(
      home.id,
      "Saturday plans",
      { address: "grant@friend.example", name: " Grant Lee " },
      { daysAgo: 2, unread: true },
    );
    const lease = await thread(
      home.id,
      "Lease renewal",
      { address: "jacob@landlord.example", name: null },
      { daysAgo: 0.5, unread: true },
    );
    await thread(
      home.id,
      "Your receipt",
      { address: "receipts@shop.example", name: null },
      {
        daysAgo: 0.2,
        unread: true,
      },
    );
    const quote = await thread(
      home.id,
      "Quote for the deck",
      { address: "pat@vendor.example", name: "Pat" },
      { daysAgo: 6, reply: { daysAgo: 4, to: "pat@vendor.example" } },
    );
    const kim = await thread(
      work.id,
      "Budget review",
      { address: "kim@work.example", name: "Kim" },
      {
        daysAgo: 1,
        replyTo: { address: "budget@work.example", name: " Budget team " },
        unread: true,
      },
    );

    // An agent's open card supplies the reason, and an unsent draft means a reply is ready.
    const [draft] = await f.db
      .insert(mailDrafts)
      .values({
        accountId: home.id,
        body: "Yes, I can sign Friday.",
        subject: "Re: Lease renewal",
        threadId: lease,
        userId: f.owner.id,
      })
      .returning();
    await f.db.insert(managedMailDecisions).values({
      card: {
        state: "open",
        title: "Asks whether you can sign the renewal by Friday",
      } as never,
      draftId: draft?.id,
      threadId: lease,
      userId: f.owner.id,
    });

    const all = mailGlanceSchema.parse(await call("get_mail_glance"));
    expect(all.accounts).toEqual(
      expect.arrayContaining([
        { email: own, id: home.id, label: "Home" },
        { email: "owner@work.example", id: work.id, label: "Work" },
      ]),
    );
    expect(all.accounts).toHaveLength(2);
    expect(all.needsReply.map((row) => row.threadId)).toEqual([saturday, kim, lease]);
    expect(all.needsReply[0]).toMatchObject({
      draftReady: false,
      from: { address: "grant@friend.example", name: "Grant Lee" },
      reason: null,
      replyTo: null,
      subject: "Saturday plans",
      waitingSince: at(2).toISOString(),
    });
    // A reply goes to Reply-To when the message names one, as in the app's composer.
    expect(all.needsReply[1]?.replyTo).toEqual({
      address: "budget@work.example",
      name: "Budget team",
    });
    expect(all.needsReply[2]).toMatchObject({
      draftReady: true,
      from: { name: null },
      reason: "Asks whether you can sign the renewal by Friday",
    });
    expect(all.waitingOn).toEqual([
      {
        accountId: home.id,
        person: { address: "pat@vendor.example", name: "Pat" },
        receivedAt: at(4).toISOString(),
        since: at(4).toISOString(),
        subject: "Quote for the deck",
        threadId: quote,
      },
    ]);
    expect(all.counts).toEqual({ handledToday: 1, needReply: 3, newSenders: 2, waiting: 1 });
    expect(all.nextNewSender).toMatchObject({ address: "jacob@landlord.example", threadId: lease });
    expect(all.checkedAt).toBe(at(0.1).toISOString());
    expect(all.generatedAt).toBe("2026-10-11T15:00:00.000Z");

    // Matches the inbox status line, which reads the same rules.
    expect(await call("get_mail_rule_summary")).toMatchObject({
      handledToday: all.counts.handledToday,
      needReply: all.counts.needReply,
      waiting: all.counts.waiting,
    });

    const workOnly = mailGlanceSchema.parse(
      await call("get_mail_glance", { accountIds: [work.id] }),
    );
    expect(workOnly).toMatchObject({
      accounts: [{ id: work.id, label: "Work" }],
      checkedAt: at(0.5).toISOString(),
      counts: { handledToday: 0, needReply: 1, newSenders: 1, waiting: 0 },
      nextNewSender: { address: "kim@work.example" },
      waitingOn: [],
    });
    expect(workOnly.needsReply.map((row) => row.threadId)).toEqual([kim]);

    // Another owner sees none of it, and cannot name this owner's account.
    const other = await f.connectAgent(["mail:read"], { ownerId: f.otherOwner.id });
    const foreign = await other.client.callTool({
      arguments: { accountIds: [home.id] },
      name: "get_mail_glance",
    });
    expect(foreign.isError).toBe(true);
    const empty = await other.client.callTool({ arguments: {}, name: "get_mail_glance" });
    expect(empty.structuredContent).toMatchObject({
      result: { accounts: [], needsReply: [], waitingOn: [] },
    });
  });
});
