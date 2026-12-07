import { calendarAccounts, mailboxes, mailMessages, mailThreads } from "@personal-os/database";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";

const own = "owner@example.test";
/** The fixture clock reads 2026-10-11T15:00:00Z. */
const at = (daysAgo: number) => new Date(Date.parse("2026-10-11T15:00:00Z") - daysAgo * 86_400_000);

describe("new-sender screening through MCP", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });

  it("asks once per new person, never for known people, and hides a screened-out sender", async () => {
    const { client } = await f.connectAgent(["mail:read", "mail:write"]);
    const [account] = await f.db
      .insert(calendarAccounts)
      .values({
        email: own,
        label: "Screen",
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
      daysAgo: number,
      options: { labels?: string[]; to?: string; unread?: boolean } = {},
    ) {
      const [row] = await f.db
        .insert(mailThreads)
        .values({
          accountId: account?.id ?? "",
          bodyText: "Body",
          from: { address: from, name: key },
          provider: "google",
          receivedAt: at(daysAgo),
          remoteMailboxIds: options.labels ?? ["INBOX"],
          remoteThreadId: key,
          snippet: `${key} snippet`,
          subject: `${key} subject`,
          unread: options.unread ?? false,
          userId: f.owner.id,
        })
        .returning();
      if (!row) throw Error("Missing thread");
      await f.db.insert(mailMessages).values({
        bodyText: "Body",
        from: { address: from, name: key },
        receivedAt: at(daysAgo),
        remoteMessageId: `${key}-1`,
        threadId: row.id,
        to: options.to ? [{ address: options.to, name: null }] : [],
      });
      return row.id;
    }
    async function call(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      return (result.structuredContent as { result: unknown }).result;
    }
    const sorted = async () =>
      (
        (await call("list_mail", { mailboxRole: "inbox", rules: "sorted" })) as { id: string }[]
      ).map((row) => row.id);

    await thread("first", "Pat@New.example", 3);
    const newest = await thread("second", "pat@new.example", 1);
    await thread("stranger", "robin@else.example", 2);
    // Known people: someone the owner wrote to, someone with older history, and a machine.
    await thread("outbound", own, 40, { labels: ["SENT"], to: "Friend@Known.example" });
    await thread("friend", "friend@known.example", 1);
    await thread("history", "old@known.example", 30);
    await thread("recent-history", "old@known.example", 1);
    await thread("machine", "no-reply@service.example", 1);

    expect(await call("get_mail_sender_screening")).toEqual({
      next: {
        address: "pat@new.example",
        name: "second",
        receivedAt: at(1).toISOString(),
        snippet: "second snippet",
        subject: "second subject",
        threadId: newest,
      },
      pending: 2,
    });

    expect(
      await call("screen_mail_sender", { address: "PAT@new.example", decision: "blocked" }),
    ).toEqual({
      address: "pat@new.example",
      decision: "blocked",
    });
    expect(await sorted()).not.toContain(newest);
    // Screening out hides; it never deletes. The provider inbox still lists the mail.
    expect(
      ((await call("list_mail", { mailboxRole: "inbox" })) as { id: string }[]).map((r) => r.id),
    ).toContain(newest);
    expect(await call("get_mail_sender_screening")).toMatchObject({
      next: { address: "robin@else.example" },
      pending: 1,
    });
    expect(await call("list_screened_mail_senders")).toEqual([
      { address: "pat@new.example", decidedAt: at(0).toISOString(), decision: "blocked" },
    ]);

    await call("screen_mail_sender", { address: "pat@new.example", decision: "allowed" });
    expect(await sorted()).toContain(newest);
    await call("screen_mail_sender", { address: "pat@new.example", decision: null });
    expect(await call("list_screened_mail_senders")).toEqual([]);
    expect(await call("get_mail_sender_screening")).toMatchObject({ pending: 2 });

    // An address a strict email check would reject still gets a card it can answer; a sender
    // without exactly one @ never gets one.
    await thread("intranet", " Sam@Intranet ", 0.5, { unread: true });
    await thread("broken", "not an address", 0.5);
    expect(await call("get_mail_sender_screening")).toMatchObject({
      next: { address: "sam@intranet" },
      pending: 3,
    });
    expect(await call("get_mail_rule_summary")).toMatchObject({ needReply: 1 });
    await call("screen_mail_sender", { address: "sam@intranet", decision: "blocked" });
    // A screened-out sender leaves the status line's counts as it leaves the sorted inbox.
    expect(await call("get_mail_rule_summary")).toMatchObject({ needReply: 0 });
    expect(await call("get_mail_sender_screening")).toMatchObject({ pending: 2 });

    const other = await f.connectAgent(["mail:read", "mail:write"], { ownerId: f.otherOwner.id });
    const foreign = await other.client.callTool({
      name: "get_mail_sender_screening",
      arguments: {},
    });
    expect(foreign.structuredContent).toMatchObject({ result: { next: null, pending: 0 } });
  });
});
