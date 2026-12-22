import { createHash } from "node:crypto";
import { projectMembers, reminders, tasksAgentItems, users } from "@personal-os/database";
import {
  createTaskInputSchema,
  createTaskListInputSchema,
  createTaskProjectInputSchema,
  tasksHostScopes,
} from "@personal-os/domain";
import { eq } from "drizzle-orm";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";
import { connectHumanFinanceClient } from "./human-finance.js";

describe("Tasks and Reminders through MCP", () => {
  let f: WorkspaceFixture;
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture();
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });
  it.each([false, true])(
    "preserves direct scoped task lifecycles with bypass=%s",
    async (bypass) => {
      await f.setBypass(bypass);
      const { client } = await f.connectAgent([
        "tasks:read",
        "tasks:write",
        "reminders:read",
        "reminders:write",
      ]);
      async function call(name: string, args: Record<string, unknown> = {}) {
        const r = await client.callTool({ name, arguments: args });
        expect(r.isError, JSON.stringify(r)).not.toBe(true);
        return (r.structuredContent as { result: Record<string, unknown> }).result;
      }
      const list = await call("create_task_list", {
        name: `Agent work ${bypass}`,
        idempotencyKey: crypto.randomUUID(),
      });
      const project = await call("create_task_project", {
        name: "Parity",
        listId: list.id,
        idempotencyKey: crypto.randomUUID(),
      });
      let task = await call("create_task", {
        title: "Agent fixture task",
        listId: list.id,
        projectId: project.id,
        idempotencyKey: crypto.randomUUID(),
      });
      task = await call("update_task", {
        id: task.id,
        expectedRevision: task.revision,
        title: "Edited task",
      });
      for (const name of [
        "complete_task",
        "reopen_task",
        "cancel_task",
        "reopen_task",
        "trash_task",
        "restore_task",
      ])
        task = await call(name, { id: task.id, expectedRevision: task.revision });
      expect(await call("get_task", { id: task.id })).toMatchObject({
        title: "Edited task",
        lifecycle: "open",
        deletedAt: null,
      });
      const repeating = await call("create_task", {
        title: "Water the ferns",
        idempotencyKey: crypto.randomUUID(),
        recurrence: {
          basis: "calendar",
          frequency: "daily",
          interval: 1,
          startsOn: "2026-01-01",
          timeZone: "UTC",
        },
      });
      expect(
        await call("skip_task_occurrence", {
          id: repeating.id,
          expectedRevision: repeating.revision,
        }),
      ).toMatchObject({
        next: { lifecycle: "open", title: "Water the ferns" },
        task: { lifecycle: "cancelled" },
      });
      expect(await call("list_shared_projects")).toEqual([]);
      const unshared = await client.callTool({
        name: "assign_task",
        arguments: { assigneeUserId: null, expectedRevision: task.revision, id: task.id },
      });
      expect(unshared.isError).toBe(true);
      const second = await call("create_task_list", {
        name: `Destination ${bypass}`,
        idempotencyKey: crypto.randomUUID(),
      });
      const preview = await call("preview_task_move", {
        id: task.id,
        expectedRevision: task.revision,
        destinationListId: second.id,
      });
      task = await call("move_task", {
        id: task.id,
        expectedRevision: task.revision,
        destinationListId: second.id,
        previewToken: preview.previewToken,
      });
      expect(task).toMatchObject({ listId: second.id, projectId: null });
      let reminder = await call("create_reminder", {
        title: "Reminder fixture",
        dueAt: "2026-10-11T14:00:00Z",
        timezone: "America/New_York",
      });
      expect(await call("get_reminder", { id: reminder.id })).toMatchObject({
        title: "Reminder fixture",
      });

      const reminderId = reminder.id;
      f.advanceTime(1000);
      reminder = await call("update_reminder", {
        id: reminderId,
        expectedUpdatedAt: reminder.updatedAt,
        notes: "Verified persistence",
        priority: "high",
      });
      for (const completed of [true, false]) {
        f.advanceTime(1000);
        reminder = await call("complete_reminder", {
          id: reminderId,
          expectedUpdatedAt: reminder.updatedAt,
          completed,
        });
      }
      f.advanceTime(1000);
      reminder = await call("delete_reminder", {
        id: reminderId,
        expectedUpdatedAt: reminder.updatedAt,
      });
      f.advanceTime(1000);
      reminder = await call("restore_reminder", {
        id: reminderId,
        expectedUpdatedAt: reminder.updatedAt,
      });
      expect(reminder).toMatchObject({
        notes: "Verified persistence",
        priority: "high",
        completedAt: null,
      });
      let currentProject = await call("get_task_project", { id: project.id });
      currentProject = await call("update_task_project", {
        id: project.id,
        expectedRevision: currentProject.revision,
        name: "Reviewed parity",
      });
      const projectPreview = await call("preview_task_project_move", {
        id: project.id,
        expectedRevision: currentProject.revision,
        destinationListId: second.id,
      });
      currentProject = await call("move_task_project", {
        id: project.id,
        expectedRevision: currentProject.revision,
        destinationListId: second.id,
        previewToken: projectPreview.previewToken,
      });
      currentProject = await call("complete_task_project", {
        id: project.id,
        expectedRevision: currentProject.revision,
      });
      expect(currentProject).toMatchObject({ lifecycle: "completed", listId: second.id });
      currentProject = await call("archive_task_project", {
        id: project.id,
        expectedRevision: currentProject.revision,
      });
      let oldList = await call("get_task_list", { id: list.id });
      oldList = await call("update_task_list", {
        id: list.id,
        expectedRevision: oldList.revision,
        name: `Empty source ${bypass}`,
      });
      await call("archive_task_list", { id: list.id, expectedRevision: oldList.revision });

      const cancelledProject = await call("create_task_project", {
        name: "Cancelled fixture",
        listId: second.id,
        idempotencyKey: crypto.randomUUID(),
      });
      expect(
        await call("cancel_task_project", {
          id: cancelledProject.id,
          expectedRevision: cancelledProject.revision,
        }),
      ).toMatchObject({ lifecycle: "cancelled" });
      await call("preview_overdue_reminder_deferral", {
        overdueBefore: "2026-10-11T15:00:00Z",
        proposedDueAt: "2026-10-13T12:00:00Z",
        timezone: "America/New_York",
      });
      const attention = await call("create_reminder_attention_item", {
        reminderId,
        title: "Follow up",
        summary: "Fixture obligation",
        kind: "follow_up",
      });
      expect(attention).toMatchObject({ title: "Follow up" });
      const mixed = await call("list_task_workspace", {});
      expect(JSON.stringify(mixed)).toContain("Edited task");
      expect(JSON.stringify(mixed)).toContain("Reminder fixture");
      const alien = await f.connectAgent(["tasks:read"], { ownerId: f.otherOwner.id });
      expect(
        (await alien.client.callTool({ name: "get_task", arguments: { id: task.id } })).isError,
      ).toBe(true);
    },
  );

  it("keeps a shared Task's private slot out of a third member's filters and MCP results", async () => {
    const [peer] = await f.db
      .insert(users)
      .values({
        displayName: "Peer",
        email: "peer@example.com",
        passwordHash: "unused",
        planningTimezone: "America/New_York",
      })
      .returning();
    if (!peer) throw new Error("Missing peer");
    const connect = (ownerId: string) =>
      f.connectAgent(["tasks:read", "tasks:write", "reminders:read"], { ownerId });
    const owner = await connect(f.owner.id);
    const member = await connect(f.otherOwner.id);
    const third = await connect(peer.id);
    const list = await owner.api.createTaskList(
      createTaskListInputSchema.parse({
        name: "Shared work",
        idempotencyKey: crypto.randomUUID(),
      }),
    );
    const { id: projectId } = await owner.api.createTaskProject(
      createTaskProjectInputSchema.parse({
        listId: list.id,
        name: "Shared move",
        idempotencyKey: crypto.randomUUID(),
      }),
    );
    await f.db.insert(projectMembers).values(
      [peer.id, f.otherOwner.id].map((memberUserId) => ({
        memberUserId,
        projectId,
        ownerUserId: f.owner.id,
        joinedAt: new Date("2026-10-10T12:00:00Z"),
      })),
    );
    const dueAt = "2026-10-15T19:00:00.000Z";
    const { id, revision } = await owner.api.createTask(
      createTaskInputSchema.parse({
        title: "Collect keys",
        projectId,
        listId: list.id,
        dueAt,
        idempotencyKey: crypto.randomUUID(),
      }),
    );
    let expectedRevision = revision;
    for (const [planner, other, assigneeUserId, scheduledAt] of [
      [member, owner, f.otherOwner.id, "2026-10-11T17:00:00.000Z"],
      [owner, member, f.owner.id, "2026-10-12T16:00:00.000Z"],
    ] as const) {
      const assigned = await owner.api.assignTask(id, { assigneeUserId, expectedRevision });
      expect(assigned.scheduledAt).toBeNull();
      const planned = await planner.api.updateTask(id, {
        scheduledAt,
        expectedRevision: assigned.revision,
      });
      expectedRevision = planned.revision;
      const window = { projectId, scheduledAfter: scheduledAt, scheduledBefore: scheduledAt };
      expect((await third.api.listTasks(window)).items).toEqual([]);
      for (const viewer of [third, other, planner]) {
        const visible = viewer === planner;
        const expected = {
          id,
          dueAt,
          scheduledAt: visible ? scheduledAt : null,
          legacyStatus: visible ? "scheduled" : "inbox",
        };
        expect(await viewer.api.getTask(id)).toMatchObject(expected);
        const call = async (name: string, args: Record<string, unknown>) => {
          const result = await viewer.client.callTool({ name, arguments: args });
          expect(result.isError, JSON.stringify(result)).not.toBe(true);
          const content = result.structuredContent;
          if (!content || typeof content !== "object" || !("result" in content)) {
            throw new Error(`${name} returned no structured MCP result`);
          }
          return content.result;
        };
        expect(await call("get_task", { id })).toMatchObject(expected);
        expect(await call("list_tasks", window)).toMatchObject({
          items: visible ? [expected] : [],
        });
        expect(
          await call("list_task_workspace", { ...window, reserved: "scheduled" }),
        ).toMatchObject({
          total: visible ? 1 : 0,
          items: visible ? [{ record: expected }] : [],
        });
      }
    }

    const slotOnly = { scheduledAt: "2026-10-13T16:00:00.000Z", timezone: "Asia/Tokyo" };
    await owner.api.updateTask(id, { ...slotOnly, dueAt: null, expectedRevision });
    expect(await owner.api.getTask(id)).toMatchObject(slotOnly);
    for (const viewer of [member, third]) {
      const response = await viewer.client.callTool({ name: "get_task", arguments: { id } });
      expect(response.isError).not.toBe(true);
      expect(response.structuredContent).toMatchObject({
        result: { id, scheduledAt: null, timezone: null, legacyStatus: "inbox" },
      });
      expect(JSON.stringify(response)).not.toContain(slotOnly.timezone);
    }
  });

  it("keeps the assignee's private slot zone out of the owner's stale card and channel", async () => {
    const owner = await connectHumanFinanceClient(f);
    const planner = await connectHumanFinanceClient({ ...f, owner: f.otherOwner });
    const list = await owner.createTaskList(createTaskListInputSchema.parse({ name: "Handover" }));
    const project = await owner.createTaskProject(
      createTaskProjectInputSchema.parse({ listId: list.id, name: "Packing" }),
    );
    const link = await owner.createProjectInviteLink(project.id);
    await planner.acceptProjectInvite({ token: link.token });
    const task = await owner.createTask(
      createTaskInputSchema.parse({ title: "Pack boxes", listId: list.id, projectId: project.id }),
    );
    await owner.assignTask(task.id, { assigneeUserId: f.otherOwner.id });
    const planned = await planner.updateTask(task.id, {
      scheduledAt: "2026-10-13T12:00:00.000Z",
      timezone: "Asia/Tokyo",
    });
    expect(planned.timezone).toBe("Asia/Tokyo");
    const agent = await f.connectAgent([...tasksHostScopes]);
    const { schedule } = await agent.api.registerTasksAgent({
      hostSurface: "codex_desktop",
      hostAutomationId: "tasks-private-zone",
      trigger: {
        type: "recurring",
        recurrence: { type: "interval", everyMinutes: 60, timeZone: "UTC" },
      },
      nextExpectedAt: "2099-10-11T16:00:00Z",
    });
    // Tuesday UTC, Wednesday in the planner's private zone.
    const question = (expectedRevision: number, taskId = task.id) => ({
      taskId,
      expectedRevision,
      reason: "Still open",
      proposal: { action: "reschedule", dueAt: "2026-10-13T20:00:00.000Z" },
    });
    const request = (expectedRevision: number, taskId = task.id) =>
      agent.client.callTool({
        name: "ask_about_stale_task",
        arguments: {
          host: { scheduleId: schedule.id, expectedVersion: schedule.version },
          ...question(expectedRevision, taskId),
        },
      });
    const ask = async (expectedRevision: number, taskId = task.id) => {
      const response = await request(expectedRevision, taskId);
      expect(response.isError, JSON.stringify(response)).not.toBe(true);
      const card = (await owner.listTasksAgentItems()).items.find(
        (item) => item.taskId === taskId && item.status === "pending",
      );
      if (!card) throw new Error("Expected a pending reschedule card");
      expect(response.structuredContent).toMatchObject({
        result: { item: { id: card.id, timezone: card.timezone } },
      });
      return card;
    };
    const answer = (card: { id: string; revision: number }) =>
      owner.answerTasksAgentItem(card.id, { answer: "yes", expectedRevision: card.revision });

    const refusal = {
      isError: true,
      structuredContent: {
        error: {
          code: "conflict",
          message: "Set the first deadline for this task in Tasks.",
        },
      },
    };
    const refused = await request(planned.revision);
    expect(refused).toMatchObject(refusal);
    expect(JSON.stringify(refused)).not.toContain("Asia/Tokyo");
    expect((await owner.listTasksAgentItems()).items).toEqual([]);
    expect((await owner.getTasksChat()).messages).toEqual([]);

    // Legacy pending cards may already contain an assignee's zone.
    const legacyCard = async (revision: number) =>
      f.db.insert(tasksAgentItems).values({
        kind: "stale",
        userId: f.owner.id,
        taskId: task.id,
        title: task.title,
        taskRevision: revision,
        dedupeKey: `stale:${task.id}:${revision}`,
        inputFingerprint: createHash("sha256")
          .update(JSON.stringify(question(revision)))
          .digest("hex"),
        proposal: { ...question(revision).proposal, timezone: "Asia/Tokyo" },
      });
    await legacyCard(planned.revision);
    const [card] = (await owner.listTasksAgentItems()).items;
    if (!card) throw new Error("Legacy card missing");
    expect(card).toMatchObject({ action: "reschedule", status: "expired", timezone: null });
    for (const choice of ["yes", "no"] as const) {
      expect(
        await owner.answerTasksAgentItem(card.id, {
          answer: choice,
          expectedRevision: card.revision,
        }),
      ).toMatchObject({ outcome: "stale", item: { status: "expired", timezone: null } });
    }
    await f.db
      .update(tasksAgentItems)
      .set({ status: "declined" })
      .where(eq(tasksAgentItems.id, card.id));
    const declined = { id: card.id, status: "declined", timezone: null };
    expect((await owner.listTasksAgentItems()).items).toMatchObject([declined]);
    expect((await request(planned.revision)).structuredContent).toMatchObject({
      result: { outcome: "replayed", item: declined },
    });
    expect(await planner.getTask(task.id)).toEqual(planned);
    const unplanned = await planner.updateTask(task.id, { scheduledAt: null });
    expect(await request(unplanned.revision)).toMatchObject(refusal);
    expect((await owner.getTasksChat()).messages).toEqual([]);

    const deadline = { dueAt: "2026-10-13T11:00:00.000Z", timezone: "America/New_York" };
    const dated = await owner.updateTask(task.id, deadline);
    const shared = await ask(dated.revision);
    expect(shared.timezone).toBe(deadline.timezone);
    expect((await owner.getTasksChat()).messages.at(-1)?.text).toContain("Tue, Oct 13");
    expect((await answer(shared)).outcome).toBe("applied");
    await owner.undoTasksAgentItem(shared.id);
    expect(await owner.getTask(task.id)).toMatchObject(deadline);

    await owner.assignTask(task.id, { assigneeUserId: f.owner.id });
    const slot = { scheduledAt: planned.scheduledAt, timezone: "Asia/Tokyo" };
    const mine = await owner.updateTask(task.id, { dueAt: null, ...slot });
    const messages = (await owner.getTasksChat()).messages;
    const items = (await owner.listTasksAgentItems()).items;
    expect(await request(mine.revision)).toMatchObject(refusal);
    expect((await owner.getTasksChat()).messages).toEqual(messages);
    expect((await owner.listTasksAgentItems()).items).toEqual(items);
    await legacyCard(mine.revision);
    const stale = await request(mine.revision);
    expect(stale.structuredContent).toMatchObject({
      result: { outcome: "replayed", item: { status: "expired", timezone: null } },
    });
    const [legacy] = await f.db
      .select()
      .from(tasksAgentItems)
      .where(eq(tasksAgentItems.dedupeKey, `stale:${task.id}:${mine.revision}`));
    if (!legacy) throw new Error("Legacy private-zone card missing");
    expect(await answer(legacy)).toMatchObject({
      outcome: "stale",
      item: { status: "expired", timezone: null },
    });
    expect(await owner.getTask(task.id)).toMatchObject({ dueAt: null, ...slot });

    // No Project zone is lost on this path. Older answered cards may have saved
    // an explicit zone, explicit null, or just the old deadline.
    for (const zone of [null, "Asia/Tokyo", "legacy"] as const) {
      const before = await owner.updateTask(task.id, { timezone: null });
      const fresh = await ask(before.revision);
      expect(fresh.timezone).toBeNull();
      expect((await answer(fresh)).outcome).toBe("applied");
      expect((await planner.getTask(task.id)).timezone).toBeNull();
      const [saved] = await f.db
        .select()
        .from(tasksAgentItems)
        .where(eq(tasksAgentItems.id, fresh.id));
      expect(saved?.previous).toEqual({ dueAt: null, timezone: null });
      if (zone !== null) {
        const previous = zone === "legacy" ? { dueAt: null } : { dueAt: null, timezone: zone };
        await f.db
          .update(tasksAgentItems)
          .set({ previous })
          .where(eq(tasksAgentItems.id, fresh.id));
        if (zone === "legacy")
          await f.db
            .update(reminders)
            .set({ timezone: "Europe/Paris" })
            .where(eq(reminders.id, task.id));
      }
      await owner.undoTasksAgentItem(fresh.id);
      expect(await owner.getTask(task.id)).toMatchObject({
        dueAt: null,
        scheduledAt: planned.scheduledAt,
        timezone: zone === "legacy" ? "Europe/Paris" : zone,
      });
      expect((await planner.getTask(task.id)).timezone).toBeNull();
    }

    const personal = await owner.createTask(
      createTaskInputSchema.parse({ title: "My own packing", ...slot }),
    );
    const personalCard = await ask(personal.revision, personal.id);
    expect(personalCard.timezone).toBe(slot.timezone);
    expect((await owner.getTasksChat()).messages.at(-1)?.text).toContain("Wed, Oct 14");
    expect((await answer(personalCard)).outcome).toBe("applied");
    expect(await owner.getTask(personal.id)).toMatchObject({
      ...slot,
      dueAt: question(personal.revision).proposal.dueAt,
    });
    await owner.undoTasksAgentItem(personalCard.id);
    expect(await owner.getTask(personal.id)).toMatchObject({ ...slot, dueAt: null });
  });
});
