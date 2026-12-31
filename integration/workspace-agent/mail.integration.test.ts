import {
  auditEvents,
  automationHostSchedules,
  calendarAccounts,
  mailMessages,
  mailThreads,
  mailWorkspaceSettings,
  nativePushEvents,
  workspaceChatMessages,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import { coordinatorHostScopes } from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import { createWorkspaceAgentHostService } from "../../apps/api/src/agents/workspace-agent-host-service.js";
import { createWorkspaceMaintenanceService } from "../../apps/api/src/agents/workspace-maintenance-service.js";
import { mailAgentHostConfig } from "../../apps/api/src/mail/host-service.js";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";
import { connectHumanFinanceClient } from "./human-finance.js";

describe("Mail MCP execution", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });
  it("creates, edits, reads and deletes a persisted draft", async () => {
    const [account] = await f.db
      .insert(calendarAccounts)
      .values({ userId: f.owner.id, provider: "google", label: "Mail fixture", mailEnabled: true })
      .returning();
    const { client } = await f.connectAgent(["mail:read", "mail:write"]);
    async function call(name: string, args: Record<string, unknown> = {}) {
      const response = await client.callTool({ name, arguments: args });
      expect(response.isError, JSON.stringify(response)).not.toBe(true);
      return (response.structuredContent as { result: unknown }).result;
    }
    if (!account) throw Error("Missing account fixture");
    const input = {
      accountId: account.id,
      subject: "Draft",
      body: "Test",
      to: [{ address: "recipient@example.com", name: "Recipient" }],
    };
    const draft = (await call("create_mail_draft", input)) as { id: string; updatedAt: string };
    const edited = (await call("update_mail_draft", {
      ...input,
      cc: [],
      threadId: null,
      draftId: draft.id,
      expectedUpdatedAt: draft.updatedAt,
      subject: "Edited",
    })) as { updatedAt: string };
    expect(await call("list_mail_drafts")).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: draft.id, subject: "Edited" })]),
    );
    for (const args of [
      { draftId: draft.id },
      { draftId: draft.id, expectedUpdatedAt: draft.updatedAt },
    ]) {
      const result = await client.callTool({ name: "delete_mail_draft", arguments: args });
      expect(result.isError).toBe(true);
    }
    expect(await call("list_mail_drafts")).toMatchObject([{ id: draft.id, subject: "Edited" }]);
    await call("delete_mail_draft", { draftId: draft.id, expectedUpdatedAt: edited.updatedAt });
    expect(await call("list_mail_drafts")).toEqual([]);
  });
});

describe("Manage Mail host binding", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });
  it("files exact messages and prepares versioned choices without provider execution or owner authority", async () => {
    const { client, api } = await f.connectAgent(["mail:read", "mail:write"]);
    async function call<T>(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      return (result.structuredContent as { result: T }).result;
    }
    const from = { address: "sender@example.com", name: "Sender" },
      receivedAt = new Date("2026-10-11T14:00:00Z");
    const [account] = await f.db
      .insert(calendarAccounts)
      .values({ userId: f.owner.id, provider: "google", label: "Managed Mail", mailEnabled: true })
      .returning();
    if (!account) throw Error("Missing account fixture");
    const [thread] = await f.db
      .insert(mailThreads)
      .values({
        accountId: account.id,
        userId: f.owner.id,
        provider: "google",
        remoteThreadId: "ledger-message",
        subject: "Meet tomorrow?",
        snippet: "Confirm a time",
        bodyText: "Could you confirm a time?",
        from,
        to: [],
        receivedAt,
      })
      .returning();
    if (!thread) throw Error("Missing thread fixture");
    const [message] = await f.db
      .insert(mailMessages)
      .values({
        threadId: thread.id,
        remoteMessageId: "source",
        bodyText: "Could you confirm a time?",
        from,
        to: [],
        receivedAt,
      })
      .returning();
    if (!message) throw Error("Missing message fixture");
    const state = await call<{ lists: unknown[] }>("get_managed_mail_state");
    expect(state.lists).toHaveLength(3);
    const human = await connectHumanFinanceClient(f);
    await human.updateManagedMailProfile({ setupComplete: true });
    const { status } = await call<{ status: { writtenAt: string; message: string } }>(
      "publish_mail_inbox_status",
      { previousWrittenAt: null, message: "One meeting needs a reply." },
    );
    expect((await human.listMailInboxStatuses()).statuses).toEqual([status]);
    expect((await api.getManagedMailState()).latestStatus).toEqual(status);
    const { id: listId } = await call<{ id: string }>("create_managed_mail_list", {
      title: "Meetings",
      description: "Scheduling requests",
    });
    await call("update_managed_mail_list", {
      listId,
      description: "Scheduling requests awaiting a reply",
    });
    const args = { listId, messageId: message.id };
    expect(await call("add_managed_mail_list_message", args)).toMatchObject({
      messages: [{ messageId: message.id, threadId: thread.id }],
    });
    await call("add_managed_mail_list_message", args);
    const proposed = {
      threadId: thread.id,
      sourceMessageId: message.id,
      sourceThreadRevision: thread.updatedAt.toISOString(),
      expectedVersion: 0,
      title: "Choose a time",
      summary: "The sender requested a meeting.",
      evidence: "Could you confirm a time?",
      category: "reply",
      candidates: [
        {
          id: "accept",
          label: "Suggest a time",
          segments: [
            { kind: "text", value: "Can we meet at " },
            { kind: "time", label: "Meeting time", value: "" },
          ],
        },
      ],
    };
    expect(await call("put_managed_mail_decision", proposed)).toMatchObject({
      state: "open",
      version: 1,
    });
    expect(await call("get_managed_mail_decision", { threadId: thread.id })).toMatchObject({
      version: 1,
      candidates: proposed.candidates,
    });
    expect(await call("remove_managed_mail_list_message", args)).toMatchObject({ messages: [] });
    await expect(
      api.sendManagedMailDecision(thread.id, { expectedVersion: 1, body: "Hello" }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(api.deleteManagedMailList(listId)).rejects.toMatchObject({ status: 403 });
  });
  it("binds Mail turns and recovers them only through the originating host, isolated from Finance", async () => {
    const { api, client } = await f.connectAgent([
      "mail:read",
      "mail:write",
      "finances:read",
      "finances:write",
      "finances:maintain",
    ]);
    const hostInput = {
      hostSurface: "codex_desktop",
      hostAutomationId: "bound-host",
      trigger: {
        type: "recurring",
        recurrence: { type: "interval", everyMinutes: 60, timeZone: "UTC" },
      },
      nextExpectedAt: "2026-10-11T16:00:00Z",
    } as const;
    const { schedule } = await api.registerManagedMailHost(hostInput);
    const human = await connectHumanFinanceClient(f);
    const input = {
      id: crypto.randomUUID(),
      text: "Which messages need attention?",
      workspace: "mail" as const,
    };
    const binding = { scheduleId: schedule.id, expectedVersion: schedule.version };
    await f.db
      .insert(mailWorkspaceSettings)
      .values({ userId: f.owner.id, notifyAgentReply: true })
      .onConflictDoUpdate({
        target: mailWorkspaceSettings.userId,
        set: { notifyAgentReply: true },
      });
    const waiting = api.mailChatTurn({ ...binding, waitSeconds: 5 });
    await human.postManagerMessage(input);
    await human.postManagerMessage(input);
    expect(await human.getManagerConversation("UTC", undefined, "mail")).toMatchObject({
      queued: 1,
      messages: expect.arrayContaining([
        expect.objectContaining({
          id: input.id,
          text: input.text,
          direction: "inbound",
          authorKind: "person",
        }),
      ]),
    });
    const outsider = await f.connectAgent(["mail:read", "mail:write"]);
    await expect(outsider.api.mailChatTurn(binding)).rejects.toMatchObject({ status: 404 });
    const [claimed] = (await waiting).pending;
    expect(claimed).toMatchObject({ id: input.id, text: input.text });
    if (!claimed) throw new Error("Missing subscription host delivery");
    expect((await api.mailChatTurn(binding)).pending).toEqual([]);
    const answer = {
      ...binding,
      reply: {
        deliveryId: claimed.deliveryId,
        messageId: input.id,
        text: "I will check the attached conversation.",
      },
    };
    const [published] = await Promise.all([
      client.callTool({ name: "process_mail_chat", arguments: answer }),
      api.mailChatTurn(answer),
    ]);
    expect(published.isError).not.toBe(true);
    const history = await human.getManagerConversation("UTC", undefined, "mail");
    const publishedReply = history.messages.find((message) => message.text === answer.reply.text);
    expect(publishedReply).toBeDefined();
    expect(
      await f.db
        .select({ source: nativePushEvents.sourceId })
        .from(nativePushEvents)
        .where(eq(nativePushEvents.sourceType, "mail_chat")),
    ).toEqual([{ source: publishedReply?.id }]);
    expect(history.queued).toBe(0);
    expect(history.messages.filter((m) => m.text === answer.reply.text)).toHaveLength(1);
    await expect(
      api.mailChatTurn({ ...binding, reply: { ...answer.reply, text: "Different reply" } }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await api.listAutomationHostSchedules()).toEqual([]);
    await expect(
      api.loadFinanceHostInstructions(schedule.id, { operationId: crypto.randomUUID() }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      api.maintainFinances({
        operation: "start",
        scope: { type: "all_outstanding" },
        automationScheduleId: schedule.id,
      }),
    ).rejects.toMatchObject({ status: 403 });
    const host = { scheduleId: schedule.id, expectedVersion: schedule.version },
      scope = { type: "all_outstanding" } as const;
    const { run } = await api.maintainMail({ host, scope });
    const predicate = eq(workspaceMaintenanceRuns.id, run.id);
    const record = await f.db.query.workspaceMaintenanceRuns.findFirst({ where: predicate });
    expect(record).toMatchObject({
      domain: "mail",
      authorizationConnectionId: schedule.tenantAuthorizationConnectionId,
      automationScheduleId: schedule.id,
    });
    await f.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "queued", leaseExpiresAt: null, leaseClaimId: null, retryAt: null })
      .where(predicate);
    const workspace = createWorkspaceMaintenanceService({ db: f.db, now: () => new Date() });
    expect(await workspace.listDueRunIds("mail", 25)).not.toContain(run.id);
    expect(await workspace.claim(run.id, "finances")).toBeNull();
    const sibling = await api.registerManagedMailHost({
      ...hostInput,
      hostAutomationId: "sibling-host",
    });
    await expect(
      api.maintainMail({ scope, host: { scheduleId: sibling.schedule.id, expectedVersion: 1 } }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(api.maintainMail({ scope })).rejects.toMatchObject({ status: 409 });
    expect((await api.maintainMail({ scope, host: { ...host, runId: run.id } })).run.id).toBe(
      run.id,
    );
    await expect(
      api.maintainMail({
        scope,
        host: { scheduleId: sibling.schedule.id, expectedVersion: 1, runId: run.id },
      }),
    ).rejects.toMatchObject({ status: 404 });
    await f.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "blocked", leaseExpiresAt: null, leaseClaimId: null, retryAt: null })
      .where(predicate);
    expect((await api.maintainMail({ scope, host })).run.id).toBe(run.id);
    const successor = await api.maintainMail({ scope, host: { ...host, runId: run.id } });
    expect(successor.run.id).not.toBe(run.id);
    expect(
      await f.db.query.workspaceMaintenanceRuns.findFirst({
        where: eq(workspaceMaintenanceRuns.id, successor.run.id),
      }),
    ).toMatchObject({
      automationScheduleId: schedule.id,
      authorizationConnectionId: schedule.tenantAuthorizationConnectionId,
    });
    expect((await api.maintainMail({ scope, host: { ...host, runId: run.id } })).run.status).toBe(
      "failed_terminal",
    );
  });
  it("retires an orphan after credential revocation, leaves a live lease fenced, and lets the owner disconnect a deleted external schedule", async () => {
    const first = await f.connectAgent(["mail:read", "mail:write"], { ownerId: f.otherOwner.id }),
      second = await f.connectAgent(["mail:read", "mail:write"], { ownerId: f.otherOwner.id });
    const register = {
      hostSurface: "codex_desktop",
      hostAutomationId: "first-external",
      trigger: {
        type: "recurring",
        recurrence: { type: "interval", everyMinutes: 30, timeZone: "UTC" },
      },
      nextExpectedAt: "2026-10-11T15:30:00Z",
    } as const;
    const { schedule: a } = await first.api.registerManagedMailHost(register),
      { schedule: b } = await second.api.registerManagedMailHost({
        ...register,
        hostAutomationId: "second-external",
      });
    expect(b.label).toBe("Mail agent");
    // A registration saved under the retired name is shown as "Mail agent".
    await f.db
      .update(automationHostSchedules)
      .set({ schedule: sql`jsonb_set(schedule, '{label}', '"Manage Mail"')` })
      .where(eq(automationHostSchedules.id, b.id));
    expect(
      (await second.api.getManagedMailHostSetup()).schedules.find((host) => host.id === b.id)
        ?.label,
    ).toBe("Mail agent");
    const scope = { type: "all_outstanding" } as const,
      hostA = { scheduleId: a.id, expectedVersion: 1 },
      hostB = { scheduleId: b.id, expectedVersion: 1 };
    const { run: before } = await first.api.maintainMail({ host: hostA, scope });
    await f.db
      .update(workspaceMaintenanceRuns)
      .set({
        status: "running",
        leaseClaimId: crypto.randomUUID(),
        leaseExpiresAt: sql`NOW() + INTERVAL '1 hour'`,
      })
      .where(eq(workspaceMaintenanceRuns.id, before.id));
    await first.revoke();
    const human = await connectHumanFinanceClient({ ...f, owner: f.otherOwner });
    expect(
      (await human.getManagedMailHostSetup()).schedules.find((host) => host.id === a.id)?.state,
    ).toBe("revoked");
    await expect(second.api.maintainMail({ host: hostB, scope })).rejects.toMatchObject({
      status: 409,
    });
    await f.db
      .update(workspaceMaintenanceRuns)
      .set({ leaseExpiresAt: sql`NOW() - INTERVAL '1 second'` })
      .where(eq(workspaceMaintenanceRuns.id, before.id));
    const { run: after } = await second.api.maintainMail({ host: hostB, scope });
    expect(after.id).not.toBe(before.id);
    const old = await f.db.query.workspaceMaintenanceRuns.findFirst({
      where: eq(workspaceMaintenanceRuns.id, before.id),
    });
    expect(old).toMatchObject({
      status: "failed_terminal",
      automationScheduleId: a.id,
      lastSafeError: { code: "host_unavailable" },
    });
    await expect(second.api.cancelManagedMailHost(b.id, 1)).rejects.toMatchObject({ status: 403 });
    await f.db
      .update(workspaceMaintenanceRuns)
      .set({ status: "blocked", leaseClaimId: null, leaseExpiresAt: null })
      .where(eq(workspaceMaintenanceRuns.id, after.id));
    await expect(human.cancelManagedMailHost(b.id, 20)).rejects.toMatchObject({ status: 409 });
    const closed = await human.cancelManagedMailHost(b.id, 1);
    expect(closed).toMatchObject({
      retiredRunId: after.id,
      schedule: { id: b.id, state: "revoked", version: 2 },
    });
    expect(await human.cancelManagedMailHost(b.id, 1)).toEqual(closed);
    await expect(second.api.maintainMail({ scope, host: hostB })).rejects.toMatchObject({
      status: 409,
    });
    expect((await human.maintainMail({ scope })).run.id).not.toBe(after.id);
  });
  it("projects a scheduled Claude routine in its owner timezone and rejects an invented observation", async () => {
    const agent = await f.connectAgent(["mail:read", "mail:write"]);
    const registration = {
      hostSurface: "claude_code_routine" as const,
      hostAutomationId: "scheduled-mail",
      trigger: { type: "scheduled" as const, timeZone: "America/New_York", localTimes: ["12:30"] },
    };
    const registeredTool = await agent.client.callTool({
      name: "register_workspace_agent",
      arguments: { workspace: "mail", ...registration },
    });
    expect(registeredTool.isError, JSON.stringify(registeredTool)).not.toBe(true);
    const registered = (
      registeredTool.structuredContent as {
        result: Awaited<ReturnType<typeof agent.api.registerManagedMailHost>>;
      }
    ).result;
    expect(registered.schedule.nextExpectedAt).toBe("2026-10-11T16:30:00.000Z");
    expect((await agent.api.registerManagedMailHost(registration)).schedule.id).toBe(
      registered.schedule.id,
    );
    for (const change of [{ timeZone: "America/Chicago" }, { localTimes: ["17:30"] }]) {
      await expect(
        agent.api.registerManagedMailHost({
          ...registration,
          trigger: { ...registration.trigger, ...change },
        }),
      ).rejects.toMatchObject({ status: 409 });
    }
    const load = {
      scheduleId: registered.schedule.id,
      expectedVersion: registered.schedule.version,
    };
    await expect(
      agent.api.loadManagedMailHostInstructions({
        ...load,
        nextExpectedAt: "2026-10-11T16:30:00.000Z",
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect((await agent.api.loadManagedMailHostInstructions(load)).schedule.lastObservedAt).toBe(
      "2026-10-11T15:00:00.000Z",
    );
  });
  it("rejects a host configured with another workspace's grants", () => {
    expect(() =>
      createWorkspaceAgentHostService(f.db, () => new Date(), {
        ...mailAgentHostConfig,
        key: "tasks",
      }),
    ).toThrow(/registry/);
  });
  it("keeps incompatible schedules out of Mail setup and channel turns", async () => {
    const { api } = await f.connectAgent(["mail:read", "mail:write"]);
    const { schedule } = await api.registerManagedMailHost({
      hostSurface: "claude_code_routine",
      hostAutomationId: "mail-surface-check",
      trigger: { type: "scheduled", timeZone: "UTC", localTimes: ["18:00"] },
    });
    const binding = { scheduleId: schedule.id, expectedVersion: schedule.version };
    // Simulate incompatible stored records without changing the owner, grant or schedule ID.
    for (const change of [
      { trigger: { type: "event", expectedMaximumLatencyMinutes: 5 }, nextExpectedAt: null },
      { hostSurface: "codex_desktop" },
    ]) {
      await f.db
        .update(automationHostSchedules)
        .set({ schedule: sql`${JSON.stringify({ ...schedule, ...change })}::jsonb` })
        .where(eq(automationHostSchedules.id, schedule.id));
      expect((await api.getManagedMailHostSetup()).schedules).toEqual([]);
      await expect(api.mailChatTurn(binding)).rejects.toMatchObject({ status: 404 });
      await expect(api.loadManagedMailHostInstructions(binding)).rejects.toMatchObject({
        status: 404,
      });
    }
  });
  it("installs on the calling connection, reads fresh instructions, and isolates the host from other credentials", async () => {
    const agent = await f.connectAgent(["mail:read", "mail:write"]);
    const input = {
      hostSurface: "codex_desktop",
      hostAutomationId: "manage-mail-host",
      trigger: {
        type: "recurring",
        recurrence: { type: "interval", everyMinutes: 60, timeZone: "UTC" },
      },
      nextExpectedAt: "2026-10-11T16:00:00Z",
    } as const;
    await expect(
      agent.api.registerManagedMailHost({ ...input, nextExpectedAt: "2026-10-11T14:59:00Z" }),
    ).rejects.toMatchObject({ status: 400 });
    const limited = await f.connectAgent(["mail:read"]);
    const names = (await limited.client.listTools()).tools.map((tool) => tool.name);
    expect(names).not.toContain("register_workspace_agent");
    expect(names).not.toContain("load_workspace_instructions");
    for (const args of [input, { ...input, workspace: "tasks" }]) {
      const invalid = await agent.client.callTool({
        name: "register_workspace_agent",
        arguments: args,
      });
      expect(invalid.isError).toBe(true);
    }
    const setup = await agent.client.callTool({
      name: "get_managed_mail_host_setup",
      arguments: {},
    });
    expect(setup.structuredContent).toMatchObject({
      result: { bootstrap: expect.stringContaining("Turn on my nohmi Mail agent") },
    });
    const first = await agent.client.callTool({
      name: "register_managed_mail_host",
      arguments: input,
    });
    expect(first.isError, JSON.stringify(first)).not.toBe(true);
    const { schedule, bootstrap } = (
      first.structuredContent as {
        result: {
          schedule: { id: string; version: number; lastObservedAt: null };
          bootstrap: string;
        };
      }
    ).result;
    expect(schedule.lastObservedAt).toBeNull();
    expect(bootstrap).toContain(schedule.id);
    expect(bootstrap).toContain("load_workspace_instructions with workspace mail");
    // A valid old row may store scopes in either order. Never match additional scopes.
    const setScopes = async (scopes: string[]) => {
      await f.db
        .update(automationHostSchedules)
        .set({
          schedule: sql`jsonb_set(schedule, '{effectiveScopes}', ${JSON.stringify(scopes)}::jsonb)`,
        })
        .where(eq(automationHostSchedules.id, schedule.id));
    };
    await setScopes(["mail:read", "mail:write", "finances:maintain"]);
    expect((await agent.api.getManagedMailHostSetup()).schedules).toEqual([]);
    await setScopes(["mail:write", "mail:read"]);
    const replay = await agent.client.callTool({
      name: "register_workspace_agent",
      arguments: { workspace: "mail", ...input },
    });
    expect(replay.structuredContent).toMatchObject({
      result: { schedule: { id: schedule.id }, bootstrap },
    });
    expect((await agent.api.registerManagedMailHost(input)).schedule.id).toBe(schedule.id);
    const load = {
      scheduleId: schedule.id,
      expectedVersion: schedule.version,
      nextExpectedAt: input.nextExpectedAt,
    };
    const other = await f.connectAgent(["mail:read", "mail:write"]);
    expect((await other.api.getManagedMailHostSetup()).schedules).toEqual([]);
    await expect(other.api.loadManagedMailHostInstructions(load)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      agent.api.loadManagedMailHostInstructions({ ...load, expectedVersion: 99 }),
    ).rejects.toMatchObject({ status: 409 });
    const genericLoad = {
      name: "load_workspace_instructions",
      arguments: { workspace: "mail", ...load },
    };
    expect((await other.client.callTool(genericLoad)).isError).toBe(true);
    expect(
      (
        await agent.client.callTool({
          ...genericLoad,
          arguments: { ...load, workspace: "tasks" },
        })
      ).isError,
    ).toBe(true);
    const current = await agent.client.callTool(genericLoad);
    const loaded = await agent.client.callTool({
      name: "load_mail_host_instructions",
      arguments: load,
    });
    expect(current.structuredContent).toEqual(loaded.structuredContent);
    const events = await f.db
      .select({ action: auditEvents.action })
      .from(auditEvents)
      .where(eq(auditEvents.entityId, schedule.id));
    expect(events.map(({ action }) => action).sort()).toEqual([
      "mail.host.instructions_loaded",
      "mail.host.instructions_loaded",
      "mail.host.register",
    ]);
    expect(loaded.structuredContent).toMatchObject({
      result: {
        version: 8,
        instructions: expect.stringContaining("process_workspace_chat with workspace mail"),
        schedule: { lastObservedAt: "2026-10-11T15:00:00.000Z" },
      },
    });
    expect((await agent.api.getManagedMailHostSetup()).schedules.map((s) => s.id)).toEqual([
      schedule.id,
    ]);
    await agent.revoke();
    await expect(agent.api.loadManagedMailHostInstructions(load)).rejects.toMatchObject({
      status: 401,
    });
  });
});

describe("Mail on the shared workspace channel turn", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });
  it("claims once and replies as mail through process_workspace_chat, with process_mail_chat as an alias", async () => {
    const agent = await f.connectAgent(["mail:read", "mail:write"]);
    async function call<T>(name: string, args: Record<string, unknown>) {
      const result = await agent.client.callTool({ name, arguments: args });
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      return (result.structuredContent as { result: T }).result;
    }
    const { schedule } = await call<{ schedule: { id: string; version: number } }>(
      "register_workspace_agent",
      {
        workspace: "mail",
        hostSurface: "codex_desktop",
        hostAutomationId: "shared-turn",
        trigger: {
          type: "recurring",
          recurrence: { type: "interval", everyMinutes: 60, timeZone: "UTC" },
        },
        nextExpectedAt: "2026-10-11T16:00:00Z",
      },
    );
    const binding = { scheduleId: schedule.id, expectedVersion: schedule.version };
    const human = await connectHumanFinanceClient(f);
    const first = {
      id: crypto.randomUUID(),
      text: "What needs me today?",
      workspace: "mail" as const,
    };
    const second = {
      id: crypto.randomUUID(),
      text: "Anything from Sam?",
      workspace: "mail" as const,
    };
    await human.postManagerMessage(first);
    await human.postManagerMessage(second);

    // Another workspace's channel is refused, through MCP and the API.
    const refused = await agent.client.callTool({
      name: "process_workspace_chat",
      arguments: { workspace: "finances", ...binding },
    });
    expect(refused.isError).toBe(true);
    await expect(
      agent.api.workspaceChatTurn({ workspace: "finances", ...binding }),
    ).rejects.toMatchObject({ status: 404 });
    // Calendar's and Tasks' channels are served, but only to each agent's own grant.
    for (const workspace of ["calendar", "tasks"] as const)
      await expect(agent.api.workspaceChatTurn({ workspace, ...binding })).rejects.toMatchObject({
        status: 403,
      });
    // Other grants never reach the Mail channel, even with the right schedule.
    const coordinator = await f.connectAgent([...coordinatorHostScopes]);
    const tools = (await coordinator.client.listTools()).tools.map((tool) => tool.name);
    expect(tools).not.toContain("process_workspace_chat");
    expect(tools).not.toContain("process_mail_chat");
    await expect(
      coordinator.api.workspaceChatTurn({ workspace: "mail", ...binding }),
    ).rejects.toMatchObject({ status: 403 });
    const finance = await f.connectAgent(["finances:read", "finances:write", "finances:maintain"]);
    await expect(
      finance.api.workspaceChatTurn({ workspace: "mail", ...binding }),
    ).rejects.toMatchObject({ status: 403 });
    const outsider = await f.connectAgent(["mail:read", "mail:write"]);
    await expect(
      outsider.api.workspaceChatTurn({ workspace: "mail", ...binding }),
    ).rejects.toMatchObject({ status: 404 });

    // The shared turn claims each pending message once; the alias sees the same queue.
    const claimed = await call<{ pending: { id: string; deliveryId: string }[] }>(
      "process_workspace_chat",
      { workspace: "mail", ...binding },
    );
    expect(claimed.pending.map((m) => m.id)).toEqual([first.id, second.id]);
    expect(await call("process_mail_chat", binding)).toEqual({ pending: [] });
    // Recent context names who spoke; after an answer the agent's reply speaks as mail.
    expect(await call("process_workspace_chat", { workspace: "mail", ...binding })).toEqual({
      pending: [],
    });

    const [a, b] = claimed.pending;
    if (!a || !b) throw new Error("Missing claimed messages");
    const answerA = { deliveryId: a.deliveryId, messageId: a.id, text: "Two replies are waiting." };
    const generic = await call<{ reply: { id: string; author: string; answeredBy: string } }>(
      "process_workspace_chat",
      { workspace: "mail", ...binding, reply: answerA },
    );
    expect(generic).toEqual({
      pending: [],
      reply: { id: expect.any(String), author: "mail", answeredBy: "Mail agent on Codex" },
    });
    // Repeating the same reply through the alias returns the same stored reply.
    expect(await call("process_mail_chat", { ...binding, reply: answerA })).toEqual(generic);
    const alias = await call<{ reply: { id: string; author: string; answeredBy: string } }>(
      "process_mail_chat",
      {
        ...binding,
        reply: { deliveryId: b.deliveryId, messageId: b.id, text: "Not since Tuesday." },
      },
    );
    expect(alias.reply).toMatchObject({ author: "mail", answeredBy: "Mail agent on Codex" });
    expect(await agent.api.mailChatTurn({ ...binding, reply: answerA })).toEqual(generic);
    const third = { id: crypto.randomUUID(), text: "Thanks", workspace: "mail" as const };
    await human.postManagerMessage(third);
    const next = await agent.api.workspaceChatTurn({ workspace: "mail", ...binding });
    expect(next.recent).toContainEqual({
      id: generic.reply.id,
      text: answerA.text,
      replyTo: a.id,
      authorKind: "agent",
      author: "mail",
      answeredBy: "Mail agent on Codex",
    });
    expect(next.recent).toContainEqual({
      id: third.id,
      text: third.text,
      replyTo: null,
      authorKind: "person",
    });
    const [pendingThird] = next.pending;
    if (!pendingThird) throw new Error("Missing third message");
    await agent.api.workspaceChatTurn({
      workspace: "mail",
      ...binding,
      reply: { deliveryId: pendingThird.deliveryId, messageId: third.id, text: "Any time." },
    });
    await expect(
      agent.api.workspaceChatTurn({
        workspace: "mail",
        ...binding,
        reply: { ...answerA, text: "A different answer" },
      }),
    ).rejects.toMatchObject({ status: 409 });

    const history = await human.getManagerConversation("UTC", undefined, "mail");
    expect(history.queued).toBe(0);
    expect(history.messages).toEqual([
      expect.objectContaining({ id: first.id, authorKind: "person" }),
      expect.objectContaining({ id: second.id, authorKind: "person" }),
      expect.objectContaining({
        id: generic.reply.id,
        authorKind: "agent",
        author: "mail",
        answeredBy: "Mail agent on Codex",
      }),
      expect.objectContaining({
        id: alias.reply.id,
        author: "mail",
        answeredBy: "Mail agent on Codex",
      }),
      expect.objectContaining({ id: third.id, authorKind: "person" }),
      expect.objectContaining({ text: "Any time.", author: "mail" }),
    ]);
    expect(history.messages.filter((m) => m.authorKind === "person")).not.toContainEqual(
      expect.objectContaining({ author: expect.anything() }),
    );
    // The Finance channel is untouched.
    expect(
      await f.db
        .select({ id: workspaceChatMessages.id })
        .from(workspaceChatMessages)
        .where(
          and(
            eq(workspaceChatMessages.userId, f.owner.id),
            eq(workspaceChatMessages.workspace, "finances"),
          ),
        ),
    ).toEqual([]);
  });
});
