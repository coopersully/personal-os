import {
  auditEvents,
  calendarAccounts,
  calendarAgentEvents,
  calendarEvents,
  calendars,
  domainProfiles,
  mailMessages,
  mailThreads,
  workspaceChatMessages,
} from "@personal-os/database";
import {
  type AddCalendarEventFromMailResult,
  calendarHostScopes,
  coordinatorHostScopes,
} from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
import * as chat from "../../apps/api/src/workspace-chat.js";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";
import { connectHumanFinanceClient } from "./human-finance.js";

const hourly = {
  hostSurface: "codex_desktop",
  hostAutomationId: "calendar-hourly",
  trigger: {
    type: "recurring",
    recurrence: { type: "interval", everyMinutes: 60, timeZone: "UTC" },
  },
  nextExpectedAt: "2026-10-11T16:00:00Z",
} as const;

describe("Calendar agent", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });

  async function mailMessage(subject: string, body: string) {
    const from = { address: "host@example.com", name: "Host" };
    const receivedAt = new Date("2026-10-11T14:00:00Z");
    const [account] = await f.db
      .insert(calendarAccounts)
      .values({ userId: f.owner.id, provider: "google", label: subject, mailEnabled: true })
      .returning();
    const [thread] = await f.db
      .insert(mailThreads)
      .values({
        accountId: account!.id,
        userId: f.owner.id,
        provider: "google",
        remoteThreadId: `thread-${subject}`,
        subject,
        snippet: body,
        bodyText: body,
        from,
        to: [],
        receivedAt,
      })
      .returning();
    const [message] = await f.db
      .insert(mailMessages)
      .values({
        threadId: thread!.id,
        remoteMessageId: subject,
        bodyText: body,
        from,
        to: [],
        receivedAt,
      })
      .returning();
    return message!;
  }

  async function connect(scopes = [...calendarHostScopes]) {
    const agent = await f.connectAgent(scopes);
    async function call<T>(name: string, args: Record<string, unknown> = {}) {
      const result = await agent.client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      return (result.structuredContent as { result: T }).result;
    }
    async function refuse(name: string, args: Record<string, unknown>) {
      const result = await agent.client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result)).toBe(true);
      return JSON.stringify(result.structuredContent ?? result.content);
    }
    return { ...agent, call, refuse };
  }

  it("registers on its exact grant, loads its hourly pack and answers its channel", async () => {
    const agent = await connect([...calendarHostScopes].reverse());
    const tools = (await agent.client.listTools()).tools.map((tool) => tool.name);
    for (const name of [
      "register_workspace_agent",
      "load_workspace_instructions",
      "process_workspace_chat",
      "add_calendar_event_from_mail",
      "surface_calendar_conflict",
      "list_calendar_agent_events",
      "undo_calendar_agent_event",
      "preview_calendar_commitment",
      "list_mail",
      "read_mail",
    ])
      expect(tools).toContain(name);
    // Calendar reads Mail and Tasks but holds no tool that writes them.
    for (const name of ["update_mail", "create_task", "complete_task", "create_reminder"])
      expect(tools).not.toContain(name);

    const { schedule, bootstrap } = await agent.call<{
      schedule: { id: string; version: number; effectiveScopes: string[]; label: string };
      bootstrap: string;
    }>("register_workspace_agent", { workspace: "calendar", ...hourly });
    expect(schedule.label).toBe("Calendar agent");
    expect([...schedule.effectiveScopes].sort()).toEqual([...calendarHostScopes].sort());
    expect(bootstrap).toContain("load_workspace_instructions with workspace calendar");
    expect(bootstrap).toContain(schedule.id);
    // Registering again with the same automation returns the same registration.
    expect(
      (
        await agent.call<{ schedule: { id: string } }>("register_workspace_agent", {
          workspace: "calendar",
          ...hourly,
        })
      ).schedule.id,
    ).toBe(schedule.id);
    // Mail cadence rules do not apply: Calendar is hourly.
    await agent.refuse("register_workspace_agent", {
      workspace: "calendar",
      ...hourly,
      hostAutomationId: "other",
      trigger: {
        type: "recurring",
        recurrence: { type: "interval", everyMinutes: 30, timeZone: "UTC" },
      },
    });

    const human = await connectHumanFinanceClient(f);
    expect((await human.getTodaySetup()).agents.calendar).toBe(true);
    expect((await human.getCalendarAgentSetup()).schedules.map((s) => s.id)).toContain(schedule.id);

    const loaded = await agent.call<{ instructions: string; version: number }>(
      "load_workspace_instructions",
      {
        workspace: "calendar",
        scheduleId: schedule.id,
        expectedVersion: schedule.version,
        nextExpectedAt: "2026-10-11T17:00:00Z",
      },
    );
    expect(loaded.version).toBe(2);
    expect(loaded.instructions).toContain(
      JSON.stringify({ scheduleId: schedule.id, expectedVersion: schedule.version }),
    );
    expect(loaded.instructions).toContain("Never pick a time yourself");
    expect(loaded.instructions).toContain("add_calendar_event_from_mail");
    expect(loaded.instructions).toContain("surface_calendar_conflict");
    expect(loaded.instructions).toContain("Never send, accept, decline or answer an invitation");

    // A broader grant is not the Calendar agent, and neither is a Mail or coordinator grant.
    const broader = await f.connectAgent([...calendarHostScopes, "mail:write"]);
    await expect(broader.api.registerCalendarAgent(hourly)).rejects.toMatchObject({ status: 403 });
    const coordinator = await f.connectAgent([...coordinatorHostScopes]);
    await expect(
      coordinator.api.loadCalendarAgentInstructions({
        scheduleId: schedule.id,
        expectedVersion: schedule.version,
      }),
    ).rejects.toMatchObject({ status: 403 });

    // The person writes in the Calendar channel; the agent claims it once and answers as calendar.
    const messageId = crypto.randomUUID();
    await human.sendCalendarChat(messageId, "Did you add the dinner?");
    const turn = {
      workspace: "calendar",
      scheduleId: schedule.id,
      expectedVersion: schedule.version,
    };
    const pending = await agent.call<{ pending: { id: string; deliveryId: string }[] }>(
      "process_workspace_chat",
      turn,
    );
    expect(pending.pending.map((m) => m.id)).toEqual([messageId]);
    expect(
      (await agent.call<{ pending: unknown[] }>("process_workspace_chat", turn)).pending,
    ).toEqual([]);
    const answered = await agent.call<{ reply: { author: string; answeredBy: string } }>(
      "process_workspace_chat",
      {
        ...turn,
        reply: { deliveryId: pending.pending[0]!.deliveryId, messageId, text: "Not yet." },
      },
    );
    expect(answered.reply).toMatchObject({
      author: "calendar",
      answeredBy: "Calendar agent on Codex",
    });
    // A Calendar host never reaches the Mail channel.
    await agent.refuse("process_workspace_chat", { ...turn, workspace: "mail" });
    const history = await human.getCalendarChat();
    expect(history.messages.map((m) => [m.authorKind, m.text])).toEqual([
      ["person", "Did you add the dinner?"],
      ["agent", "Not yet."],
    ]);
    expect(
      await f.db
        .select()
        .from(workspaceChatMessages)
        .where(
          and(
            eq(workspaceChatMessages.userId, f.owner.id),
            eq(workspaceChatMessages.workspace, "mail"),
          ),
        ),
    ).toEqual([]);
  });

  it("adds an event only from an agreed time in Mail, once per message, with Undo", async () => {
    const agent = await connect();
    const { schedule } = await agent.api.registerCalendarAgent({
      ...hourly,
      hostAutomationId: "calendar-mail",
    });
    const host = { scheduleId: schedule.id, expectedVersion: schedule.version };
    const human = await connectHumanFinanceClient(f);
    const calendar = await human.createCalendar({ name: "Personal", color: null, timezone: "UTC" });
    const message = await mailMessage(
      "Dinner",
      "Booked: table for two, Tue Oct 13, 2026 from 19:00 to 21:00 UTC.",
    );
    const input = {
      host,
      mailMessageId: message.id,
      evidence: { kind: "booking" as const, summary: "Table booked for 7pm on Tuesday." },
      event: {
        calendarId: calendar.id,
        title: "Dinner",
        notes: "Private text copied from Mail",
        startsAt: "2026-10-13T19:00:00Z",
        endsAt: "2026-10-13T21:00:00Z",
        timezone: "UTC",
      },
    };

    // A proposal still being discussed is not an agreed time; only booking-like evidence is accepted.
    await agent.refuse("add_calendar_event_from_mail", {
      ...input,
      evidence: { kind: "other", summary: "They suggested 7pm." },
    });
    // Invitations and attendees are not part of the contract, so nothing reaches anyone else.
    await agent.refuse("add_calendar_event_from_mail", {
      ...input,
      event: { ...input.event, attendees: [{ email: "guest@example.com" }] },
    });

    const preferences = {
      afterBufferMinutes: 0,
      beforeBufferMinutes: 0,
      automaticEventCreation: true,
      automaticEventEvidence: ["booking"],
      busyBlockPrivacy: "busy",
      defaultCalendarId: calendar.id,
      defaultTimezone: "UTC",
    };
    const sourceContexts = [
      {
        sourceId: calendar.id,
        sourceLabel: "Personal",
        purpose: "Private appointments",
        notes: null,
      },
    ];
    const profile = and(
      eq(domainProfiles.userId, f.owner.id),
      eq(domainProfiles.domain, "calendar"),
    );
    const configure = (values: Partial<typeof domainProfiles.$inferInsert>) =>
      f.db.update(domainProfiles).set(values).where(profile);
    const refuse = () => agent.refuse("add_calendar_event_from_mail", input);
    const additions = () =>
      f.db
        .select({ id: auditEvents.id })
        .from(auditEvents)
        .where(
          and(eq(auditEvents.userId, f.owner.id), eq(auditEvents.action, "calendar_event.created")),
        );
    const before = (await additions()).length;
    const noWrite = async () => {
      expect(await additions()).toHaveLength(before);
      expect(
        await f.db
          .select({ id: calendarEvents.id })
          .from(calendarEvents)
          .where(eq(calendarEvents.calendarId, calendar.id)),
      ).toEqual([]);
      expect(
        await f.db
          .select({ id: calendarAgentEvents.id })
          .from(calendarAgentEvents)
          .where(eq(calendarAgentEvents.mailMessageId, message.id)),
      ).toEqual([]);
    };
    await refuse();
    await f.db.insert(domainProfiles).values({
      userId: f.owner.id,
      domain: "calendar",
      objective: "Keep my calendar honest",
      summary: "Calendar setup",
      instructions: [],
      status: "draft",
      preferences,
      sourceContexts,
    });
    await refuse();
    await configure({ status: "active", preferences: {} });
    await refuse();
    await configure({ preferences, sourceContexts: [] });
    await refuse();
    await configure({ preferences, sourceContexts: [...sourceContexts, ...sourceContexts] });
    await refuse();
    await configure({
      preferences: { ...preferences, automaticEventEvidence: ["ticket"] },
      sourceContexts,
    });
    expect(await refuse()).toContain("this kind of message");
    await configure({ preferences });
    for (const invalid of [
      { timezone: "Unknown/City" },
      { startsAt: "2026-10-13T19:00:00" },
      { endsAt: input.event.startsAt },
    ]) {
      await agent.refuse("add_calendar_event_from_mail", {
        ...input,
        event: { ...input.event, ...invalid },
      });
    }
    const other = await human.createCalendar({ name: "Other", color: null, timezone: "UTC" });
    await agent.refuse("add_calendar_event_from_mail", {
      ...input,
      event: { ...input.event, calendarId: other.id },
    });
    const destination = eq(calendars.id, calendar.id);
    await f.db.update(calendars).set({ isWritable: false }).where(destination);
    await refuse();
    await f.db
      .update(calendars)
      .set({ isWritable: true, provider: "google", remoteCalendarId: "remote" })
      .where(destination);
    await refuse();
    await f.db
      .update(calendars)
      .set({ provider: "local", remoteCalendarId: null })
      .where(destination);
    await f.db
      .update(calendarAccounts)
      .set({ calendarEnabled: false })
      .where(eq(calendarAccounts.id, calendar.accountId));
    await refuse();
    await f.db
      .update(calendarAccounts)
      .set({ calendarEnabled: true })
      .where(eq(calendarAccounts.id, calendar.accountId));
    const [thread] = await f.db
      .select({ accountId: mailThreads.accountId })
      .from(mailThreads)
      .where(eq(mailThreads.id, message.threadId));
    if (!thread) throw Error("Missing Mail fixture");
    await f.db
      .update(calendarAccounts)
      .set({ mailEnabled: false })
      .where(eq(calendarAccounts.id, thread.accountId));
    await refuse();
    await f.db
      .update(calendarAccounts)
      .set({ mailEnabled: true, syncStatus: "error" })
      .where(eq(calendarAccounts.id, thread.accountId));
    await refuse();
    await f.db
      .update(calendarAccounts)
      .set({ syncStatus: "idle" })
      .where(eq(calendarAccounts.id, thread.accountId));
    const mailThread = eq(mailThreads.id, message.threadId);
    await f.db.update(mailThreads).set({ deletedAt: new Date() }).where(mailThread);
    await refuse();
    await f.db.update(mailThreads).set({ deletedAt: null, provider: "imap" }).where(mailThread);
    await refuse();
    await f.db.update(mailThreads).set({ provider: "google" }).where(mailThread);
    await noWrite();

    // Force the last step to fail. The event, audit and Undo must roll back together.
    const original = chat.workspaceChat;
    const failPost = vi.fn(async (): Promise<never> => {
      throw Error("Calendar post unavailable");
    });
    const spy = vi.spyOn(chat, "workspaceChat").mockImplementationOnce((...args) => ({
      ...original(...args),
      post: failPost,
    }));
    try {
      await refuse();
      expect(failPost).toHaveBeenCalledOnce();
      await noWrite();
    } finally {
      spy.mockRestore();
    }

    // Distinct registrations do not share a host row lock.
    const { schedule: second } = await agent.api.registerCalendarAgent({
      ...hourly,
      hostAutomationId: "calendar-mail-retry",
    });
    const add = (registration: typeof host) =>
      agent.call<AddCalendarEventFromMailResult>("add_calendar_event_from_mail", {
        ...input,
        host: registration,
      });
    const attempts = await Promise.all([
      add(host),
      add({ scheduleId: second.id, expectedVersion: second.version }),
    ]);
    expect(attempts.map((result) => result.outcome).sort()).toEqual(["added", "replayed"]);
    expect(attempts[0].eventId).toBe(attempts[1].eventId);
    const added = attempts.find((result) => result.outcome === "added");
    if (!added?.record) throw Error("Missing Calendar addition");
    expect(added.outcome).toBe("added");
    expect(await additions()).toHaveLength(before + 1);
    expect(added.record).toMatchObject({
      status: "added",
      mailMessageId: message.id,
      addedBy: "Calendar agent on Codex",
    });
    const event = await human.getEvent(added.eventId);
    expect(event).toMatchObject({
      title: "Dinner",
      visibility: "private",
      provider: "local",
      attendees: [],
      notes: null,
      recurrence: [],
      conferenceUrl: null,
    });
    expect(added.record.evidence).toEqual(input.evidence);

    // A retry is the same record; a different event from the same message is refused.
    expect(
      await agent.call<{ outcome: string; eventId: string }>("add_calendar_event_from_mail", input),
    ).toMatchObject({ outcome: "replayed", eventId: added.eventId });
    expect(
      await agent.refuse("add_calendar_event_from_mail", {
        ...input,
        event: { ...input.event, startsAt: "2026-10-13T20:00:00Z" },
      }),
    ).toContain("One message gives one event");

    // The person sees it in the Calendar channel and in the added list, and can undo it.
    const posts = (await human.getCalendarChat()).messages.filter((m) => m.authorKind === "agent");
    expect(
      posts.filter((m) => m.recordRefs.some((ref) => ref.id === added.record?.id)),
    ).toHaveLength(1);
    expect(posts.at(-1)).toMatchObject({
      author: "calendar",
      recordRefs: [{ kind: "calendar_agent_event", id: added.record.id }],
    });
    expect(posts.at(-1)?.text).toContain("Added “Dinner”");
    const listed = await agent.call<{ events: { id: string }[] }>("list_calendar_agent_events");
    expect(listed.events.map((e) => e.id)).toContain(added.record.id);
    const undone = await human.undoCalendarAgentEvent(added.record.id);
    expect(undone.event).toMatchObject({ status: "undone" });
    await expect(human.getEvent(added.eventId)).rejects.toMatchObject({ status: 404 });
    // Undo is safe to repeat, and the message still gives no second event.
    expect((await human.undoCalendarAgentEvent(added.record.id)).event.status).toBe("undone");
    expect(
      await agent.call<{ outcome: string; record: { status: string } }>(
        "add_calendar_event_from_mail",
        input,
      ),
    ).toMatchObject({ outcome: "replayed", record: { status: "undone" } });
    await expect(human.getEvent(added.eventId)).rejects.toMatchObject({ status: 404 });

    // A forward has a new message ID. Two hosts see the same booking at different offsets.
    const booking = "Show booked for Tue Oct 13, 2026 from 19:00 to 21:00 UTC.";
    const originalMessage = await mailMessage("Show", booking);
    const forwarded = await mailMessage("Fwd: Show", booking);
    const show = {
      ...input,
      mailMessageId: originalMessage.id,
      evidence: { kind: "booking", summary: booking },
      event: { ...input.event, title: "Show" },
    };
    const race = await Promise.all([
      agent.call<AddCalendarEventFromMailResult>("add_calendar_event_from_mail", show),
      agent.call<AddCalendarEventFromMailResult>("add_calendar_event_from_mail", {
        ...show,
        host: { scheduleId: second.id, expectedVersion: second.version },
        mailMessageId: forwarded.id,
        event: {
          ...show.event,
          startsAt: "2026-10-13T15:00:00-04:00",
          endsAt: "2026-10-13T17:00:00-04:00",
        },
      }),
    ]);
    expect(race.map((result) => result.outcome).sort()).toEqual(["added", "already_on_calendar"]);
    expect(race[0].eventId).toBe(race[1].eventId);
    expect(await additions()).toHaveLength(before + 2);
    const [receipt] = await f.db
      .select({ id: calendarAgentEvents.id })
      .from(calendarAgentEvents)
      .where(eq(calendarAgentEvents.eventId, race[0].eventId));
    if (!receipt) throw Error("Missing Show receipt");
    expect(race.flatMap((result) => result.record?.id ?? [])).toEqual([receipt.id]);
    expect((await human.undoCalendarAgentEvent(receipt.id)).event.status).toBe("undone");
    await expect(human.getEvent(race[0].eventId)).rejects.toMatchObject({ status: 404 });

    // Another owner's message is not evidence.
    const otherMessage = await mailMessage("Flight", "Your flight departs 9am.");
    await f.db
      .update(mailThreads)
      .set({ userId: f.otherOwner.id })
      .where(eq(mailThreads.id, otherMessage.threadId));
    await agent.refuse("add_calendar_event_from_mail", {
      ...input,
      mailMessageId: otherMessage.id,
    });

    // The person can switch automatic events off in their Calendar setup.
    const concert = await mailMessage("Concert", "Your tickets: Sat 8pm.");
    await configure({ preferences: { ...preferences, automaticEventCreation: false } });
    expect(
      await agent.refuse("add_calendar_event_from_mail", {
        ...input,
        mailMessageId: concert.id,
        evidence: { kind: "ticket", summary: "Tickets for Saturday 8pm." },
      }),
    ).toContain("not to add events by itself");
    await configure({ preferences: { ...preferences, automaticEventEvidence: ["ticket"] } });

    // Without a live registration nothing is written.
    const human2 = await connectHumanFinanceClient(f);
    await human2.cancelCalendarAgent(schedule.id, schedule.version);
    await agent.refuse("add_calendar_event_from_mail", {
      ...input,
      mailMessageId: concert.id,
      evidence: { kind: "ticket", summary: "Tickets for Saturday 8pm." },
    });
    expect(
      await f.db
        .select({ id: calendarAgentEvents.id })
        .from(calendarAgentEvents)
        .where(eq(calendarAgentEvents.mailMessageId, concert.id)),
    ).toEqual([]);
    await f.db.delete(domainProfiles).where(profile);
  });

  it("changes Calendar only through its own tools on its exact grant", async () => {
    const agent = await connect();
    const human = await connectHumanFinanceClient(f);
    const calendar = await human.createCalendar({ name: "Errands", color: null, timezone: "UTC" });
    const event = await human.createEvent({
      calendarId: calendar.id,
      title: "Pick up dry cleaning",
      startsAt: "2026-10-15T14:00:00Z",
      endsAt: "2026-10-15T14:30:00Z",
      timezone: "UTC",
    } as never);
    const forbidden = { status: 403 };
    await expect(
      agent.api.createEvent({
        calendarId: calendar.id,
        title: "Sneaky",
        startsAt: "2026-10-16T14:00:00Z",
        endsAt: "2026-10-16T15:00:00Z",
        timezone: "UTC",
      } as never),
    ).rejects.toMatchObject(forbidden);
    await expect(
      agent.api.updateEvent(event.id, { title: "Moved" } as never),
    ).rejects.toMatchObject(forbidden);
    await expect(agent.api.deleteEvent(event.id)).rejects.toMatchObject(forbidden);
    await expect(
      agent.api.createCalendar({ name: "Agent", color: null, timezone: "UTC" }),
    ).rejects.toMatchObject(forbidden);
    const tools = (await agent.client.listTools()).tools.map((tool) => tool.name);
    for (const name of ["create_event", "update_event", "delete_event", "create_calendar"])
      expect(tools).not.toContain(name);
    expect(tools).toContain("preview_calendar_commitment");
  });

  it("asks about each clash once as a yes/no, and a yes moves only the person's own event", async () => {
    const agent = await connect();
    const { schedule } = await agent.api.registerCalendarAgent({
      ...hourly,
      hostAutomationId: "calendar-clash",
    });
    const host = { scheduleId: schedule.id, expectedVersion: schedule.version };
    const human = await connectHumanFinanceClient(f);
    const calendar = await human.createCalendar({ name: "Work", color: null, timezone: "UTC" });
    const dentist = await human.createEvent({
      calendarId: calendar.id,
      title: "Dentist",
      startsAt: "2026-10-14T14:00:00Z",
      endsAt: "2026-10-14T15:00:00Z",
      timezone: "UTC",
    } as never);
    const call = await human.createEvent({
      calendarId: calendar.id,
      title: "Call",
      startsAt: "2026-10-14T14:30:00Z",
      endsAt: "2026-10-14T15:00:00Z",
      timezone: "UTC",
    } as never);
    const clash: { kind: "calendar_event"; id: string }[] = [
      { kind: "calendar_event", id: dentist.id },
      { kind: "calendar_event", id: call.id },
    ];
    const asked = await agent.call<{
      outcome: string;
      messageId: string;
      proposalId: string | null;
    }>("surface_calendar_conflict", {
      host,
      id: crypto.randomUUID(),
      reason: "Dentist overlaps your 2:30 call.",
      clash,
      move: {
        eventId: call.id,
        expectedUpdatedAt: call.updatedAt,
        scheduledAt: "2026-10-14T15:00:00Z",
      },
    });
    expect(asked.outcome).toBe("asked");
    expect(asked.proposalId).not.toBeNull();
    // The same clash, in any order, is asked once.
    const again = await agent.call<{ outcome: string; messageId: string }>(
      "surface_calendar_conflict",
      { host, id: crypto.randomUUID(), reason: "Still overlapping.", clash: [...clash].reverse() },
    );
    expect(again).toMatchObject({ outcome: "already_asked", messageId: asked.messageId });

    // It is a yes/no in the stack, and in the channel with links to what clashes.
    const decisions = await human.listScheduleProposals("calendar");
    expect(decisions).toEqual([
      expect.objectContaining({ id: asked.proposalId, reason: "Dentist overlaps your 2:30 call." }),
    ]);
    const post = (await human.getCalendarChat()).messages.find((m) => m.id === asked.messageId);
    expect(post?.text).toContain("Move “Call”");
    expect(post?.recordRefs).toEqual([
      ...clash,
      { kind: "schedule_proposal", id: asked.proposalId },
    ]);
    await human.answerScheduleProposal("calendar", asked.proposalId!, "accept");
    expect((await human.getEvent(call.id)).startsAt).toBe("2026-10-14T15:00:00.000Z");

    // A clash with a task is asked in the channel without a move. Another owner's item is refused.
    const task = await human.createTask({
      title: "Write report",
      scheduledAt: "2026-10-14T14:00:00Z",
    } as never);
    const taskClash = await agent.call<{ outcome: string; proposalId: string | null }>(
      "surface_calendar_conflict",
      {
        host,
        id: crypto.randomUUID(),
        reason: "Your report is due during the dentist.",
        clash: [
          { kind: "calendar_event", id: dentist.id },
          { kind: "task", id: task.id },
        ],
      },
    );
    expect(taskClash).toMatchObject({ outcome: "asked", proposalId: null });
    const theirs = await f.connectAgent(["tasks:read", "tasks:write"], {
      ownerId: f.otherOwner.id,
    });
    const foreign = await theirs.api.createTask({
      title: "Theirs",
      idempotencyKey: crypto.randomUUID(),
    } as never);
    await agent.refuse("surface_calendar_conflict", {
      host,
      id: crypto.randomUUID(),
      reason: "Clash.",
      clash: [
        { kind: "calendar_event", id: dentist.id },
        { kind: "task", id: foreign.id },
      ],
    });
    // A Mail grant cannot raise Calendar clashes.
    const mail = await f.connectAgent(["mail:read", "mail:write"]);
    await expect(
      mail.api.surfaceCalendarConflict({
        host,
        id: crypto.randomUUID(),
        reason: "Clash.",
        clash,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
