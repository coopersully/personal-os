import {
  calendarAccounts,
  calendarEvents,
  calendars,
  mailboxes,
  mailMessages,
  mailThreads,
  users,
} from "@personal-os/database";
import { eq } from "drizzle-orm";
import { createMailBriefService } from "../../apps/api/src/mail/brief-service.js";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";

const own = "owner@example.test";
/** The fixture clock reads 2026-10-11T15:00:00Z, a Sunday. */
const clock = new Date("2026-10-11T15:00:00Z");

describe("Mail briefs", () => {
  let f: WorkspaceFixture;
  let accountId = "";
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
    await f.db.update(users).set({ planningTimezone: "America/Chicago" });
    const [account] = await f.db
      .insert(calendarAccounts)
      .values({
        email: own,
        label: "Briefs",
        mailEnabled: true,
        provider: "google",
        userId: f.owner.id,
      })
      .returning();
    accountId = account?.id ?? "";
    await f.db.insert(mailboxes).values({
      accountId,
      name: "Inbox",
      provider: "google",
      remoteMailboxId: "INBOX",
      role: "inbox",
      userId: f.owner.id,
    });
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });

  let sequence = 0;
  async function thread(
    subject: string,
    bodyText: string,
    options: {
      from?: string;
      attachments?: (typeof mailMessages.$inferInsert)["attachments"];
    } = {},
  ) {
    const from = { address: options.from ?? "rosa@friend.example", name: null };
    const receivedAt = new Date("2026-10-11T14:00:00Z");
    const [row] = await f.db
      .insert(mailThreads)
      .values({
        accountId,
        bodyText,
        from,
        messageCount: 1,
        provider: "google",
        receivedAt,
        remoteMailboxIds: ["INBOX"],
        remoteThreadId: `brief-${++sequence}`,
        snippet: "Snippet",
        subject,
        unread: true,
        userId: f.owner.id,
      })
      .returning();
    if (!row) throw Error("Missing thread");
    const [message] = await f.db
      .insert(mailMessages)
      .values({
        bodyText,
        from,
        receivedAt,
        remoteMessageId: `brief-${sequence}-1`,
        threadId: row.id,
        ...(options.attachments && { attachments: options.attachments }),
      })
      .returning();
    return { id: row.id, messageId: message?.id ?? "" };
  }
  const service = (downloadAttachment?: () => Promise<Uint8Array>) =>
    createMailBriefService({
      db: f.db,
      gateway: downloadAttachment ? { downloadAttachment } : {},
      now: () => clock,
    });
  const brief = (id: string, download?: () => Promise<Uint8Array>) =>
    service(download).getBrief(f.owner.id, id, { calendar: true });

  it("offers the event a plain email names until it is on a calendar", async () => {
    const mail = await thread(
      "Glow pickleball",
      "When: Saturday, October 17 at 7:00 PM\nWhere: 12 Oak St",
    );
    const offered = await brief(mail.id);
    expect(offered).toMatchObject({
      event: {
        location: "12 Oak St",
        onCalendar: false,
        source: "text",
        startsAt: "2026-10-18T00:00:00.000Z",
        title: "Glow pickleball",
      },
      messageId: mail.messageId,
      next: "add_to_calendar",
      summary: null,
    });
    const [calendar] = await f.db
      .insert(calendars)
      .values({
        accountId,
        name: "Home",
        provider: "google",
        remoteCalendarId: "home",
        timezone: "America/Chicago",
        userId: f.owner.id,
      })
      .returning();
    await f.db.insert(calendarEvents).values({
      calendarId: calendar?.id ?? "",
      endsAt: new Date("2026-10-18T01:00:00Z"),
      provider: "google",
      startsAt: new Date("2026-10-18T00:00:00Z"),
      timezone: "America/Chicago",
      title: "Pickleball with Rosa",
      userId: f.owner.id,
    });
    // Another event at that hour that shares only a word is not this one.
    expect(await brief(mail.id)).toMatchObject({ event: { onCalendar: false } });
    await f.db.update(calendarEvents).set({ title: "Pickleball (glow) with Rosa" });
    expect(await brief(mail.id)).toMatchObject({ event: { onCalendar: true }, next: "done" });
  });

  it("leads with a reply when a person asks, and with nothing for the person's own mail", async () => {
    const question = await thread("Friday", "Are you free Friday at 3 PM?");
    expect(await brief(question.id)).toMatchObject({ event: { source: "text" }, next: "reply" });
    const mine = await thread("Friday", "Are you free Friday at 3 PM?", {
      from: own.toUpperCase(),
    });
    expect(await brief(mine.id)).toMatchObject({ event: null, next: "done" });
    const machine = await thread("Rate us", "How did we do?", { from: "no-reply@shop.example" });
    expect(await brief(machine.id)).toMatchObject({ event: null, next: "done" });
  });

  it("reads an attached invitation first and survives one it cannot open", async () => {
    const mail = await thread("Invitation: Standup", "Friday at 3 PM", {
      attachments: [
        {
          contentType: "text/calendar; method=REQUEST",
          filename: "invite.ics",
          id: "a",
          size: 200,
        },
      ],
    });
    const file = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "METHOD:REQUEST",
      "BEGIN:VEVENT",
      "UID:1",
      "SUMMARY:Standup",
      "DTSTART:20261016T160000Z",
      "DTEND:20261016T163000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    expect(await brief(mail.id, async () => Buffer.from(file))).toMatchObject({
      event: { endsAt: "2026-10-16T16:30:00.000Z", source: "invite", title: "Standup" },
      next: "add_to_calendar",
    });
    const wordy = file.replace("SUMMARY:Standup", `SUMMARY:${"Standup ".repeat(100)}`);
    expect((await brief(mail.id, async () => Buffer.from(wordy))).event?.title).toHaveLength(500);
    expect(
      await brief(mail.id, async () => {
        throw Error("offline");
      }),
    ).toMatchObject({ event: { source: "text", startsAt: "2026-10-16T20:00:00.000Z" } });
  });

  it("lets an agent summarize exactly the newest message through MCP", async () => {
    const { client } = await f.connectAgent(["mail:read", "mail:write"]);
    const call = async (name: string, args: Record<string, unknown>) =>
      client.callTool({ name, arguments: args });
    const mail = await thread("Trip", "The bus leaves Friday at 6 PM. Long details follow.");
    const input = { event: null, id: mail.id, messageId: mail.messageId };
    const saved = await call("summarize_mail", { ...input, summary: "The bus leaves Friday." });
    expect(saved.isError, JSON.stringify(saved)).not.toBe(true);
    const read = await call("read_mail", { id: mail.id });
    // The agent said there is nothing to add, which outranks the time in the text.
    expect(read.structuredContent).toMatchObject({
      result: { brief: { event: null, summary: "The bus leaves Friday." } },
    });
    await call("summarize_mail", {
      ...input,
      event: {
        endsAt: null,
        startsAt: "2026-10-16T23:00:00.000Z",
        timezone: "America/Chicago",
        title: "Bus to the lake",
      },
      summary: "The bus leaves Friday at 6 PM.",
    });
    // Without calendar access an agent is not told what is on the calendar.
    expect((await call("read_mail", { id: mail.id })).structuredContent).toMatchObject({
      result: { brief: { event: { onCalendar: null, source: "agent", title: "Bus to the lake" } } },
    });
    const glance = await call("get_mail_glance", {});
    expect(JSON.stringify(glance.structuredContent)).toContain("The bus leaves Friday at 6 PM.");

    await f.db.insert(mailMessages).values({
      bodyText: "Never mind",
      from: { address: "rosa@friend.example", name: null },
      receivedAt: new Date("2026-10-11T14:30:00Z"),
      remoteMessageId: "newer",
      threadId: mail.id,
    });
    expect(await brief(mail.id)).toMatchObject({ opening: "Never mind", summary: null });
    expect((await call("summarize_mail", { ...input, summary: "Old" })).isError).toBe(true);
  });

  it("says a conversation is not found for someone else and empty without messages", async () => {
    const mail = await thread("Empty", "x");
    await expect(
      service().getBrief(crypto.randomUUID(), mail.id, { calendar: true }),
    ).rejects.toMatchObject({ code: "not_found" });
    await f.db.delete(mailMessages).where(eq(mailMessages.threadId, mail.id));
    expect(await brief(mail.id)).toMatchObject({ messageId: null, next: "done", opening: "" });
  });
});
