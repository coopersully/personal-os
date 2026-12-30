import {
  calendarAccounts,
  mailboxes,
  mailDrafts,
  mailSnoozes,
  mailThreads,
} from "@personal-os/database";
import { eq } from "drizzle-orm";
import { encryptJson } from "../../apps/api/src/security.js";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";

describe("the daily handled-for-you Mail recap through MCP", () => {
  let f: WorkspaceFixture;
  const credentials = {
    accessToken: "fixture",
    refreshToken: "fixture-refresh",
    expiresAt: "2099-01-01T00:00:00.000Z",
    scope: "https://www.googleapis.com/auth/gmail.modify",
    tokenType: "Bearer",
  };
  const updateMailThread = vi.fn(async () => credentials);
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture({
      google: {
        authorizationUrl: () => "https://example.invalid/authorize",
        exchangeCode: async () => credentials,
        getProfile: vi.fn(),
        listCalendars: vi.fn(),
        syncCalendar: vi.fn(),
        createEvent: vi.fn(),
        updateEvent: vi.fn(),
        deleteEvent: vi.fn(),
        sendMail: vi.fn(),
        updateMailThread,
        downloadMailAttachment: vi.fn(),
      },
    });
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });

  it("lists what was filed, archived, snoozed and drafted today and undoes each one", async () => {
    const { client } = await f.connectAgent(["mail:read", "mail:write"]);
    async function call(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      return (result.structuredContent as { result: unknown }).result;
    }
    // Nothing handled yet: no recap to show.
    expect(await call("get_mail_recap")).toMatchObject({
      counts: { archived: 0, drafted: 0, filed: 0, snoozed: 0 },
      items: [],
    });

    const [account] = await f.db
      .insert(calendarAccounts)
      .values({
        email: "owner@example.test",
        encryptedCredentials: encryptJson(credentials, f.config.encryptionKey),
        label: "Recap",
        mailEnabled: true,
        provider: "google",
        userId: f.owner.id,
      })
      .returning();
    if (!account) throw Error("Missing account");
    const [inbox] = await f.db
      .insert(mailboxes)
      .values({
        accountId: account.id,
        lastSyncedAt: new Date("2026-10-11T14:40:00Z"),
        name: "Inbox",
        provider: "google",
        remoteMailboxId: "INBOX",
        role: "inbox",
        userId: f.owner.id,
      })
      .returning();
    if (!inbox) throw Error("Missing inbox");
    async function thread(key: string, from: string, receivedAt: string) {
      const [row] = await f.db
        .insert(mailThreads)
        .values({
          accountId: account?.id ?? "",
          bodyText: "",
          from: { address: from, name: null },
          provider: "google",
          receivedAt: new Date(receivedAt),
          remoteMailboxIds: ["INBOX"],
          remoteThreadId: key,
          snippet: "",
          subject: key,
          userId: f.owner.id,
        })
        .returning();
      if (!row) throw Error("Missing thread");
      return row;
    }
    const receipt = await thread("Your receipt", "receipts@shop.example", "2026-10-11T09:00:00Z");
    await thread("Yesterday's receipt", "receipts@shop.example", "2026-10-10T09:00:00Z");
    const archived = await thread(
      "Archived by the agent",
      "alex@friend.example",
      "2026-10-11T08:00:00Z",
    );
    const snoozed = await thread(
      "Snoozed by the agent",
      "sam@friend.example",
      "2026-10-11T07:00:00Z",
    );

    await call("update_mail", {
      expectedUpdatedAt: archived.updatedAt.toISOString(),
      id: archived.id,
      mailboxIds: [],
    });
    await call("snooze_mail", { id: snoozed.id, until: "2026-10-12T15:00:00Z" });
    const draft = (await call("create_mail_draft", {
      accountId: account.id,
      body: "Draft body",
      subject: "Drafted by the agent",
      to: [{ address: "alex@friend.example", name: null }],
    })) as { id: string };

    const recap = (await call("get_mail_recap")) as {
      counts: Record<string, number>;
      items: { id: string; kind: string; subject: string; undone: boolean }[];
      since: string;
    };
    // Local midnight in the owner's planning time zone (New York), not UTC.
    expect(recap.since).toBe("2026-10-11T04:00:00.000Z");
    expect(recap.counts).toEqual({ archived: 1, drafted: 1, filed: 1, snoozed: 1 });
    const item = (kind: string) => recap.items.find((entry) => entry.kind === kind);
    expect(item("filed")).toMatchObject({ id: receipt.id, subject: "Your receipt" });
    expect(item("archived")).toMatchObject({ subject: "Archived by the agent", undone: false });
    expect(item("drafted")).toMatchObject({ subject: "Drafted by the agent" });
    expect(await call("get_mail_rule_summary")).toMatchObject({
      checkedAt: "2026-10-11T14:40:00.000Z",
      filedToday: 1,
      handledToday: 4,
    });

    for (const kind of ["filed", "archived", "snoozed", "drafted"]) {
      const entry = item(kind);
      expect(await call("undo_mail_recap_item", { id: entry?.id, kind })).toMatchObject({
        undone: true,
      });
    }
    // Repeating an undo changes nothing.
    await call("undo_mail_recap_item", { id: item("snoozed")?.id, kind: "snoozed" });

    expect(updateMailThread).toHaveBeenLastCalledWith(
      expect.anything(),
      "Archived by the agent",
      expect.objectContaining({ addMailboxIds: ["INBOX"] }),
    );
    expect(
      await f.db.query.mailThreads.findFirst({ where: eq(mailThreads.id, archived.id) }),
    ).toMatchObject({ remoteMailboxIds: ["INBOX"] });
    expect(await f.db.select().from(mailDrafts).where(eq(mailDrafts.id, draft.id))).toEqual([]);
    expect(await call("get_mail_recap")).toMatchObject({
      counts: { archived: 0, drafted: 0, filed: 0, snoozed: 0 },
    });
    expect(await call("get_mail_rule_summary")).toMatchObject({ handledToday: 0 });
    expect(
      ((await call("list_mail", { mailboxRole: "inbox", snoozed: true })) as unknown[]).length,
    ).toBe(0);

    const other = await f.connectAgent(["mail:read", "mail:write"], { ownerId: f.otherOwner.id });
    const foreign = await other.client.callTool({
      name: "undo_mail_recap_item",
      arguments: { id: item("archived")?.id, kind: "archived" },
    });
    expect(foreign.isError).toBe(true);
  });

  it("undoes only what the agent did, leaving later changes by the person in place", async () => {
    const { client } = await f.connectAgent(["mail:read", "mail:write"]);
    async function call(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      return (result.structuredContent as { result: unknown }).result;
    }
    async function refused(name: string, args: Record<string, unknown>) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).toBe(true);
      return JSON.stringify(result.content);
    }
    const [account] = await f.db
      .insert(calendarAccounts)
      .values({
        email: "later@example.test",
        encryptedCredentials: encryptJson(credentials, f.config.encryptionKey),
        label: "Later",
        mailEnabled: true,
        provider: "google",
        userId: f.owner.id,
      })
      .returning();
    if (!account) throw Error("Missing account");
    await f.db.insert(mailboxes).values([
      {
        accountId: account.id,
        name: "Inbox",
        provider: "google",
        remoteMailboxId: "INBOX",
        role: "inbox",
        userId: f.owner.id,
      },
      {
        accountId: account.id,
        name: "Projects",
        provider: "google",
        remoteMailboxId: "Label_1",
        role: "custom",
        userId: f.owner.id,
      },
    ]);
    async function thread(key: string) {
      const [row] = await f.db
        .insert(mailThreads)
        .values({
          accountId: account?.id ?? "",
          bodyText: "",
          from: { address: "pat@friend.example", name: null },
          provider: "google",
          receivedAt: new Date("2026-10-11T08:00:00Z"),
          remoteMailboxIds: ["INBOX"],
          remoteThreadId: key,
          snippet: "",
          subject: key,
          userId: f.owner.id,
        })
        .returning();
      if (!row) throw Error("Missing thread");
      return row;
    }
    /** The person changes the conversation's labels at the provider after the agent's archive. */
    async function personMoves(id: string, remoteMailboxIds: string[]) {
      await f.db
        .update(mailThreads)
        .set({ remoteMailboxIds, updatedAt: new Date("2026-10-11T14:30:00Z") })
        .where(eq(mailThreads.id, id));
    }
    const labeled = await thread("Labeled later");
    const trashed = await thread("Trashed later");
    const resnoozed = await thread("Snoozed twice");
    for (const row of [labeled, trashed])
      await call("update_mail", {
        expectedUpdatedAt: row.updatedAt.toISOString(),
        id: row.id,
        mailboxIds: [],
      });
    await call("snooze_mail", { id: resnoozed.id, until: "2026-10-12T15:00:00Z" });
    await call("snooze_mail", { id: resnoozed.id, until: "2026-10-13T15:00:00Z" });
    const draft = (await call("create_mail_draft", {
      accountId: account.id,
      body: "Draft body",
      subject: "Sent before Undo",
      to: [{ address: "pat@friend.example", name: null }],
    })) as { id: string };

    const recap = (await call("get_mail_recap")) as {
      items: { id: string; kind: string; subject: string }[];
    };
    const item = (subject: string) => {
      const found = recap.items.find((entry) => entry.subject === subject);
      if (!found) throw Error(`Missing ${subject}`);
      return { id: found.id, kind: found.kind };
    };
    // A second snooze of the same conversation moves the agent's item, not adds another.
    expect(recap.items.filter((entry) => entry.subject === "Snoozed twice")).toHaveLength(1);

    // A label the person added after the archive survives Undo; only the inbox comes back.
    await personMoves(labeled.id, ["Label_1"]);
    await call("undo_mail_recap_item", item("Labeled later"));
    expect(
      (await f.db.query.mailThreads.findFirst({ where: eq(mailThreads.id, labeled.id) }))
        ?.remoteMailboxIds,
    ).toEqual(expect.arrayContaining(["Label_1", "INBOX"]));
    expect(updateMailThread).toHaveBeenLastCalledWith(
      expect.anything(),
      "Labeled later",
      expect.objectContaining({ addMailboxIds: ["INBOX"], removeMailboxIds: [] }),
    );

    // A conversation the person trashed since stays in Trash.
    await personMoves(trashed.id, ["TRASH"]);
    expect(await refused("undo_mail_recap_item", item("Trashed later"))).toContain("Trash");
    expect(
      (await f.db.query.mailThreads.findFirst({ where: eq(mailThreads.id, trashed.id) }))
        ?.remoteMailboxIds,
    ).toEqual(["TRASH"]);

    // A snooze the person set after the agent's stays when the agent's is undone.
    const later = new Date("2026-10-20T15:00:00Z");
    await f.db
      .update(mailSnoozes)
      .set({ until: later })
      .where(eq(mailSnoozes.threadId, resnoozed.id));
    expect(await refused("undo_mail_recap_item", item("Snoozed twice"))).toContain("snoozed again");
    expect(
      (await f.db.query.mailSnoozes.findFirst({ where: eq(mailSnoozes.threadId, resnoozed.id) }))
        ?.until,
    ).toEqual(later);

    // An outstanding delivery is protected without claiming it reached the provider.
    const sent = item("Sent before Undo");
    await f.db
      .update(mailDrafts)
      .set({
        sendStatus: "sending",
        sendClaimId: draft.id,
        sendClaimedAt: new Date("2026-10-11T14:34:00Z"),
      })
      .where(eq(mailDrafts.id, draft.id));
    expect(await refused("undo_mail_recap_item", sent)).toContain("Delivery is unconfirmed");

    // A failed Undo must leave both the draft and the recap action intact.
    await f.db
      .update(mailDrafts)
      .set({
        sendStatus: "sent",
        sentAt: new Date("2026-10-11T14:35:00Z"),
        sendClaimId: null,
        sendClaimedAt: null,
      })
      .where(eq(mailDrafts.id, draft.id));
    expect(await refused("undo_mail_recap_item", sent)).toContain("already sent");
    expect(
      await f.db.query.mailDrafts.findFirst({ where: eq(mailDrafts.id, draft.id) }),
    ).toMatchObject({
      sendStatus: "sent",
      body: "Draft body",
    });
  });
});
