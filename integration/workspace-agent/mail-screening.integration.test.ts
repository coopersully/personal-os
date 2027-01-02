import {
  auditEvents,
  calendarAccounts,
  mailboxes,
  mailMessages,
  mailThreads,
} from "@personal-os/database";
import { and, eq, like } from "drizzle-orm";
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
      after: expect.objectContaining({ address: "robin@else.example" }),
      next: {
        address: "pat@new.example",
        name: "second",
        receivedAt: at(1).toISOString(),
        snippet: "second snippet",
        subject: "second subject",
        threadId: newest,
      },
      pending: 2,
      upcoming: [
        expect.objectContaining({ address: "pat@new.example" }),
        expect.objectContaining({ address: "robin@else.example" }),
      ],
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
      after: null,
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

    // Every waiting sender is listed, not only the card's first, and can be answered at once.
    const waiting = (await call("list_waiting_mail_senders")) as {
      senders: { address: string }[];
      total: number;
    };
    expect(waiting.total).toBe(2);
    expect(waiting.senders.map((sender) => sender.address)).toEqual([
      "pat@new.example",
      "robin@else.example",
    ]);
    const duplicate = await client.callTool({
      name: "screen_mail_senders",
      arguments: {
        items: [
          { address: "robin@else.example", decision: "allowed" },
          { address: "ROBIN@else.example", decision: "blocked" },
        ],
      },
    });
    expect(duplicate.isError).toBe(true);
    expect(await call("list_waiting_mail_senders")).toMatchObject({ total: 2 });
    expect(
      await call("screen_mail_senders", {
        items: [
          { address: "pat@new.example", decision: "allowed" },
          { address: "robin@else.example", decision: "blocked" },
          { address: "sam@intranet", decision: null },
        ],
      }),
    ).toEqual({
      items: [
        { address: "pat@new.example", decision: "allowed" },
        { address: "robin@else.example", decision: "blocked" },
        { address: "sam@intranet", decision: null },
      ],
    });
    expect(await call("list_waiting_mail_senders")).toEqual({
      nextCursor: null,
      senders: [expect.objectContaining({ address: "sam@intranet" })],
      total: 1,
    });
    // Every answer, single or batch, is one Activity event with the answer it replaced.
    const screeningEvents = await f.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.userId, f.owner.id), like(auditEvents.action, "mail.sender%")))
      .orderBy(auditEvents.createdAt);
    expect(screeningEvents.at(-1)).toMatchObject({
      action: "mail.senders_screened",
      actorType: "agent",
      after: {
        items: [
          { address: "pat@new.example", decision: "allowed" },
          { address: "robin@else.example", decision: "blocked" },
          { address: "sam@intranet", decision: null },
        ],
      },
      before: {
        items: [
          { address: "pat@new.example", decision: null },
          { address: "robin@else.example", decision: null },
          { address: "sam@intranet", decision: "blocked" },
        ],
      },
      entityType: "mail_sender_screening",
    });
    expect(screeningEvents.filter((row) => row.action === "mail.sender_screened")).toHaveLength(4);
    expect(await call("list_screened_mail_senders")).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ address: "pat@new.example", decision: "allowed" }),
        expect.objectContaining({ address: "robin@else.example", decision: "blocked" }),
      ]),
    );

    // list_mail continues after the last row of a full page, newest first, without repeats.
    const firstPage = (await call("list_mail", { mailboxRole: "inbox", limit: 2 })) as {
      id: string;
      receivedAt: string;
    }[];
    expect(firstPage).toHaveLength(2);
    const last = firstPage.at(-1);
    const nextPage = (await call("list_mail", {
      mailboxRole: "inbox",
      limit: 200,
      beforeReceivedAt: last?.receivedAt,
      beforeId: last?.id,
    })) as { id: string }[];
    const everything = (await call("list_mail", { mailboxRole: "inbox", limit: 200 })) as {
      id: string;
    }[];
    expect([...firstPage, ...nextPage].map((row) => row.id)).toEqual(
      everything.map((row) => row.id),
    );
    const half = await client.callTool({
      name: "list_mail",
      arguments: { beforeId: last?.id },
    });
    expect(half.isError).toBe(true);

    // A busy sender's many threads never hide a quieter sender from the complete list.
    await f.db.insert(mailThreads).values(
      Array.from({ length: 501 }, (_, index) => ({
        accountId: account.id,
        bodyText: "",
        from: { address: "busy@new.example", name: "Busy" },
        provider: "google" as const,
        receivedAt: new Date(at(0.2).getTime() + index),
        remoteMailboxIds: ["INBOX"],
        remoteThreadId: `busy-${index}`,
        snippet: "",
        subject: `Busy ${index}`,
        unread: false,
        userId: f.owner.id,
      })),
    );
    const quiet = await thread("quiet", "quiet@new.example", 5);
    const crowded = (await call("list_waiting_mail_senders")) as {
      senders: { address: string; threadId: string }[];
      total: number;
    };
    expect(crowded.total).toBe(3);
    expect(crowded.senders.map((sender) => sender.address)).toEqual([
      "busy@new.example",
      "sam@intranet",
      "quiet@new.example",
    ]);
    expect(crowded.senders.at(-1)?.threadId).toBe(quiet);
    // Pages continue newest first from nextCursor; total always counts every sender.
    const firstSenders = (await call("list_waiting_mail_senders", { limit: 2 })) as {
      nextCursor: string | null;
      senders: { address: string }[];
      total: number;
    };
    expect(firstSenders.total).toBe(3);
    expect(firstSenders.senders).toHaveLength(2);
    expect(firstSenders.nextCursor).toEqual(expect.any(String));
    const restSenders = (await call("list_waiting_mail_senders", {
      cursor: firstSenders.nextCursor,
      limit: 2,
    })) as { nextCursor: string | null; senders: { address: string }[]; total: number };
    expect(restSenders).toMatchObject({ nextCursor: null, total: 3 });
    expect([...firstSenders.senders, ...restSenders.senders].map((s) => s.address)).toEqual(
      crowded.senders.map((sender) => sender.address),
    );
    const badCursor = await client.callTool({
      name: "list_waiting_mail_senders",
      arguments: { cursor: "not-a-cursor" },
    });
    expect(badCursor.isError).toBe(true);
    expect(await call("get_mail_sender_screening")).toMatchObject({
      next: { address: "busy@new.example", subject: "Busy 500" },
      pending: 3,
    });

    const other = await f.connectAgent(["mail:read", "mail:write"], { ownerId: f.otherOwner.id });
    const foreign = await other.client.callTool({
      name: "get_mail_sender_screening",
      arguments: {},
    });
    expect(foreign.structuredContent).toMatchObject({ result: { next: null, pending: 0 } });
    const foreignWaiting = await other.client.callTool({
      name: "list_waiting_mail_senders",
      arguments: {},
    });
    expect(foreignWaiting.structuredContent).toMatchObject({
      result: { nextCursor: null, senders: [], total: 0 },
    });
  });
});
