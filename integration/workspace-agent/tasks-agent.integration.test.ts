import {
  auditEvents,
  calendarAccounts,
  mailMessages,
  mailThreads,
  reminders,
  tasksAgentItems as tasksAgentItemsTable,
  workspaceChatMessages,
} from "@personal-os/database";
import { calendarHostScopes, createTaskInputSchema, tasksHostScopes } from "@personal-os/domain";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type { DependencyTask } from "../../apps/api/src/task-dependencies.js";
import { createTaskService } from "../../apps/api/src/task-service.js";
import {
  createTasksAgentHostService,
  createTasksAgentService,
} from "../../apps/api/src/tasks-agent-service.js";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";
import { connectHumanFinanceClient } from "./human-finance.js";

const hourly = {
  hostSurface: "codex_desktop",
  hostAutomationId: "tasks-hourly",
  trigger: {
    type: "recurring",
    recurrence: { type: "interval", everyMinutes: 60, timeZone: "UTC" },
  },
  nextExpectedAt: "2099-10-11T16:00:00Z",
} as const;

/** The fixture's clock starts here; times are relative to it. */
const fixtureNow = Date.parse("2026-10-11T15:00:00Z");
const inDays = (days: number) => new Date(fixtureNow + days * 86_400_000).toISOString();

type Item = {
  id: string;
  kind: string;
  status: string;
  revision: number;
  action: string;
  title: string;
  taskId: string | null;
  dueAt: string | null;
  undoUntil: string | null;
  addedBy: string | null;
};

describe("Tasks agent", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });

  async function mailMessage(subject: string, body: string) {
    const from = { address: "office@example.com", name: "Office" };
    const receivedAt = new Date();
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

  /** Tasks are stamped by the database clock; move one back into the fixture's past. */
  async function backdate(taskId: string, iso: string) {
    await f.db
      .update(reminders)
      .set({ createdAt: new Date(iso) })
      .where(eq(reminders.id, taskId));
  }

  async function connect(scopes: string[] = [...tasksHostScopes]) {
    const agent = await f.connectAgent(scopes as never);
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

  async function registered(hostAutomationId: string) {
    const agent = await connect();
    const { schedule } = await agent.api.registerTasksAgent({ ...hourly, hostAutomationId });
    return {
      agent,
      schedule,
      host: { scheduleId: schedule.id, expectedVersion: schedule.version },
    };
  }

  it("registers on its exact grant, loads its hourly pack and answers its channel", async () => {
    const agent = await connect([...tasksHostScopes].reverse());
    const tools = (await agent.client.listTools()).tools.map((tool) => tool.name);
    for (const name of [
      "register_workspace_agent",
      "load_workspace_instructions",
      "process_workspace_chat",
      "suggest_task_from_mail",
      "close_out_task",
      "ask_about_stale_task",
      "plan_week_tasks",
      "list_tasks_agent_items",
      "undo_tasks_agent_item",
      "list_week_task_picks",
      "list_tasks",
      "list_mail",
      "read_mail",
      "list_events",
    ])
      expect(tools).toContain(name);
    // Tasks reads Mail, Calendar and Reminders but holds no tool that writes them.
    for (const name of ["update_mail", "create_event", "complete_reminder", "create_reminder"])
      expect(tools).not.toContain(name);

    const { schedule, bootstrap } = await agent.call<{
      schedule: { id: string; version: number; effectiveScopes: string[]; label: string };
      bootstrap: string;
    }>("register_workspace_agent", { workspace: "tasks", ...hourly });
    expect(schedule.label).toBe("Tasks agent");
    expect([...schedule.effectiveScopes].sort()).toEqual([...tasksHostScopes].sort());
    expect(bootstrap).toContain("load_workspace_instructions with workspace tasks");
    expect(
      (
        await agent.call<{ schedule: { id: string } }>("register_workspace_agent", {
          workspace: "tasks",
          ...hourly,
        })
      ).schedule.id,
    ).toBe(schedule.id);

    const human = await connectHumanFinanceClient(f);
    expect((await human.getTodaySetup()).agents.tasks).toBe(true);
    expect((await human.getTasksAgentSetup()).schedules.map((s) => s.id)).toContain(schedule.id);

    const loaded = await agent.call<{ instructions: string; version: number }>(
      "load_workspace_instructions",
      {
        workspace: "tasks",
        scheduleId: schedule.id,
        expectedVersion: schedule.version,
        nextExpectedAt: "2099-10-11T17:00:00Z",
      },
    );
    expect(loaded.version).toBe(2);
    expect(loaded.instructions).toContain(
      JSON.stringify({ scheduleId: schedule.id, expectedVersion: schedule.version }),
    );
    expect(loaded.instructions).toContain("Mail never creates tasks; you find them");
    expect(loaded.instructions).toContain("close_out_task");

    // A broader grant is not the Tasks agent, and neither is a Calendar grant.
    const broader = await f.connectAgent([...tasksHostScopes, "mail:write"]);
    await expect(broader.api.registerTasksAgent(hourly)).rejects.toMatchObject({ status: 403 });
    const calendar = await f.connectAgent([...calendarHostScopes]);
    await expect(
      calendar.api.loadTasksAgentInstructions({
        scheduleId: schedule.id,
        expectedVersion: schedule.version,
      }),
    ).rejects.toMatchObject({ status: 403 });

    // The person writes in the Tasks channel; the agent claims it once and answers as tasks.
    const messageId = crypto.randomUUID();
    await human.sendTasksChat(messageId, "Did you close the passport task?");
    const turn = { workspace: "tasks", scheduleId: schedule.id, expectedVersion: schedule.version };
    const pending = await agent.call<{ pending: { id: string; deliveryId: string }[] }>(
      "process_workspace_chat",
      turn,
    );
    expect(pending.pending.map((m) => m.id)).toEqual([messageId]);
    const answered = await agent.call<{ reply: { author: string; answeredBy: string } }>(
      "process_workspace_chat",
      {
        ...turn,
        reply: { deliveryId: pending.pending[0]!.deliveryId, messageId, text: "Not yet." },
      },
    );
    expect(answered.reply).toMatchObject({ author: "tasks", answeredBy: "Tasks agent on Codex" });
    await agent.refuse("process_workspace_chat", { ...turn, workspace: "mail" });
    expect((await human.getTasksChat()).messages.map((m) => [m.authorKind, m.text])).toEqual([
      ["person", "Did you close the passport task?"],
      ["agent", "Not yet."],
    ]);
  });

  it("offers a to-do from Mail as a card the person answers, once per message, with Undo", async () => {
    const { agent, host } = await registered("tasks-mail");
    const human = await connectHumanFinanceClient(f);
    const message = await mailMessage("Passport", "Please renew your passport by January 15.");
    const input = {
      host,
      mailMessageId: message.id,
      task: { title: "Renew passport", dueAt: inDays(28), timezone: "UTC" },
      evidence: { summary: "The State Dept asked you to renew by January 15." },
    };
    const offered = await agent.call<{ outcome: string; item: Item }>(
      "suggest_task_from_mail",
      input,
    );
    expect(offered.outcome).toBe("created");
    expect(offered.item).toMatchObject({
      kind: "suggestion",
      status: "pending",
      action: "add",
      taskId: null,
      addedBy: "Tasks agent on Codex",
    });
    // Nothing is added until the person says yes.
    expect((await human.listTasks({ query: "Renew passport" })).items).toEqual([]);
    expect((await agent.call<{ outcome: string }>("suggest_task_from_mail", input)).outcome).toBe(
      "replayed",
    );
    expect(
      await agent.refuse("suggest_task_from_mail", {
        ...input,
        task: { ...input.task, title: "Something else" },
      }),
    ).toContain("One message gives one card");

    // Another owner's message is not a source.
    const theirs = await mailMessage("Theirs", "Do this.");
    await f.db
      .update(mailThreads)
      .set({ userId: f.otherOwner.id })
      .where(eq(mailThreads.id, theirs.threadId));
    await agent.refuse("suggest_task_from_mail", { ...input, mailMessageId: theirs.id });

    // The agent never answers its own card: it holds no tool for it, and the API refuses it.
    expect((await agent.client.listTools()).tools.map((tool) => tool.name)).not.toContain(
      "answer_tasks_agent_item",
    );
    await expect(
      agent.api.answerTasksAgentItem(offered.item.id, { answer: "yes", expectedRevision: 1 }),
    ).rejects.toMatchObject({ status: 403 });

    // The person says yes: the task is added from the card, with where it came from.
    const yes = await human.answerTasksAgentItem(offered.item.id, {
      answer: "yes",
      expectedRevision: offered.item.revision,
    });
    expect(yes.outcome).toBe("applied");
    expect(yes.item).toMatchObject({ status: "accepted", revision: 2 });
    expect(yes.item.undoUntil).not.toBeNull();
    const task = await human.getTask(yes.item.taskId!);
    expect(task).toMatchObject({ title: "Renew passport", lifecycle: "open" });
    expect(task.notes).toContain("From Mail: The State Dept asked you to renew");
    // A second answer to the old revision is stale and writes nothing.
    expect(
      (
        await human.answerTasksAgentItem(offered.item.id, {
          answer: "yes",
          expectedRevision: offered.item.revision,
        })
      ).outcome,
    ).toBe("stale");

    // Only whoever answered can undo it.
    const other = await f.connectAgent(["tasks:read", "tasks:write"]);
    await expect(other.api.undoTasksAgentItem(offered.item.id)).rejects.toMatchObject({
      status: 403,
    });
    // Undo puts the added task in Trash and the card back in the stack.
    const undone = await human.undoTasksAgentItem(offered.item.id);
    expect(undone.item).toMatchObject({ status: "pending", taskId: null, revision: 3 });
    await expect(human.getTask(task.id)).rejects.toMatchObject({ status: 404 });
    expect((await human.undoTasksAgentItem(offered.item.id)).item.status).toBe("pending");

    // No skips it; its Undo brings the card back. Another agent may answer for the person.
    const no = await other.api.answerTasksAgentItem(offered.item.id, {
      answer: "no",
      expectedRevision: 3,
    });
    expect(no).toMatchObject({ outcome: "applied", item: { status: "declined" } });
    await expect(human.undoTasksAgentItem(offered.item.id)).rejects.toMatchObject({
      status: 403,
    });
    expect((await other.api.undoTasksAgentItem(offered.item.id)).item.status).toBe("pending");

    // The app and MCP list the same items, every waiting card included.
    const listed = await agent.call<{ items: Item[] }>("list_tasks_agent_items");
    expect(listed.items.map((item) => item.id)).toEqual(
      (await human.listTasksAgentItems()).items.map((item) => item.id),
    );
    expect(listed.items.find((item) => item.id === offered.item.id)?.status).toBe("pending");
  });

  async function closeOutState(taskId: string) {
    const task = await f.db.select().from(reminders).where(eq(reminders.id, taskId));
    const audit = await f.db
      .select({ id: auditEvents.id })
      .from(auditEvents)
      .where(and(eq(auditEvents.entityId, taskId), eq(auditEvents.action, "task.completed")));
    const receipts = await f.db
      .select({ id: tasksAgentItemsTable.id })
      .from(tasksAgentItemsTable)
      .where(eq(tasksAgentItemsTable.taskId, taskId));
    const posts = await f.db
      .select({ id: workspaceChatMessages.id })
      .from(workspaceChatMessages)
      .where(
        and(
          eq(workspaceChatMessages.userId, f.owner.id),
          eq(workspaceChatMessages.workspace, "tasks"),
        ),
      )
      .orderBy(workspaceChatMessages.id);
    return { task, audit, receipts, posts };
  }

  it("closes a task on evidence with Undo, once, and never again after the person reopens it", async () => {
    const { agent, host } = await registered("tasks-close");
    const human = await connectHumanFinanceClient(f);
    const task = await human.createTask({ title: "Send the lease form" } as never);
    const receipt = await mailMessage("Lease", "We received your signed lease form. Thanks!");
    const input = {
      host,
      taskId: task.id,
      expectedRevision: task.revision,
      evidence: {
        kind: "mail_message",
        id: receipt.id,
        summary: "The landlord confirmed they received the signed form.",
      },
    };
    // A changed task is never closed.
    await agent.refuse("close_out_task", { ...input, expectedRevision: task.revision + 1 });
    // A future event and an open reminder don't show a task done.
    const calendar = await human.createCalendar({ name: "Home", color: null, timezone: "UTC" });
    const later = await human.createEvent({
      calendarId: calendar.id,
      title: "Drop off form",
      startsAt: inDays(2),
      endsAt: inDays(2.1),
      timezone: "UTC",
    } as never);
    expect(
      await agent.refuse("close_out_task", {
        ...input,
        evidence: { kind: "calendar_event", id: later.id, summary: "Drop-off planned." },
      }),
    ).toContain("hasn’t ended");
    const reminder = await human.createReminder({ title: "Mail the form" } as never);
    expect(
      await agent.refuse("close_out_task", {
        ...input,
        evidence: { kind: "reminder", id: reminder.id, summary: "Reminder to mail it." },
      }),
    ).toContain("isn’t completed");
    expect((await human.getTask(task.id)).lifecycle).toBe("open");

    const closed = await agent.call<{ outcome: string; item: Item }>("close_out_task", input);
    expect(closed).toMatchObject({
      outcome: "created",
      item: { kind: "close_out", status: "closed", action: "complete", taskId: task.id },
    });
    expect((await human.getTask(task.id)).lifecycle).toBe("completed");
    const post = (await human.getTasksChat()).messages.at(-1);
    expect(post).toMatchObject({
      authorKind: "agent",
      author: "tasks",
      recordRefs: [
        { kind: "tasks_agent_item", id: closed.item.id },
        { kind: "task", id: task.id },
        { kind: "mail_message", id: receipt.id },
      ],
    });
    expect(post?.text).toContain("Marked “Send the lease form” done");
    // The same task and evidence is recorded once.
    expect(
      await agent.call<{ outcome: string; item: Item }>("close_out_task", input),
    ).toMatchObject({ outcome: "replayed", item: { id: closed.item.id } });

    // The person says it isn't done: Undo reopens it, and repeating Undo is safe.
    const reopened = await human.undoTasksAgentItem(closed.item.id);
    expect(reopened.item.status).toBe("undone");
    expect((await human.getTask(task.id)).lifecycle).toBe("open");
    expect((await human.undoTasksAgentItem(closed.item.id)).item.status).toBe("undone");
    // New evidence never closes a task the person reopened.
    const current = await human.getTask(task.id);
    await human.completeReminder(reminder.id, true);
    expect(
      await agent.refuse("close_out_task", {
        ...input,
        expectedRevision: current.revision,
        evidence: { kind: "reminder", id: reminder.id, summary: "Reminder done." },
      }),
    ).toContain("reopened this task");

    // Even an event with the same title can end without the task being done.
    const call = await human.createTask({ title: "Call the bank" } as never);
    const past = await human.createEvent({
      calendarId: calendar.id,
      title: "Call the bank",
      startsAt: inDays(-1),
      endsAt: inDays(-0.95),
      timezone: "UTC",
    } as never);
    const byPast = {
      host,
      taskId: call.id,
      expectedRevision: call.revision,
      evidence: { kind: "calendar_event", id: past.id, summary: "The call happened yesterday." },
    };
    // An event that ended before the task was added shows nothing about it.
    expect(await agent.refuse("close_out_task", byPast)).toContain("before the task was added");
    await backdate(call.id, inDays(-2));
    const before = await closeOutState(call.id);
    expect(await agent.refuse("close_out_task", byPast)).toContain("doesn’t prove completion");
    expect(await closeOutState(call.id)).toEqual(before);

    // A receipt from the earlier policy can still be replayed and undone.
    const done = await human.completeTask(call.id, { expectedRevision: call.revision });
    const [legacy] = await f.db
      .insert(tasksAgentItemsTable)
      .values({
        userId: f.owner.id,
        kind: "close_out",
        status: "closed",
        dedupeKey: `close:${call.id}:calendar_event:${past.id}`,
        taskId: call.id,
        taskRevision: call.revision,
        resultRevision: done.revision,
        hostScheduleId: host.scheduleId,
        title: call.title,
        evidenceKind: "calendar_event",
        evidenceId: past.id,
        evidenceSummary: byPast.evidence.summary,
        inputFingerprint: "a".repeat(64),
      })
      .returning();
    const byEvent = await agent.call<{ item: Item }>("close_out_task", byPast);
    expect(byEvent).toMatchObject({
      outcome: "replayed",
      item: { id: legacy!.id, status: "closed" },
    });
    expect(
      (await agent.call<{ item: Item }>("undo_tasks_agent_item", { id: byEvent.item.id })).item
        .status,
    ).toBe("undone");

    expect((await human.getTask(call.id)).lifecycle).toBe("open");

    // Without a live registration nothing is closed.
    const human2 = await connectHumanFinanceClient(f);
    const { schedules } = await human2.getTasksAgentSetup();
    const live = schedules.find((s) => s.id === host.scheduleId)!;
    await human2.cancelTasksAgent(live.id, live.version);
    const other = await human.createTask({ title: "Pay the deposit" } as never);
    await agent.refuse("close_out_task", {
      ...input,
      taskId: other.id,
      expectedRevision: other.revision,
    });
    expect((await human.getTask(other.id)).lifecycle).toBe("open");
  });

  async function shareTripProject(
    human: Awaited<ReturnType<typeof connectHumanFinanceClient>>,
    name: string,
  ) {
    const member = await connectHumanFinanceClient({ ...f, owner: f.otherOwner });
    const list = await human.createTaskList({
      name,
      icon: "list",
      color: null,
      description: null,
    });
    const project = await human.createTaskProject({
      listId: list.id,
      name: "Travel",
      notes: null,
      targetDate: null,
      why: null,
    });
    const link = await human.createProjectInviteLink(project.id);
    await member.acceptProjectInvite({ token: link.token });
    return { member, listId: list.id, projectId: project.id };
  }

  it.each(["owner", "member"])(
    "respects a manual reopen by the %s without an agent receipt, even with fresh evidence",
    async (actor) => {
      const { agent, host } = await registered(`tasks-manual-reopen-${actor}`);
      const human = await connectHumanFinanceClient(f);
      const shared = actor === "member" ? await shareTripProject(human, "Trip forms") : null;
      const title = `Submit the ${actor} form`;
      const created = await human.createTask({
        title,
        ...(shared && { listId: shared.listId, projectId: shared.projectId }),
      } as never);
      const task = shared
        ? await human.assignTask(created.id, {
            assigneeUserId: f.owner.id,
            expectedRevision: created.revision,
          })
        : created;
      const done = await human.completeTask(task.id, { expectedRevision: task.revision });
      const open = await (shared?.member ?? human).reopenTask(task.id, {
        expectedRevision: done.revision,
      });
      const receipt = await mailMessage(title, `Your ${actor} form was submitted.`);
      const before = await closeOutState(task.id);
      expect(before.receipts).toEqual([]);
      expect(open.lifecycle).toBe("open");
      expect(
        await agent.refuse("close_out_task", {
          host,
          taskId: task.id,
          expectedRevision: open.revision,
          evidence: { kind: "mail_message", id: receipt.id, summary: "Submission confirmed." },
        }),
      ).toContain("reopened this task");
      expect(await closeOutState(task.id)).toEqual(before);
    },
  );

  it("refuses unassigned and reassigned shared close-outs without writing anything", async () => {
    const { agent, host } = await registered("tasks-shared-close");
    const human = await connectHumanFinanceClient(f);
    const { listId, projectId } = await shareTripProject(human, "Trip tickets");
    const task = await human.createTask({ listId, projectId, title: "Book tickets" } as never);
    const receipt = await mailMessage("Tickets", "Your tickets are booked.");
    const input = {
      host,
      taskId: task.id,
      expectedRevision: task.revision,
      evidence: { kind: "mail_message", id: receipt.id, summary: "Booking confirmed." },
    };
    const unassigned = await closeOutState(task.id);
    expect(await agent.refuse("close_out_task", input)).toContain("assigned to you");
    expect(await closeOutState(task.id)).toEqual(unassigned);

    const own = await human.assignTask(task.id, {
      assigneeUserId: f.owner.id,
      expectedRevision: task.revision,
    });
    const other = await human.assignTask(task.id, {
      assigneeUserId: f.otherOwner.id,
      expectedRevision: own.revision,
    });
    const reassigned = await closeOutState(task.id);
    await agent.refuse("close_out_task", { ...input, expectedRevision: own.revision });
    expect(
      await agent.refuse("close_out_task", { ...input, expectedRevision: other.revision }),
    ).toContain("assigned to you");
    expect(await closeOutState(task.id)).toEqual(reassigned);

    const back = await human.assignTask(task.id, {
      assigneeUserId: f.owner.id,
      expectedRevision: other.revision,
    });
    const closed = await agent.call<{ item: Item }>("close_out_task", {
      ...input,
      expectedRevision: back.revision,
    });
    expect(closed.item.status).toBe("closed");
    expect((await human.undoTasksAgentItem(closed.item.id)).item.status).toBe("undone");
  });

  it("checks locked prerequisites before closing shared work and preserves replay and Undo", async () => {
    const { agent, host, schedule } = await registered("tasks-completion-steps");
    const human = await connectHumanFinanceClient(f);
    const { listId, projectId } = await shareTripProject(human, "Travel approval");
    const create = (title: string) =>
      human.createTask(createTaskInputSchema.parse({ title, listId, projectId }));
    const approval = await create("Approve travel");
    const created = await create("Submit approved travel form");
    const userId = f.owner.id;
    const task = await human.assignTask(created.id, {
      expectedRevision: created.revision,
      assigneeUserId: userId,
    });
    const delegated = await human.assignTask((await create("Collect tickets")).id, {
      assigneeUserId: f.otherOwner.id,
    });
    const personal = await human.createTask(
      createTaskInputSchema.parse({ title: "Submit personal form" }),
    );
    const receipt = await mailMessage("Travel form", "The approved form was received.");
    const input = {
      host,
      taskId: task.id,
      expectedRevision: task.revision,
      evidence: { kind: "mail_message" as const, id: receipt.id, summary: "Submission confirmed." },
    };
    const context = {
      requestId: crypto.randomUUID(),
      principal: {
        authorizationConnectionId: schedule.tenantAuthorizationConnectionId,
        userId,
        actorType: "agent" as const,
        actorId: agent.credential.id,
        scopes: new Set(tasksHostScopes),
      },
    };
    const now = () => new Date(fixtureNow);
    let review: "available" | "missing" | "unknown" | "wrong viewer" | "read only" = "available";
    let reviewedRevision = 2;
    let currentRevision = 2;
    let reads = 0;
    const tasksApi = createTaskService({ db: f.db, now, movePreviewSecret: "fixture-only" });
    const hosts = createTasksAgentHostService(f.db, now);
    const service = createTasksAgentService({
      db: f.db,
      now,
      hosts,
      tasks: tasksApi,
      // Only the link and Project sequence are fixtures. Read live task states under lock.
      lockCompletionDependencies: async (tx, scope) => {
        reads++;
        expect(scope).toEqual({
          userId,
          projectId,
          taskId: task.id,
          taskRevision: task.revision,
          evidence: input.evidence,
        });
        if (review === "missing") return null;
        const rows = await tx
          .select({ id: reminders.id, state: reminders.taskLifecycle })
          .from(reminders)
          .where(
            and(
              eq(reminders.userId, scope.userId),
              eq(reminders.taskProjectId, scope.projectId),
              inArray(reminders.id, [scope.taskId, approval.id]),
              isNull(reminders.deletedAt),
            ),
          )
          .orderBy(reminders.id)
          .for("update");
        expect(rows.find((row) => row.id === task.id)?.state).toBe("open");
        const tasks = new Map<string, DependencyTask>();
        for (const { id, state } of rows) {
          if (!state) continue;
          tasks.set(id, {
            ownerId: userId,
            projectId,
            access: review === "read only" && id === task.id ? "read" : "edit",
            state,
            prerequisites: id === approval.id ? [] : review === "unknown" ? null : [approval.id],
            changeRevision: id === approval.id ? currentRevision : 1,
          });
        }
        const viewerId = review === "wrong viewer" ? f.otherOwner.id : userId;
        return { reviewedRevision, snapshot: { viewerId, ownerId: userId, projectId, tasks } };
      },
    });
    const personalEvidence = await mailMessage(
      "Personal form",
      "Your personal form was submitted.",
    );
    const personalInput = {
      ...input,
      taskId: personal.id,
      expectedRevision: personal.revision,
      evidence: { ...input.evidence, id: personalEvidence.id },
    };
    expect((await service.closeOut(context, personalInput)).outcome).toBe("created");
    const otherInput = { ...input, taskId: delegated.id, expectedRevision: delegated.revision };
    const otherBefore = await closeOutState(delegated.id);
    await expect(service.closeOut(context, otherInput)).rejects.toMatchObject({
      code: "forbidden",
    });
    expect(await closeOutState(delegated.id)).toEqual(otherBefore);
    const before = await closeOutState(task.id);
    const refuse = async () => {
      await expect(service.closeOut(context, input)).rejects.toMatchObject({
        code: "conflict",
        message: "Confirm the task’s remaining steps before closing it.",
      });
      expect(await closeOutState(task.id)).toEqual(before);
    };
    await expect(
      service.closeOut(
        {
          ...context,
          principal: { ...context.principal, authorizationConnectionId: crypto.randomUUID() },
        },
        input,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(reads).toBe(0);
    await refuse(); // An open prerequisite blocks even at the reviewed revision.
    // An older adapter forwarding only the confirmation must roll the transition back.
    const skipped = createTasksAgentService({
      db: f.db,
      now,
      hosts,
      tasks: {
        ...tasksApi,
        complete: (id, input, context, confirm) => tasksApi.complete(id, input, context, confirm),
      },
    });
    await expect(skipped.closeOut(context, input)).rejects.toMatchObject({ code: "conflict" });
    expect(await closeOutState(task.id)).toEqual(before);
    const completed = await human.completeTask(approval.id, {
      expectedRevision: approval.revision,
    });
    reviewedRevision = 3;
    const reopened = await human.reopenTask(approval.id, { expectedRevision: completed.revision });
    currentRevision = 4;
    await refuse();
    await human.completeTask(approval.id, { expectedRevision: reopened.revision });
    currentRevision = 5;
    await refuse(); // Ready again, but the earlier review is stale.
    reviewedRevision = 5;
    for (review of ["missing", "unknown", "wrong viewer", "read only"] as const) await refuse();
    review = "available";
    const closed = await service.closeOut(context, input);
    expect(closed.outcome).toBe("created");
    const after = await closeOutState(task.id);
    expect(after.task[0]).toMatchObject({
      taskLifecycle: "completed",
      taskRevision: task.revision + 1,
    });
    expect(after.audit).toHaveLength(1);
    expect(after.receipts).toEqual([{ id: closed.item.id }]);
    expect(after.posts).toHaveLength(before.posts.length + 1);
    review = "missing";
    expect((await service.closeOut(context, input)).outcome).toBe("replayed");
    const alternate = await agent.api.registerTasksAgent({
      ...hourly,
      hostAutomationId: "other-tasks-host",
    });
    await expect(
      service.closeOut(context, {
        ...input,
        host: { scheduleId: alternate.schedule.id, expectedVersion: alternate.schedule.version },
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await human.cancelTasksAgent(host.scheduleId, host.expectedVersion);
    await expect(service.closeOut(context, input)).rejects.toMatchObject({ code: "conflict" });
    expect(await closeOutState(task.id)).toEqual(after);
    expect((await human.undoTasksAgentItem(closed.item.id)).item.status).toBe("undone");
    expect((await human.getTask(task.id)).lifecycle).toBe("open");
  });

  it("never closes a task again after the person reopens it in Tasks, and Undo only reverses its own close-out", async () => {
    const { agent, host } = await registered("tasks-reopen");
    const human = await connectHumanFinanceClient(f);
    const task = await human.createTask({ title: "Mail the rent check" } as never);
    const receipt = await mailMessage("Rent", "We received your rent check.");
    const input = {
      host,
      taskId: task.id,
      expectedRevision: task.revision,
      evidence: { kind: "mail_message", id: receipt.id, summary: "The landlord got the check." },
    };
    const closed = await agent.call<{ item: Item }>("close_out_task", input);
    const done = await human.getTask(task.id);
    expect(done.lifecycle).toBe("completed");

    // The person reopens it on the Tasks screen, not with the card's Undo.
    const reopened = await human.reopenTask(task.id, { expectedRevision: done.revision });
    // The same call again is not a replay while the task is open, and changes nothing.
    expect(await agent.refuse("close_out_task", input)).toContain("reopened this task");
    // New evidence never closes it again either.
    const again = await mailMessage("Rent again", "Your rent check cleared.");
    expect(
      await agent.refuse("close_out_task", {
        ...input,
        expectedRevision: reopened.revision,
        evidence: { kind: "mail_message", id: again.id, summary: "The check cleared." },
      }),
    ).toContain("reopened this task");
    expect((await human.getTask(task.id)).lifecycle).toBe("open");
    // Undo on a task already open records it without touching the task.
    expect((await human.undoTasksAgentItem(closed.item.id)).item.status).toBe("undone");
    expect((await human.getTask(task.id)).revision).toBe(reopened.revision);

    // A close-out whose task changed since is not reopened by Undo.
    const other = await human.createTask({ title: "Return the cable box" } as never);
    const dropOff = await mailMessage("Cable", "We received your returned equipment.");
    const second = await agent.call<{ item: Item }>("close_out_task", {
      host,
      taskId: other.id,
      expectedRevision: other.revision,
      evidence: { kind: "mail_message", id: dropOff.id, summary: "The return was logged." },
    });
    const completed = await human.getTask(other.id);
    const open = await human.reopenTask(other.id, { expectedRevision: completed.revision });
    const finished = await human.completeTask(other.id, { expectedRevision: open.revision });
    await expect(human.undoTasksAgentItem(second.item.id)).rejects.toMatchObject({
      status: 409,
    });
    const after = await human.getTask(other.id);
    expect(after).toMatchObject({ lifecycle: "completed", revision: finished.revision });
    expect(
      (await human.listTasksAgentItems()).items.find((item) => item.id === second.item.id)?.status,
    ).toBe("closed");
  });

  it("changes tasks only through its own tools on its exact grant", async () => {
    const agent = await connect();
    const human = await connectHumanFinanceClient(f);
    const task = await human.createTask({ title: "Renew the car registration" } as never);
    const forbidden = { status: 403 };
    await expect(
      agent.api.createTask({ title: "Sneaky", idempotencyKey: crypto.randomUUID() } as never),
    ).rejects.toMatchObject(forbidden);
    await expect(
      agent.api.updateTask(task.id, { title: "Changed", expectedRevision: task.revision }),
    ).rejects.toMatchObject(forbidden);
    await expect(
      agent.api.completeTask(task.id, { expectedRevision: task.revision }),
    ).rejects.toMatchObject(forbidden);
    await expect(
      agent.api.cancelTask(task.id, { expectedRevision: task.revision }),
    ).rejects.toMatchObject(forbidden);
    await expect(
      agent.api.trashTask(task.id, { expectedRevision: task.revision }),
    ).rejects.toMatchObject(forbidden);
    await expect(agent.api.createTaskList({ name: "Agent list" } as never)).rejects.toMatchObject(
      forbidden,
    );
    // Reads still work, and the task is untouched.
    expect((await agent.api.getTask(task.id)).revision).toBe(task.revision);
    expect((await human.getTask(task.id)).lifecycle).toBe("open");
    const tools = (await agent.client.listTools()).tools.map((tool) => tool.name);
    for (const name of ["create_task", "update_task", "complete_task", "cancel_task", "trash_task"])
      expect(tools).not.toContain(name);
    // A broader grant is an ordinary agent and keeps the general Task writes.
    const broader = await f.connectAgent([...tasksHostScopes, "mail:write"] as never);
    expect(
      (
        await broader.api.updateTask(task.id, {
          title: "Renew the registration",
          expectedRevision: task.revision,
        })
      ).title,
    ).toBe("Renew the registration");
  });

  it("asks about stale tasks as yes/no: drop or move the due date, each with Undo", async () => {
    const { agent, host } = await registered("tasks-stale");
    const human = await connectHumanFinanceClient(f);
    const old = await human.createTask({ title: "Clean the garage" } as never);
    const asked = await agent.call<{ outcome: string; item: Item }>("ask_about_stale_task", {
      host,
      taskId: old.id,
      expectedRevision: old.revision,
      reason: "No change since October.",
      proposal: { action: "drop" },
    });
    expect(asked.item).toMatchObject({ kind: "stale", action: "drop", status: "pending" });
    const post = (await human.getTasksChat()).messages.at(-1);
    expect(post?.text).toContain("Drop “Clean the garage”?");
    expect(
      (
        await agent.call<{ outcome: string }>("ask_about_stale_task", {
          host,
          taskId: old.id,
          expectedRevision: old.revision,
          reason: "No change since October.",
          proposal: { action: "drop" },
        })
      ).outcome,
    ).toBe("replayed");
    // Yes drops (cancels) it; nothing is deleted. Undo reopens it and the card waits again.
    const dropped = await human.answerTasksAgentItem(asked.item.id, {
      answer: "yes",
      expectedRevision: 1,
    });
    expect(dropped.outcome).toBe("applied");
    expect((await human.getTask(old.id)).lifecycle).toBe("cancelled");
    expect((await human.undoTasksAgentItem(asked.item.id)).item.status).toBe("pending");
    expect((await human.getTask(old.id)).lifecycle).toBe("open");
    // The person changes the task: the question no longer applies.
    const edited = await human.getTask(old.id);
    await human.updateTask(old.id, {
      notes: "Doing it this weekend",
      expectedRevision: edited.revision,
    });
    const listed = (await human.listTasksAgentItems()).items.find((i) => i.id === asked.item.id);
    expect(listed?.status).toBe("expired");
    expect(
      (
        await human.answerTasksAgentItem(asked.item.id, {
          answer: "yes",
          expectedRevision: listed!.revision,
        })
      ).outcome,
    ).toBe("stale");
    expect((await human.getTask(old.id)).lifecycle).toBe("open");

    // Move the due date: yes moves it, Undo puts the old one back.
    const due = inDays(-20);
    const late = await human.createTask({ title: "File expenses", dueAt: due } as never);
    await agent.refuse("ask_about_stale_task", {
      host,
      taskId: late.id,
      expectedRevision: late.revision,
      reason: "Three weeks overdue.",
      proposal: { action: "reschedule", dueAt: inDays(-1) },
    });
    const newDue = inDays(5);
    const move = await agent.call<{ item: Item }>("ask_about_stale_task", {
      host,
      taskId: late.id,
      expectedRevision: late.revision,
      reason: "Three weeks overdue.",
      proposal: { action: "reschedule", dueAt: newDue },
    });
    expect(move.item).toMatchObject({ action: "reschedule", dueAt: newDue });
    await human.answerTasksAgentItem(move.item.id, { answer: "yes", expectedRevision: 1 });
    expect(Date.parse((await human.getTask(late.id)).dueAt!)).toBe(Date.parse(newDue));
    await human.undoTasksAgentItem(move.item.id);
    expect(Date.parse((await human.getTask(late.id)).dueAt!)).toBe(Date.parse(due));
    // No keeps it as it is.
    const kept = await human.answerTasksAgentItem(move.item.id, {
      answer: "no",
      expectedRevision: 3,
    });
    expect(kept.item.status).toBe("declined");
    expect(Date.parse((await human.getTask(late.id)).dueAt!)).toBe(Date.parse(due));

    // Another owner's task is never asked about.
    const theirs = await f.connectAgent(["tasks:read", "tasks:write"], {
      ownerId: f.otherOwner.id,
    });
    const foreign = await theirs.api.createTask({
      title: "Theirs",
      idempotencyKey: crypto.randomUUID(),
    } as never);
    await agent.refuse("ask_about_stale_task", {
      host,
      taskId: foreign.id,
      expectedRevision: 1,
      reason: "Old.",
      proposal: { action: "drop" },
    });
  });

  it("hands the Sunday picks to the Calendar agent", async () => {
    const { agent, host } = await registered("tasks-week");
    const human = await connectHumanFinanceClient(f);
    const a = await human.createTask({ title: "Draft the proposal", estimateMinutes: 90 } as never);
    const b = await human.createTask({ title: "Book flights" } as never);
    const picks = [
      { taskId: a.id, reason: "Due Friday" },
      { taskId: b.id, reason: "Prices go up next week" },
    ];
    const plan = await agent.call<{ weekOf: string; picks: { taskId: string }[] }>(
      "plan_week_tasks",
      { host, weekOf: "2099-12-21", picks },
    );
    expect(plan.picks.map((pick) => pick.taskId)).toEqual([a.id, b.id]);
    // Picking the same again posts nothing new.
    const posts = async () =>
      (
        await f.db
          .select()
          .from(workspaceChatMessages)
          .where(
            and(
              eq(workspaceChatMessages.userId, f.owner.id),
              eq(workspaceChatMessages.workspace, "tasks"),
            ),
          )
      ).filter((m) => m.body.startsWith("For the week of")).length;
    const before = await posts();
    await agent.call("plan_week_tasks", { host, weekOf: "2099-12-21", picks });
    expect(await posts()).toBe(before);

    // Calendar reads the picks on its own grant; it holds no tool that writes Tasks.
    const calendar = await connect([...calendarHostScopes]);
    const read = await calendar.call<{
      plan: { weekOf: string; picks: { title: string; estimateMinutes: number | null }[] };
    }>("list_week_task_picks", { weekOf: "2099-12-21" });
    expect(read.plan.picks).toEqual([
      expect.objectContaining({ title: "Draft the proposal", estimateMinutes: 90 }),
      expect.objectContaining({ title: "Book flights" }),
    ]);
    // A completed pick drops out of what Calendar schedules.
    await human.completeTask(b.id, {});
    expect((await human.getWeekTaskPicks()).plan?.picks.map((pick) => pick.taskId)).toEqual([a.id]);
    // A closed or someone else's task can't be picked.
    await agent.refuse("plan_week_tasks", { host, weekOf: "2099-12-28", picks });
    const tools = (await calendar.client.listTools()).tools.map((tool) => tool.name);
    for (const name of ["plan_week_tasks", "close_out_task", "create_task"])
      expect(tools).not.toContain(name);
  });

  it("refuses what it can't stand behind and keeps Undo honest", async () => {
    const { agent, host } = await registered("tasks-edges");
    const human = await connectHumanFinanceClient(f);
    const missing = crypto.randomUUID();
    await expect(human.undoTasksAgentItem(missing)).rejects.toMatchObject({ status: 404 });
    expect((await human.getWeekTaskPicks("2099-01-05")).plan).toBeNull();
    // An empty week records the plan and posts nothing.
    expect(
      await agent.call<{ picks: unknown[] }>("plan_week_tasks", {
        host,
        weekOf: "2099-01-05",
        picks: [],
      }),
    ).toMatchObject({ weekOf: "2099-01-05", picks: [] });

    // Evidence must exist and be the person's own.
    const task = await human.createTask({ title: "Return the library books" } as never);
    for (const kind of ["mail_message", "calendar_event", "reminder"])
      expect(
        await agent.refuse("close_out_task", {
          host,
          taskId: task.id,
          expectedRevision: task.revision,
          evidence: { kind, id: missing, summary: "Done." },
        }),
      ).toContain("wasn’t found");
    expect((await human.getTask(task.id)).lifecycle).toBe("open");

    // A close-out has nothing to answer; the same revision is asked about once.
    const receipt = await mailMessage("Library", "Your books were returned.");
    const closed = await agent.call<{ item: Item }>("close_out_task", {
      host,
      taskId: task.id,
      expectedRevision: task.revision,
      evidence: { kind: "mail_message", id: receipt.id, summary: "The library logged the return." },
    });
    await expect(
      human.answerTasksAgentItem(closed.item.id, { answer: "yes", expectedRevision: 1 }),
    ).rejects.toMatchObject({ status: 400 });
    // A stale question needs an open task.
    const reread = await human.getTask(task.id);
    expect(
      await agent.refuse("ask_about_stale_task", {
        host,
        taskId: task.id,
        expectedRevision: reread.revision,
        reason: "Old.",
        proposal: { action: "drop" },
      }),
    ).toContain("isn’t open");
    // Undo can't bring back a task the person cancelled or trashed since.
    await human.reopenTask(task.id, { expectedRevision: reread.revision });
    const open = await human.getTask(task.id);
    await human.cancelTask(task.id, { expectedRevision: open.revision });
    await f.db
      .update(tasksAgentItemsTable)
      .set({ status: "closed" })
      .where(eq(tasksAgentItemsTable.id, closed.item.id));
    await expect(human.undoTasksAgentItem(closed.item.id)).rejects.toMatchObject({ status: 409 });
    const cancelled = await human.getTask(task.id);
    await human.trashTask(task.id, { expectedRevision: cancelled.revision });
    await expect(human.undoTasksAgentItem(closed.item.id)).rejects.toMatchObject({ status: 409 });

    const old = await human.createTask({ title: "Sort photos" } as never);
    const first = {
      host,
      taskId: old.id,
      expectedRevision: old.revision,
      reason: "No change in months.",
      proposal: { action: "drop" },
    };
    const asked = await agent.call<{ item: Item }>("ask_about_stale_task", first);
    expect(
      await agent.refuse("ask_about_stale_task", { ...first, reason: "Different words." }),
    ).toContain("already asked");

    // An answer can be undone only within the window, and only while the task is as it left it.
    await human.answerTasksAgentItem(asked.item.id, { answer: "no", expectedRevision: 1 });
    f.advanceTime(3 * 60_000);
    await expect(human.undoTasksAgentItem(asked.item.id)).rejects.toMatchObject({ status: 409 });
    const message = await mailMessage("Dentist", "Please call to book a cleaning.");
    const card = await agent.call<{ item: Item }>("suggest_task_from_mail", {
      host,
      mailMessageId: message.id,
      task: { title: "Book a cleaning" },
      evidence: { summary: "The dentist asked you to call." },
    });
    const yes = await human.answerTasksAgentItem(card.item.id, {
      answer: "yes",
      expectedRevision: 1,
    });
    const added = await human.getTask(yes.item.taskId!);
    await human.updateTask(added.id, { notes: "Called", expectedRevision: added.revision });
    await expect(human.undoTasksAgentItem(card.item.id)).rejects.toMatchObject({ status: 409 });
    expect((await human.getTask(added.id)).lifecycle).toBe("open");
  });
});
