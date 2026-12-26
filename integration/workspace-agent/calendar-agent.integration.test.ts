import { createHash } from "node:crypto";
import {
  applyScheduleDecision,
  composeWorkspaceDecisions,
  undoScheduleDecision,
} from "@personal-os/api-client/decisions";
import {
  accessTokens,
  auditEvents,
  calendarAccounts,
  calendarAgentEvents,
  calendarEvents,
  calendars,
  domainProfiles,
  mailCalendarCommitmentIntakes,
  mailMessages,
  mailThreads,
  workspaceChatMessages,
  workspaceDecisionDeferrals,
  workspaceScheduleProposals,
} from "@personal-os/database";
import {
  type AddCalendarEventFromMailResult,
  calendarAttachmentProjectionOverflow,
  calendarHostScopes,
  coordinatorHostScopes,
} from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import * as chat from "../../apps/api/src/agents/workspace-chat.js";
import { recordMailCalendarCommitmentIntakes } from "../../apps/api/src/mail/calendar-intake.js";
import { encryptJson } from "../../apps/api/src/security.js";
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
  const credentials = {
    accessToken: "fixture",
    refreshToken: "fixture",
    expiresAt: "2099-01-01T00:00:00Z",
    scope: "https://www.googleapis.com/auth/calendar",
    tokenType: "Bearer",
  };
  const google = {
    authorizationUrl: () => "",
    exchangeCode: async () => credentials,
    getProfile: vi.fn(),
    listCalendars: vi.fn(),
    syncCalendar: vi.fn(),
    createEvent: vi.fn(),
    updateEvent: vi.fn(),
    deleteEvent: vi.fn(),
  };
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture({ google });
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });

  async function mailMessage(subject: string, body: string) {
    const from = { address: "host@example.com", name: "Host" };
    const receivedAt = new Date("2026-10-11T14:00:00Z");
    const [account] = await f.db
      .insert(calendarAccounts)
      .values({
        userId: f.owner.id,
        provider: "google",
        label: subject,
        mailEnabled: true,
        calendarEnabled: false,
      })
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
    // A schedule keeps the cadence it was registered with.
    await agent.refuse("register_workspace_agent", {
      workspace: "calendar",
      ...hourly,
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
    expect(loaded.version).toBe(6);
    expect(loaded.instructions).toContain(
      JSON.stringify({ scheduleId: schedule.id, expectedVersion: schedule.version }),
    );
    expect(loaded.instructions).toContain("Never pick a time yourself");
    expect(loaded.instructions).toContain("add_calendar_event_from_mail");
    expect(loaded.instructions).toContain("surface_calendar_conflict");
    expect(loaded.instructions).toContain("Never send, accept, decline or answer an invitation");

    // Another connection never loads this schedule, whatever else it holds.
    const broader = await f.connectAgent([...calendarHostScopes, "mail:write"]);
    await expect(
      broader.api.loadCalendarAgentInstructions({
        scheduleId: schedule.id,
        expectedVersion: schedule.version,
        nextExpectedAt: "2026-10-11T17:00:00Z",
      }),
    ).rejects.toMatchObject({ status: 404 });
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
    // A Mail booking is an obstacle, even on a private local calendar with no guests.
    const [draft] = await f.db
      .insert(calendarEvents)
      .values({
        userId: f.owner.id,
        calendarId: calendar.id,
        title: "Flexible draft",
        provider: "local",
        visibility: "private",
        startsAt: new Date(event.startsAt),
        endsAt: new Date(event.endsAt),
        timezone: event.timezone,
      })
      .returning();
    if (!draft) throw Error("Missing flexible draft");
    const move = (eventId: string, expectedUpdatedAt: string, scheduledAt: string) => ({
      host,
      id: crypto.randomUUID(),
      reason: "Dinner overlaps draft.",
      clash: [event.id, draft.id].map((id) => ({ kind: "calendar_event", id })),
      move: { eventId, expectedUpdatedAt, scheduledAt },
    });
    const free = "2026-10-13T21:00:00Z";
    expect(
      await agent.refuse("surface_calendar_conflict", move(event.id, event.updatedAt, free)),
    ).toContain("Keep the Mail booking");
    expect(
      await agent.refuse(
        "surface_calendar_conflict",
        move(draft.id, draft.updatedAt.toISOString(), "2026-10-13T20:00:00Z"),
      ),
    ).toContain("Check calendar availability");
    const repair = await agent.call<{ proposalId: string }>(
      "surface_calendar_conflict",
      move(draft.id, draft.updatedAt.toISOString(), free),
    );
    await human.answerScheduleProposal("calendar", repair.proposalId, "accept");
    expect((await human.getEvent(draft.id)).startsAt).toBe(new Date(free).toISOString());
    expect((await human.getEvent(event.id)).startsAt).toBe(event.startsAt);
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
    const forwardedShow = {
      ...show,
      host: { scheduleId: second.id, expectedVersion: second.version },
      mailMessageId: forwarded.id,
      event: {
        ...show.event,
        startsAt: "2026-10-13T15:00:00-04:00",
        endsAt: "2026-10-13T17:00:00-04:00",
      },
    };
    const race = await Promise.all([
      agent.call<AddCalendarEventFromMailResult>("add_calendar_event_from_mail", show),
      agent.call<AddCalendarEventFromMailResult>("add_calendar_event_from_mail", forwardedShow),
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

    // Either host could lose the result. Retrying the losing message must honor Undo too.
    const [winner, loser] =
      race[0].outcome === "added" ? [show, forwardedShow] : [forwardedShow, show];
    expect(await agent.call("add_calendar_event_from_mail", winner)).toMatchObject({
      outcome: "replayed",
      eventId: race[0].eventId,
      record: { id: receipt.id, status: "undone" },
    });
    const conflict = await agent.refuse("add_calendar_event_from_mail", loser);
    expect(conflict).toContain("matching addition was undone");
    expect(conflict).not.toContain(winner.mailMessageId);
    expect(conflict).not.toContain(receipt.id);
    expect(await additions()).toHaveLength(before + 2);
    expect(
      await f.db
        .select({ deletedAt: calendarEvents.deletedAt })
        .from(calendarEvents)
        .where(and(eq(calendarEvents.calendarId, calendar.id), eq(calendarEvents.title, "Show"))),
    ).toEqual([{ deletedAt: expect.any(Date) }]);

    const addPrivate = async (title: string) => {
      const source = await mailMessage(title, booking);
      const added = await agent.call<AddCalendarEventFromMailResult>(
        "add_calendar_event_from_mail",
        {
          ...show,
          mailMessageId: source.id,
          event: { ...show.event, title },
        },
      );
      if (!added.record) throw Error("Missing private event receipt");
      return { id: added.record.id, eventId: added.eventId };
    };
    const edited = await addPrivate("Edited show");
    await human.updateEvent(edited.eventId, { notes: "Keep my edit" });
    await expect(human.undoCalendarAgentEvent(edited.id)).rejects.toMatchObject({ status: 409 });
    expect((await human.getEvent(edited.eventId)).notes).toBe("Keep my edit");

    // The losing message also stays suppressed if the owner changes or deletes the winner.
    const copy = await mailMessage("Fwd: Edited show", booking);
    const retryCopy = {
      ...show,
      mailMessageId: copy.id,
      event: { ...show.event, title: "Edited show" },
    };
    expect(await agent.call("add_calendar_event_from_mail", retryCopy)).toMatchObject({
      outcome: "already_on_calendar",
      eventId: edited.eventId,
    });
    const noRecreation = async () => {
      const error = await agent.refuse("add_calendar_event_from_mail", retryCopy);
      expect(error).toContain("matching addition changed or was removed");
      expect(error).not.toContain(edited.id);
      expect(error).not.toContain(edited.eventId);
      expect(await additions()).toHaveLength(before + 3);
    };
    await human.updateEvent(edited.eventId, {
      title: "Rescheduled show",
      startsAt: "2026-10-13T20:00:00Z",
    });
    await noRecreation();
    // A later destination change cannot erase the original creation audit.
    await f.db
      .update(calendarEvents)
      .set({ calendarId: other.id })
      .where(eq(calendarEvents.id, edited.eventId));
    await noRecreation();
    await human.deleteEvent(edited.eventId);
    await noRecreation();
    await expect(human.getEvent(edited.eventId)).rejects.toMatchObject({ status: 404 });

    const legacy = await addPrivate("Older booking");
    await f.db
      .update(calendarAgentEvents)
      .set({ createdAt: new Date("2025-10-01T00:00:00Z") })
      .where(eq(calendarAgentEvents.id, legacy.id));
    await expect(human.undoCalendarAgentEvent(legacy.id)).rejects.toMatchObject({ status: 409 });
    expect((await human.getEvent(legacy.eventId)).title).toBe("Older booking");

    // Even the agent's Undo tool must leave a newly published busy block and source intact.
    const linked = await addPrivate("Published show");
    await f.db
      .update(calendarAccounts)
      .set({
        encryptedCredentials: encryptJson(credentials, f.config.encryptionKey),
        calendarEnabled: true,
      })
      .where(eq(calendarAccounts.id, thread.accountId));
    const [remote] = await f.db
      .insert(calendars)
      .values({
        accountId: thread.accountId,
        userId: f.owner.id,
        provider: "google",
        remoteCalendarId: "google-calendar",
        name: "Shared",
        timezone: "UTC",
      })
      .returning();
    if (!remote) throw Error("Missing provider fixture");
    const [block] = await f.db
      .insert(calendarEvents)
      .values({
        userId: f.owner.id,
        calendarId: remote.id,
        provider: "google",
        remoteEventId: "published-busy",
        blockSourceEventId: linked.eventId,
        blockMode: "busy",
        title: "Busy",
        startsAt: new Date(show.event.startsAt),
        endsAt: new Date(show.event.endsAt),
        timezone: "UTC",
      })
      .returning();
    if (!block) throw Error("Missing busy block");
    expect(await agent.refuse("undo_calendar_agent_event", { id: linked.id })).toContain(
      "Review the event in Calendar",
    );
    expect((await human.getEvent(linked.eventId)).title).toBe("Published show");
    expect((await human.getEvent(block.id)).title).toBe("Busy");
    expect(google.createEvent).not.toHaveBeenCalled();
    expect(google.updateEvent).not.toHaveBeenCalled();
    expect(google.deleteEvent).not.toHaveBeenCalled();
    // Leave no synthetic provider calendar in the shared availability fixture.
    await f.db.delete(calendars).where(eq(calendars.id, remote.id));
    await f.db
      .update(calendarAccounts)
      .set({ calendarEnabled: false, encryptedCredentials: null })
      .where(eq(calendarAccounts.id, thread.accountId));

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

  it("expires cancelled repairs and asks once when the same booking changes", async () => {
    const agent = await connect();
    const { schedule } = await agent.api.registerCalendarAgent({
      ...hourly,
      hostAutomationId: "calendar-repair",
    });
    const host = { scheduleId: schedule.id, expectedVersion: schedule.version };
    const human = await connectHumanFinanceClient(f);
    const calendar = await human.createCalendar({ name: "Holds", color: null, timezone: "UTC" });
    const create = (title: string) =>
      human.createEvent({
        title,
        calendarId: calendar.id,
        timezone: "UTC",
        visibility: "private",
        startsAt: "2026-10-15T14:00:00Z",
        endsAt: "2026-10-15T15:00:00Z",
      } as never);
    const booking = await create("Booking");
    const hold = await create("Draft");
    const report = async (scheduledAt = "2026-10-15T15:00:00Z") => ({
      id: crypto.randomUUID(),
      host,
      reason: "Booking overlaps draft.",
      clash: [booking, hold].map(({ id }) => ({ kind: "calendar_event", id })),
      move: {
        eventId: hold.id,
        expectedUpdatedAt: (await human.getEvent(hold.id)).updatedAt,
        scheduledAt,
      },
    });
    const ask = async (scheduledAt?: string) =>
      agent.call<{ outcome: string; proposalId: string; messageId: string }>(
        "surface_calendar_conflict",
        await report(scheduledAt),
      );
    const changeBooking = (values: Partial<typeof calendarEvents.$inferInsert>) =>
      f.db.update(calendarEvents).set(values).where(eq(calendarEvents.id, booking.id));
    await f.db
      .update(calendarAccounts)
      .set({ email: "owner@example.com" })
      .where(eq(calendarAccounts.id, calendar.accountId));
    await changeBooking({
      attendees: [
        { email: "OWNER@example.com", name: null, isOrganizer: false, response: "declined" },
      ],
    });
    await agent.refuse("surface_calendar_conflict", await report());
    await changeBooking({ attendees: [] });
    await changeBooking({ transparency: "free" });
    await agent.refuse("surface_calendar_conflict", await report());
    await changeBooking({
      transparency: "busy",
      endsAt: new Date("2026-10-15T14:00:00Z"),
      startsAt: new Date("2026-10-15T13:00:00Z"),
    });
    await agent.refuse("surface_calendar_conflict", await report());
    await changeBooking({ startsAt: new Date(booking.startsAt), endsAt: new Date(booking.endsAt) });
    await agent.refuse("surface_calendar_conflict", await report("2026-10-10T15:00:00Z"));
    const initial = await ask();
    await changeBooking({ status: "cancelled" });
    await agent.refuse("surface_calendar_conflict", await report());
    await expect(
      human.answerScheduleProposal("calendar", initial.proposalId, "accept"),
    ).rejects.toThrow();
    expect((await human.getEvent(hold.id)).startsAt).toBe(hold.startsAt);
    expect(await human.listScheduleProposals("calendar")).toEqual([]);
    await f.db
      .update(calendarEvents)
      .set({
        status: "confirmed",
        startsAt: new Date("2026-10-15T14:15:00Z"),
      })
      .where(eq(calendarEvents.id, booking.id));
    const fresh = await ask();
    expect(fresh.outcome).toBe("asked");
    expect(fresh.proposalId).not.toBe(initial.proposalId);
    expect(await ask()).toMatchObject({ outcome: "already_asked", messageId: fresh.messageId });
    const cards = await human.listScheduleProposals("calendar");
    expect(cards.map((card) => card.id)).toEqual([fresh.proposalId]);
    expect(cards[0]).not.toHaveProperty("repair");
    const accepted = await human.answerScheduleProposal("calendar", fresh.proposalId, "accept");
    expect(accepted).not.toHaveProperty("acceptedSourceRevision");
    expect((await human.getEvent(hold.id)).startsAt).toBe("2026-10-15T15:00:00.000Z");
    // The old client ignores the third argument. Versioned clients send it.
    const undo: (workspace: "calendar", id: string, expectedRevision: string) => Promise<unknown> =
      human.undoScheduleProposal;
    await undo("calendar", fresh.proposalId, "2");
    expect(await ask()).toMatchObject({ outcome: "already_asked", proposalId: fresh.proposalId });
    expect((await human.listScheduleProposals("calendar")).map((row) => row.id)).toEqual([
      fresh.proposalId,
    ]);

    const obstacle = await human.createEvent({
      title: "New appointment",
      calendarId: calendar.id,
      timezone: "UTC",
      startsAt: "2026-10-15T15:00:00Z",
      endsAt: "2026-10-15T16:00:00Z",
    } as never);
    expect(await human.listScheduleProposals("calendar")).toEqual([]);
    const alternative = "2026-10-15T16:00:00Z";
    // A replacement cannot retire the old choice or publish a post after the
    // host's grant expires while the conflict lock is held by another session.
    const expiring = await connect();
    const { schedule: short } = await expiring.api.registerCalendarAgent({
      ...hourly,
      hostAutomationId: "calendar-expiring",
    });
    const stale = {
      ...(await report(alternative)),
      host: { scheduleId: short.id, expectedVersion: short.version },
    };
    await f.db
      .update(accessTokens)
      .set({ expiresAt: new Date("2026-10-11T15:00:30Z") })
      .where(eq(accessTokens.id, expiring.credential.id));
    const snapshot = async () => ({
      posts: await f.db
        .select({ id: workspaceChatMessages.id })
        .from(workspaceChatMessages)
        .where(eq(workspaceChatMessages.userId, f.owner.id))
        .orderBy(workspaceChatMessages.id),
      proposals: await f.db
        .select()
        .from(workspaceScheduleProposals)
        .where(eq(workspaceScheduleProposals.userId, f.owner.id))
        .orderBy(workspaceScheduleProposals.id),
    });
    const before = await snapshot();
    const identity = createHash("sha256")
      .update(JSON.stringify(stale.clash.map((item) => `${item.kind}:${item.id}`).sort()))
      .digest("hex");
    const { queued } = await f.db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`calendar-conflict:${identity}:`}, 0))`,
      );
      const queued = expiring.refuse("surface_calendar_conflict", stale);
      await vi.waitFor(
        async () => {
          const waiting = await tx.execute(sql`
          select pid from pg_locks where locktype = 'advisory' and not granted
            and pg_backend_pid() = any(pg_blocking_pids(pid))
        `);
          expect(waiting.rows).toHaveLength(1);
        },
        { timeout: 10000 },
      );
      f.advanceTime(31_000);
      return { queued };
    });
    try {
      expect(await queued).toContain("connection is no longer authorized");
      expect(await snapshot()).toEqual(before);
    } finally {
      f.advanceTime(-31_000);
    }

    const replacement = await ask(alternative);
    expect(replacement.outcome).toBe("asked");
    expect(await ask(alternative)).toMatchObject({
      outcome: "already_asked",
      proposalId: replacement.proposalId,
    });
    await f.db
      .update(calendarEvents)
      .set({ status: "cancelled" })
      .where(eq(calendarEvents.id, obstacle.id));
    expect((await human.listScheduleProposals("calendar")).map((row) => row.id)).toEqual([
      replacement.proposalId,
    ]);
    await human.answerScheduleProposal("calendar", replacement.proposalId, "decline");
    expect(await ask()).toMatchObject({
      outcome: "already_asked",
      proposalId: replacement.proposalId,
    });
    expect(await human.listScheduleProposals("calendar")).toEqual([]);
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

  async function configureFlights(human: Awaited<ReturnType<typeof connectHumanFinanceClient>>) {
    const calendar = await human.createCalendar({ name: "Flights", color: null, timezone: "UTC" });
    await f.db.insert(domainProfiles).values({
      userId: f.owner.id,
      domain: "calendar",
      status: "active",
      objective: "Protect fixed bookings",
      summary: "Flights",
      instructions: [],
      preferences: {
        automaticEventCreation: true,
        automaticEventEvidence: ["ticket"],
        defaultCalendarId: calendar.id,
        defaultTimezone: "UTC",
        beforeBufferMinutes: 0,
        afterBufferMinutes: 0,
        busyBlockPrivacy: "busy",
      },
      sourceContexts: [
        { sourceId: calendar.id, sourceLabel: "Flights", purpose: "Private bookings", notes: null },
      ],
    });
    return calendar;
  }

  async function repairJourney(name: string, day: string) {
    const agent = await connect();
    const { schedule } = await agent.api.registerCalendarAgent({
      ...hourly,
      hostAutomationId: name,
    });
    const host = { scheduleId: schedule.id, expectedVersion: schedule.version };
    const human = await connectHumanFinanceClient(f);
    const calendar = await human.createCalendar({ name, color: null, timezone: "UTC" });
    const draft = await human.createEvent({
      title: "Movable draft",
      calendarId: calendar.id,
      timezone: "UTC",
      visibility: "private",
      startsAt: `${day}T14:00:00Z`,
      endsAt: `${day}T15:00:00Z`,
    });
    const report = (fixedId: string) => ({
      host,
      id: crypto.randomUUID(),
      reason: "Booking overlaps draft.",
      clash: [draft.id, fixedId].map((id) => ({ kind: "calendar_event", id })),
      move: {
        eventId: draft.id,
        expectedUpdatedAt: draft.updatedAt,
        scheduledAt: `${day}T16:00:00Z`,
      },
    });
    const ask = (fixedId: string) =>
      agent.call<{ proposalId: string; outcome: string }>(
        "surface_calendar_conflict",
        report(fixedId),
      );
    const pending = async () =>
      (await human.listScheduleProposals("calendar")).filter((row) => row.sourceId === draft.id);
    const { date } = await human.listDecisionDeferrals();
    const defer = (id: string) =>
      human.deferWorkspaceDecision({ workspace: "calendar", id, revision: "1", date });
    const stale = async (id: string) => {
      expect(await pending()).toEqual([]);
      expect((await human.listDecisionDeferrals()).deferred.some((ref) => ref.id === id)).toBe(
        false,
      );
      await expect(defer(id)).rejects.toMatchObject({ status: 409 });
      await expect(
        human.answerScheduleProposal("calendar", id, "accept", "1"),
      ).rejects.toMatchObject({ status: 409 });
      expect(await human.getEvent(draft.id)).toMatchObject({
        startsAt: draft.startsAt,
        updatedAt: draft.updatedAt,
      });
    };
    return { agent, host, human, draft, ask, report, pending, defer, stale };
  }

  it.each(["question", "move"] as const)(
    "preserves a legacy Calendar conflict %s across mixed-case retries",
    async (kind) => {
      const { agent, human, draft, report, pending, stale } = await repairJourney(
        `calendar-legacy-${kind}`,
        kind === "move" ? "2026-10-26" : "2026-10-25",
      );
      const fixed = await human.createEvent({
        title: "Fixed",
        calendarId: draft.calendarId,
        timezone: "UTC",
        visibility: "private",
        startsAt: draft.startsAt,
        endsAt: draft.endsAt,
      });
      const original = report(fixed.id);
      const input = kind === "move" ? original : { ...original, move: undefined };
      type Result = { messageId: string; proposalId: string | null; outcome: string };
      const ask = (args: Omit<typeof input, "id"> & { id: string }) =>
        agent.call<Result>("surface_calendar_conflict", args);
      const posted = await ask(input);
      const mixed = input.clash.map(({ id }, index) => ({
        kind: "calendar_event" as const,
        id: index === 0 ? id.toUpperCase() : id,
      }));
      const digest = createHash("sha256")
        .update(JSON.stringify(mixed.map((item) => `${item.kind}:${item.id}`).sort()))
        .digest("hex");
      const key = `calendar-conflict:${digest}`;
      const refs = [
        ...mixed,
        ...(posted.proposalId
          ? [{ kind: "schedule_proposal" as const, id: posted.proposalId.toUpperCase() }]
          : []),
      ];
      await f.db
        .update(workspaceChatMessages)
        .set({ idempotencyKey: key, recordRefs: refs })
        .where(eq(workspaceChatMessages.id, posted.messageId));
      if (posted.proposalId) {
        await f.db
          .update(workspaceScheduleProposals)
          .set({
            proposal: sql`${workspaceScheduleProposals.proposal} - 'repair' - 'decisionRevision'`,
          })
          .where(eq(workspaceScheduleProposals.id, posted.proposalId));
        await stale(posted.proposalId);
      }
      const before = await human.getCalendarChat();
      const expected = { messageId: posted.messageId, proposalId: null, outcome: "already_asked" };
      expect(await ask(input)).toEqual(expected);
      expect(
        await ask({ ...input, id: crypto.randomUUID(), clash: [...input.clash].reverse() }),
      ).toEqual(expected);
      expect(await human.getCalendarChat()).toEqual(before);
      expect(await pending()).toEqual([]);
      await f.db
        .update(calendarEvents)
        .set({ updatedAt: sql`clock_timestamp() + interval '1 second'` })
        .where(eq(calendarEvents.id, fixed.id));
      const next = report(fixed.id);
      const replacement = await ask({
        ...next,
        id: next.id.toUpperCase(),
        clash: mixed,
        move: { ...next.move, eventId: draft.id.toUpperCase() },
      });
      expect(replacement).toMatchObject({ outcome: "asked", proposalId: next.id });
      expect(await ask(next)).toEqual({ ...replacement, outcome: "already_asked" });
      expect(await pending()).toMatchObject([{ id: next.id }]);
      await human.answerScheduleProposal("calendar", next.id, "decline", "1");
    },
  );

  it("retires a disconnected or cancelled provider occurrence and offers one corrected repair", async () => {
    const { agent, human, draft, ask, report, pending, defer, stale } = await repairJourney(
      "calendar-occurrence",
      "2026-10-18",
    );
    const userId = f.owner.id;
    const [account] = await f.db
      .insert(calendarAccounts)
      .values({
        userId,
        provider: "google",
        label: "Fixture travel",
        calendarEnabled: true,
        encryptedCredentials: encryptJson(credentials, f.config.encryptionKey),
      })
      .returning();
    if (!account) throw Error("Missing provider account");
    try {
      const [source] = await f.db
        .insert(calendars)
        .values({
          userId,
          accountId: account.id,
          provider: "google",
          remoteCalendarId: "fixture-travel",
          name: "Travel",
          timezone: "UTC",
          isPrimary: true,
          isSelected: false,
          isWritable: false,
          lastSyncedAt: new Date("2026-10-11T14:58:00Z"),
        })
        .returning();
      if (!source) throw Error("Missing provider calendar");
      const [fixed] = await f.db
        .insert(calendarEvents)
        .values({
          userId,
          calendarId: source.id,
          provider: "google",
          remoteEventId: "series_20261018T140000Z",
          remoteEtag: "v1",
          title: "Private itinerary",
          startsAt: new Date(draft.startsAt),
          endsAt: new Date(draft.endsAt),
          timezone: "UTC",
        })
        .returning();
      if (!fixed) throw Error("Missing occurrence");
      const change = (patch: Partial<typeof calendarEvents.$inferInsert>) =>
        f.db.update(calendarEvents).set(patch).where(eq(calendarEvents.id, fixed.id));
      const enable = (calendarEnabled: boolean) =>
        f.db
          .update(calendarAccounts)
          .set({ calendarEnabled })
          .where(eq(calendarAccounts.id, account.id));
      const initial = await ask(fixed.id);
      await defer(initial.proposalId);
      await enable(false);
      await stale(initial.proposalId);
      await agent.refuse("surface_calendar_conflict", report(fixed.id));

      // Reconnect to a different expanded occurrence, even with identical times and ETag.
      await change({ remoteEventId: "series_20261018T143000Z" });
      await enable(true);
      await stale(initial.proposalId);
      const restored = await ask(fixed.id);
      expect(restored.proposalId).not.toBe(initial.proposalId);
      await defer(restored.proposalId);
      await change({ status: "cancelled", remoteEtag: "v2" });
      await stale(restored.proposalId);
      await agent.refuse("surface_calendar_conflict", report(fixed.id));

      const [corrected] = await change({
        status: "confirmed",
        remoteEtag: "v3",
        startsAt: new Date("2026-10-18T14:30:00Z"),
      }).returning();
      const results = await Promise.all([ask(fixed.id), ask(fixed.id)]);
      expect(results.map((r) => r.outcome).sort()).toEqual(["already_asked", "asked"]);
      const [current] = await pending();
      if (!current) throw Error("Missing repair");
      expect(await pending()).toEqual([current]);
      expect(results.every((r) => r.proposalId === current.id)).toBe(true);
      expect(JSON.stringify(current)).not.toContain("Private itinerary");
      await human.answerScheduleProposal("calendar", current.id, "accept", "1");
      expect((await human.getEvent(draft.id)).startsAt).toBe("2026-10-18T16:00:00.000Z");
      expect(
        await f.db.select().from(calendarEvents).where(eq(calendarEvents.id, fixed.id)),
      ).toEqual([corrected]);
      expect(google.updateEvent).not.toHaveBeenCalled();
      expect(google.deleteEvent).not.toHaveBeenCalled();
    } finally {
      await f.db.delete(calendarAccounts).where(eq(calendarAccounts.id, account.id));
    }
  });

  async function projectMailTicket(subject: string, summary: string) {
    const seed = await mailMessage(subject, summary);
    const [thread] = await f.db.select().from(mailThreads).where(eq(mailThreads.id, seed.threadId));
    if (!thread) throw Error("Missing source thread");
    const privacyKey = crypto.randomUUID();
    const attachment = [
      {
        id: "private-part",
        providerPartId: "mime-part",
        filename: "private.ics",
        contentType: "text/calendar",
        size: 200,
      },
    ];
    const project = async (revision: string, attachments: typeof seed.attachments = attachment) =>
      f.db.transaction(async (tx) => {
        const [message] = await tx
          .update(mailMessages)
          .set({
            providerRevision: revision,
            providerMailboxIds: ["INBOX"],
            attachments,
          })
          .where(eq(mailMessages.id, seed.id))
          .returning();
        if (!message) throw Error("Missing source message");
        const [current] = await tx
          .select()
          .from(mailThreads)
          .where(eq(mailThreads.id, message.threadId));
        if (!current) throw Error("Missing current thread");
        await recordMailCalendarCommitmentIntakes(tx, {
          thread: current,
          message,
          accountId: thread.accountId,
          privacyKey,
          providerAccountAddressHint: null,
          principal: { userId: f.owner.id, actorType: "connector", actorId: thread.accountId },
          requestId: crypto.randomUUID(),
          recordedAt: new Date("2026-10-11T14:59:00Z"),
        });
      });
    await project("source-1");
    return { seed, thread, project, attachment };
  }

  it("retries the same dual-capability booking after disconnect contention and rolls back a busy deferral", async () => {
    const { agent, human, host, draft, defer } = await repairJourney(
      "calendar-contention",
      "2026-10-11",
    );
    const { seed, thread } = await projectMailTicket("Train ticket", "Train at 14:00 UTC.");
    const account = eq(calendarAccounts.id, thread.accountId);
    await f.db
      .update(calendarAccounts)
      .set({
        calendarEnabled: true,
        encryptedCredentials: encryptJson(credentials, f.config.encryptionKey),
      })
      .where(account);
    try {
      const [source] = await f.db
        .insert(calendars)
        .values({
          userId: f.owner.id,
          accountId: thread.accountId,
          provider: "google",
          remoteCalendarId: "combined",
          name: "Combined",
          timezone: "UTC",
          isPrimary: true,
          lastSyncedAt: new Date("2026-10-11T14:59:00Z"),
        })
        .returning();
      if (!source) throw Error("Missing dual-capability source");
      const { proposalId: id } = await agent.call<{ proposalId: string }>(
        "surface_calendar_conflict",
        {
          host,
          id: crypto.randomUUID(),
          reason: "The train conflicts with the draft.",
          clash: [
            { kind: "calendar_event", id: draft.id },
            { kind: "mail_message", id: seed.id },
          ],
          move: {
            eventId: draft.id,
            expectedUpdatedAt: draft.updatedAt,
            scheduledAt: "2026-10-11T15:01:00Z",
          },
        },
      );
      const accept = () => human.answerScheduleProposal("calendar", id, "accept", "1");
      const changes = async () => ({
        event: await f.db.select().from(calendarEvents).where(eq(calendarEvents.id, draft.id)),
        audits: await f.db
          .select()
          .from(auditEvents)
          .where(eq(auditEvents.entityId, draft.id))
          .orderBy(auditEvents.id),
        decision: await f.db
          .select()
          .from(workspaceScheduleProposals)
          .where(eq(workspaceScheduleProposals.id, id)),
        deferred: await f.db
          .select()
          .from(workspaceDecisionDeferrals)
          .where(eq(workspaceDecisionDeferrals.id, id)),
      });
      await defer(id);
      const before = await changes();
      // Block the acceptance guard after the optimistic read. Disconnect then
      // locks the shared account before requesting its calendar, as the connector does.
      await f.db.transaction(async (disconnect) => {
        let result: unknown;
        await f.db.transaction(async (barrier) => {
          await barrier
            .select({ id: calendars.id })
            .from(calendars)
            .where(eq(calendars.id, source.id))
            .for("update");
          void accept().then(
            (value) => {
              result = value;
            },
            (error) => {
              result = error;
            },
          );
          await vi.waitFor(
            async () => {
              const waiting = await barrier.execute(sql`
              select pid from pg_locks where not granted
                and pg_backend_pid() = any(pg_blocking_pids(pid))`);
              expect(waiting.rows).toHaveLength(1);
            },
            { timeout: 5000 },
          );
          await disconnect
            .select({ id: calendarAccounts.id })
            .from(calendarAccounts)
            .where(account)
            .for("update");
        });
        await vi.waitFor(
          () => expect(result).toMatchObject({ status: 503, details: { retryable: true } }),
          { timeout: 3000 },
        );
        await disconnect
          .select({ id: calendars.id })
          .from(calendars)
          .where(eq(calendars.id, source.id))
          .for("update", { noWait: true });
      });
      expect(await changes()).toEqual(before);
      await expect(accept()).resolves.toMatchObject({ status: "accepted", decisionRevision: "2" });
      await expect(human.undoScheduleProposal("calendar", id, "2")).resolves.toMatchObject({
        status: "pending",
        decisionRevision: "3",
      });
      const reopened = await changes();
      expect(reopened.deferred).toMatchObject([{ revision: "1" }]);
      const deferAgain = () =>
        human.deferWorkspaceDecision({
          workspace: "calendar",
          id,
          revision: "3",
          date: "2026-10-11",
        });
      // While the intake stays locked past the slot, the tentative revision-3
      // upsert must roll back rather than validate with a pre-wait clock.
      let advanced = false;
      try {
        await f.db.transaction(async (tx) => {
          const locked = await tx
            .select({ id: mailCalendarCommitmentIntakes.id })
            .from(mailCalendarCommitmentIntakes)
            .where(eq(mailCalendarCommitmentIntakes.sourceMessageId, seed.id))
            .for("update");
          expect(locked).toHaveLength(1);
          let result: unknown;
          void deferAgain().then(
            (value) => {
              result = value;
            },
            (error) => {
              result = error;
            },
          );
          await vi.waitFor(
            () => expect(result).toMatchObject({ status: 409, details: { retryable: true } }),
            { timeout: 3000 },
          );
          f.advanceTime(61_000);
          advanced = true;
        });
        await expect(deferAgain()).rejects.toMatchObject({ status: 409 });
        expect(await changes()).toEqual(reopened);
      } finally {
        if (advanced) f.advanceTime(-61_000);
      }
    } finally {
      await f.db.delete(calendarAccounts).where(account);
    }
  });

  it("binds a fixed Mail booking to the independently persisted message and attachment projection", async () => {
    const { agent, human, host, draft, ask, report, stale, defer, pending } = await repairJourney(
      "calendar-intake",
      "2026-10-19",
    );
    const calendar = await configureFlights(human);
    try {
      const summary = "Flight ticket for Oct 19, 2026 at 14:00 UTC.";
      const { seed, thread, project, attachment } = await projectMailTicket(
        "Travel receipt",
        summary,
      );
      const fixed = await agent.call<AddCalendarEventFromMailResult>(
        "add_calendar_event_from_mail",
        {
          host,
          mailMessageId: seed.id,
          evidence: { kind: "ticket", summary },
          event: {
            calendarId: calendar.id,
            title: "Private flight",
            timezone: "UTC",
            startsAt: draft.startsAt,
            endsAt: draft.endsAt,
          },
        },
      );
      const stored = await human.getEvent(fixed.eventId);
      const initial = await ask(fixed.eventId);
      await defer(initial.proposalId);
      const [storedChoice] = await f.db
        .select()
        .from(workspaceScheduleProposals)
        .where(eq(workspaceScheduleProposals.id, initial.proposalId));
      if (!storedChoice) throw Error("Missing stored proposal");
      for (const receipt of [storedChoice.proposal, await pending()]) {
        expect(JSON.stringify(receipt)).not.toContain("private.ics");
        expect(JSON.stringify(receipt)).not.toContain(summary);
      }
      // No metadata or provider revision change. Mail's actual fingerprint must invalidate it.
      await f.db
        .update(mailMessages)
        .set({ bodyText: "Updated boarding information." })
        .where(eq(mailMessages.id, seed.id));
      await stale(initial.proposalId);
      const refused = async () => agent.refuse("surface_calendar_conflict", report(fixed.eventId));
      expect(await refused()).not.toContain("private.ics");
      await project("source-2");
      const fresh = await ask(fixed.eventId);
      expect(fresh.proposalId).not.toBe(initial.proposalId);
      const source = eq(mailCalendarCommitmentIntakes.sourceMessageId, seed.id);
      const [projection] = await f.db.select().from(mailCalendarCommitmentIntakes).where(source);
      if (!projection) throw Error("Missing projected ticket");
      expect(projection).toMatchObject({
        status: "preview_only",
        authority: "provider_projected_unverified",
      });
      await f.db
        .update(mailThreads)
        .set({ updatedAt: new Date(thread.updatedAt.getTime() + 1000) })
        .where(eq(mailThreads.id, thread.id));
      await stale(fresh.proposalId);
      const next = await ask(fixed.eventId);
      expect(next.proposalId).not.toBe(fresh.proposalId);
      await f.db
        .update(mailCalendarCommitmentIntakes)
        .set({ userId: f.otherOwner.id })
        .where(source);
      await stale(next.proposalId);
      await refused();
      await f.db
        .update(mailCalendarCommitmentIntakes)
        .set({
          userId: f.owner.id,
          attachment: { ...projection.attachment, filename: "different.ics" },
        })
        .where(source);
      await refused();
      await f.db
        .update(mailCalendarCommitmentIntakes)
        .set({ attachment: projection.attachment })
        .where(source);
      await project("source-3", []);
      await refused();
      await project("source-4", [calendarAttachmentProjectionOverflow("mime-part")]);
      await refused();
      await project(
        "source-5",
        attachment.map((part) => ({ ...part, providerPartId: "corrected-part" })),
      );
      const restored = await ask(fixed.eventId);
      expect(restored.proposalId).not.toBe(next.proposalId);
      expect(await ask(fixed.eventId)).toMatchObject({
        outcome: "already_asked",
        proposalId: restored.proposalId,
      });
      await f.db
        .update(calendarAccounts)
        .set({ mailEnabled: false })
        .where(eq(calendarAccounts.id, thread.accountId));
      await stale(restored.proposalId);
      await refused();
      expect(await human.getEvent(fixed.eventId)).toEqual(stored);
      expect((await human.getEvent(draft.id)).startsAt).toBe(draft.startsAt);
      expect(google.createEvent).not.toHaveBeenCalled();
    } finally {
      await f.db
        .delete(domainProfiles)
        .where(and(eq(domainProfiles.userId, f.owner.id), eq(domainProfiles.domain, "calendar")));
    }
  });

  it("replays a Mail correction, stale answer and draft Undo through the owner queue", async () => {
    const agent = await connect();
    const { schedule } = await agent.api.registerCalendarAgent({
      ...hourly,
      hostAutomationId: "calendar-mail-replay",
    });
    const host = { scheduleId: schedule.id, expectedVersion: schedule.version };
    const human = await connectHumanFinanceClient(f);
    const calendar = await configureFlights(human);
    const flight = async (subject: string, summary: string, startsAt: string) => ({
      host,
      mailMessageId: (await mailMessage(subject, summary)).id,
      evidence: { kind: "ticket", summary },
      event: {
        calendarId: calendar.id,
        title: "Flight",
        timezone: "UTC",
        startsAt,
        endsAt: "2026-10-16T15:00:00Z",
      },
    });
    const tentative = await flight("Possible flight", "Would 14:00 work?", "2026-10-16T14:00:00Z");
    await agent.refuse("add_calendar_event_from_mail", {
      ...tentative,
      evidence: { ...tentative.evidence, kind: "other" },
    });
    expect(
      await f.db.select().from(calendarEvents).where(eq(calendarEvents.calendarId, calendar.id)),
    ).toEqual([]);
    const book = async (input: Awaited<ReturnType<typeof flight>>) => {
      const result = await agent.call<AddCalendarEventFromMailResult>(
        "add_calendar_event_from_mail",
        input,
      );
      if (!result.record) throw Error("Missing flight receipt");
      return result.record;
    };
    const original = await book(
      await flight(
        "Flight ticket",
        "Flight confirmed Oct 16, 2026 14:00–15:00 UTC.",
        "2026-10-16T14:00:00Z",
      ),
    );
    const draft = await human.createEvent({
      title: "Draft",
      calendarId: calendar.id,
      timezone: "UTC",
      visibility: "private",
      startsAt: "2026-10-16T14:30:00Z",
      endsAt: "2026-10-16T15:00:00Z",
    });
    const report = (booking: typeof original) =>
      agent.call<{ proposalId: string; outcome: string }>("surface_calendar_conflict", {
        host,
        id: crypto.randomUUID(),
        reason: "Flight overlaps draft.",
        clash: [draft.id, booking.eventId].map((id) => ({ kind: "calendar_event", id })),
        move: {
          eventId: draft.id,
          expectedUpdatedAt: draft.updatedAt,
          scheduledAt: "2026-10-16T16:00:00Z",
        },
      });
    const cardFor = async (id: string) => {
      const card = composeWorkspaceDecisions({
        calendar: await human.listScheduleProposals("calendar"),
      }).find((item) => item.id === id);
      if (card?.workspace !== "calendar") throw Error("Missing Calendar choice");
      return card;
    };
    const first = await cardFor((await report(original)).proposalId);
    await human.undoCalendarAgentEvent(original.id);
    expect(await applyScheduleDecision(human, first, "accept")).toBe("stale");
    expect((await human.getEvent(draft.id)).startsAt).toBe(draft.startsAt);
    const corrected = await book(
      await flight(
        "Updated flight",
        "Corrected flight Oct 16, 2026 14:15–15:00 UTC.",
        "2026-10-16T14:15:00Z",
      ),
    );
    const proposal = await report(corrected);
    expect(proposal.proposalId).not.toBe(first.id);
    expect(await report(corrected)).toMatchObject({
      outcome: "already_asked",
      proposalId: proposal.proposalId,
    });
    const card = await cardFor(proposal.proposalId);
    expect(card.revision).toBe("1");
    const { date } = await human.listDecisionDeferrals();
    expect(date).toBe("2026-10-11");
    const oldRef = { workspace: "calendar" as const, id: card.id, revision: card.revision };
    const defer = (revision: string) => human.deferWorkspaceDecision({ ...oldRef, date, revision });
    const deferred = async () => (await human.listDecisionDeferrals()).deferred;
    await expect(defer("1")).resolves.toEqual({ date });
    expect(await deferred()).toContainEqual(oldRef);
    const answer = vi.spyOn(human, "answerScheduleProposal");
    const undo = vi.spyOn(human, "undoScheduleProposal");
    try {
      expect(await applyScheduleDecision(human, card, "accept")).toBe("applied");
      expect(answer).toHaveBeenCalledWith("calendar", card.id, "accept", "1");
      expect((await human.getEvent(draft.id)).startsAt).toBe("2026-10-16T16:00:00.000Z");
      expect(await human.getScheduleProposal("calendar", card.id)).toMatchObject({
        status: "accepted",
        decisionRevision: "2",
      });
      expect(await deferred()).not.toContainEqual(oldRef);
      expect(await undoScheduleDecision(human, card)).toBe("undone");
      expect(undo).toHaveBeenCalledWith("calendar", card.id, "2");
      await expect(undo.mock.results[0]?.value).resolves.toMatchObject({
        id: card.id,
        status: "pending",
        decisionRevision: "3",
      });
      expect(await applyScheduleDecision(human, card, "accept")).toBe("stale");
      expect(answer).toHaveBeenLastCalledWith("calendar", card.id, "accept", "1");
      await expect(human.undoScheduleProposal("calendar", card.id, "2")).rejects.toMatchObject({
        status: 409,
      });
    } finally {
      answer.mockRestore();
      undo.mockRestore();
    }
    const reopened = await human.getScheduleProposal("calendar", card.id);
    expect(reopened).toMatchObject({ status: "pending", decisionRevision: "3" });
    expect(composeWorkspaceDecisions({ calendar: [reopened], deferred: [oldRef] })).toMatchObject([
      { id: card.id, revision: "3" },
    ]);
    expect(await deferred()).not.toContainEqual(oldRef);
    await expect(defer("1")).rejects.toMatchObject({ status: 409 });
    const fresh = await cardFor(card.id);
    expect(fresh.revision).toBe("3");
    await expect(defer(fresh.revision)).resolves.toEqual({ date });
    await expect(defer("1")).rejects.toMatchObject({ status: 409 });
    const current = await deferred();
    expect(current.filter((ref) => ref.id === card.id)).toEqual([{ ...oldRef, revision: "3" }]);
    expect(composeWorkspaceDecisions({ calendar: [reopened], deferred: current })).toEqual([]);
    expect((await human.getEvent(draft.id)).startsAt).toBe(draft.startsAt);
    if (!corrected.eventId) throw Error("Missing flight event");
    expect((await human.getEvent(corrected.eventId)).startsAt).toBe(corrected.startsAt);
    expect(google.updateEvent).not.toHaveBeenCalled();
    expect(google.deleteEvent).not.toHaveBeenCalled();
  });
});
