import { randomUUID } from "node:crypto";
import { auditEvents, calendarAccounts, managedMailProfiles } from "@personal-os/database";
import type { SavedMailView, SavedMailViews } from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import { createMcpWorkspaceFixture, type WorkspaceFixture } from "./fixture.js";

const read = "get_saved_mail_views";
const change = "change_mail_view";
type Agent = Awaited<ReturnType<WorkspaceFixture["connectAgent"]>>;

async function call(agent: Agent, name: string, args: Record<string, unknown> = {}) {
  const response = await agent.client.callTool({ name, arguments: args });
  expect(response.isError, JSON.stringify(response)).not.toBe(true);
  expect(response.structuredContent).toMatchObject({
    _nohmi: {
      domain: "mail",
      readOnly: name === read,
      policy: name === read ? "read_only" : "approved_rule",
    },
  });
  return (response.structuredContent as { result: SavedMailViews }).result;
}
async function denied(agent: Agent, args: Record<string, unknown>, status: number, name = change) {
  const response = await agent.client.callTool({ name, arguments: args });
  expect(response.isError).toBe(true);
  expect(response.structuredContent).toMatchObject({ error: { status } });
  expect(JSON.stringify(response)).not.toContain("private-term");
  const { code, message } = (
    response.structuredContent as { error: { code: string; message: string } }
  ).error;
  return { code, message };
}

describe.sequential("saved Mail views through authenticated MCP", () => {
  let f: WorkspaceFixture;
  const logs: unknown[] = [];
  beforeAll(async () => {
    f = await createMcpWorkspaceFixture({ log: (entry) => logs.push(entry) });
  }, 120_000);
  afterAll(async () => {
    await f?.close();
  });
  async function account() {
    const id = randomUUID();
    await f.db.insert(calendarAccounts).values({
      id,
      userId: f.owner.id,
      provider: "google",
      label: "Same label",
      mailEnabled: true,
    });
    return id;
  }
  async function stored() {
    const [row] = await f.db
      .select({ saved: sql<SavedMailViews>`${managedMailProfiles.profile}->'savedViews'` })
      .from(managedMailProfiles)
      .where(eq(managedMailProfiles.userId, f.owner.id));
    return row?.saved ?? { revision: 0, views: [] };
  }
  async function history(id: string) {
    return f.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityType, "mail_view"), eq(auditEvents.entityId, id)));
  }
  function makeView(ids: string[], name: string): SavedMailView {
    return {
      id: randomUUID(),
      accountIds: ids,
      name,
      query: "from:private-term@example.test intent:receipt",
    };
  }

  it.each([false, true])(
    "lists all ten, replaces and removes exact revisions with bypass %s",
    async (bypass) => {
      await f.setBypass(bypass);
      const agent = await f.connectAgent(["mail:read", "mail:write"], { credentialKind: "oauth" });
      const ids: [string, string] = [await account(), await account()];
      const views = Array.from({ length: 10 }, (_, index) =>
        makeView(ids, `Private name ${index}`),
      );
      let snapshot = await call(agent, read);
      expect(snapshot).toEqual(await stored());
      for (const view of views) {
        const expectedRevision = snapshot.revision;
        snapshot = await call(agent, change, { expectedRevision, view });
        expect(snapshot.revision).toBe(expectedRevision + 1);
      }
      expect(snapshot.views).toEqual(views);
      expect(await stored()).toEqual(snapshot);
      expect(await call(agent, read)).toEqual(snapshot);
      const first = views[0];
      if (!first) throw new Error("Missing saved search");
      const revised = { ...first, name: "Renamed", accountIds: [ids[1]], query: "has:attachment" };
      const updated = await call(agent, change, {
        expectedRevision: snapshot.revision,
        view: revised,
      });
      expect(updated.views).toEqual([...views.slice(1), revised]);
      await denied(agent, { expectedRevision: snapshot.revision, removeId: first.id }, 409);
      expect(await stored()).toEqual(updated);
      expect(await call(agent, read)).toEqual(updated);
      snapshot = updated;
      for (const { id } of views)
        snapshot = await call(agent, change, { expectedRevision: snapshot.revision, removeId: id });
      expect(await stored()).toEqual({ revision: updated.revision + 10, views: [] });
      expect(snapshot).toEqual(await stored());
      const events = await history(first.id);
      expect(events).toHaveLength(3);
      expect(events.map((e) => e.action).sort()).toEqual([
        "mail.view_created",
        "mail.view_removed",
        "mail.view_updated",
      ]);
      for (const entry of events) {
        expect(entry).toMatchObject({
          actorId: agent.credential.id,
          actorType: "agent",
          userId: f.owner.id,
          requestId: expect.any(String),
          after: { policy: "approved_rule" },
        });
        expect(Object.keys(entry.before ?? {}).sort()).toEqual(["present", "revision"]);
        expect(Object.keys(entry.after ?? {}).sort()).toEqual(["policy", "present", "revision"]);
      }
      for (const forbidden of ["private-term", "Private name", "Renamed", ...ids]) {
        expect(JSON.stringify([events, logs])).not.toContain(forbidden);
      }
    },
  );

  it("enforces scope, read-only discovery, server owner binding and revoked credentials", async () => {
    const unscoped = await f.connectAgent(["tasks:read"]);
    const writeOnly = await f.connectAgent(["mail:write"]);
    const reader = await f.connectAgent(["mail:read"]);
    const readOnly = await f.connectAgent(["mail:read", "mail:write"], { readOnly: true });
    const writer = await f.connectAgent(["mail:read", "mail:write"]);
    const view = makeView([await account()], "Only mine");
    const before = await stored();
    const input = { expectedRevision: before.revision, view };
    for (const a of [unscoped, writeOnly, reader, readOnly]) {
      const tools = (await a.client.listTools()).tools.map((t) => t.name);
      expect(tools.includes(read)).toBe(a === reader || a === readOnly);
      expect(tools).not.toContain(change);
      if (a !== readOnly)
        await expect(a.api.changeMailView(input)).rejects.toMatchObject({ status: 403 });
      if (a === reader || a === readOnly) expect(await call(a, read)).toEqual(before);
      else await expect(a.api.getSavedMailViews()).rejects.toMatchObject({ status: 403 });
    }
    for (const args of [
      { ...input, userId: f.otherOwner.id },
      { ...input, removeId: view.id },
    ]) {
      expect((await writer.client.callTool({ name: change, arguments: args })).isError).toBe(true);
    }
    expect(
      (await writer.client.callTool({ name: read, arguments: { userId: f.otherOwner.id } }))
        .isError,
    ).toBe(true);
    expect(await stored()).toEqual(before);
    const snapshot = await call(writer, change, input);
    const other = await f.connectAgent(["mail:read", "mail:write"], { ownerId: f.otherOwner.id });
    expect(await call(other, read)).toEqual({ revision: 0, views: [] });
    await denied(other, { expectedRevision: 0, view }, 400);
    await denied(other, { expectedRevision: 0, removeId: view.id }, 404);
    await writer.revoke();
    await denied(writer, {}, 401, read);
    await denied(writer, { expectedRevision: snapshot.revision, removeId: view.id }, 401);
    expect(await stored()).toEqual(snapshot);
  });

  it("rolls back both audit and profile on a failed commit and allows an exact retry", async () => {
    const agent = await f.connectAgent(["mail:read", "mail:write"]);
    const before = await stored();
    const view = makeView([await account()], "Failed change");
    const input = { expectedRevision: before.revision, view };
    const run = f.db.transaction.bind(f.db);
    let rolledBack = false;
    const failure = vi.spyOn(f.db, "transaction").mockImplementation((write, config) =>
      run(async (tx) => {
        const value = await write(tx);
        if (value && typeof value === "object" && "views" in value) {
          const pending = await tx
            .select()
            .from(auditEvents)
            .where(eq(auditEvents.entityId, view.id));
          rolledBack = pending.length === 1;
          throw new Error("Simulated rollback");
        }
        return value;
      }, config),
    );
    try {
      await denied(agent, input, 500);
    } finally {
      failure.mockRestore();
    }
    expect(rolledBack).toBe(true);
    expect(await stored()).toEqual(before);
    expect(await history(view.id)).toEqual([]);
    const saved = await call(agent, change, input);
    expect(saved.views).toContainEqual(view);
    expect(await stored()).toEqual(saved);
    expect(await history(view.id)).toHaveLength(1);
  });

  it("omits a whole unavailable view from both responses and preserves its hidden ID and name", async () => {
    const agent = await f.connectAgent(["mail:read", "mail:write"]);
    const primary = await account(),
      secondary = await account();
    const hidden = makeView([primary, secondary], "Private name hidden");
    const before = await stored();
    const visible = makeView([primary], "Available");
    const opened = await call(agent, change, { expectedRevision: before.revision, view: visible });
    const saved = await call(agent, change, { expectedRevision: opened.revision, view: hidden });
    await f.db
      .update(calendarAccounts)
      .set({
        syncRecovery: "reconnect",
        syncFailureCount: 1,
        syncError: "Grant revoked",
        syncErrorCode: "google_permission_missing",
        syncErrorCategory: "authorization",
      })
      .where(eq(calendarAccounts.id, secondary));
    expect(await call(agent, read)).toEqual({ ...opened, revision: saved.revision });
    await f.db
      .update(calendarAccounts)
      .set({
        mailEnabled: false,
        syncRecovery: null,
        syncFailureCount: 0,
        syncError: null,
        syncErrorCode: null,
        syncErrorCategory: null,
      })
      .where(eq(calendarAccounts.id, secondary));
    const expectedRevision = saved.revision;
    const ordinary = await denied(
      agent,
      { expectedRevision, view: makeView([primary], "New view") },
      400,
    );
    for (const view of [
      { ...visible, id: hidden.id },
      { ...visible, id: hidden.id.toUpperCase() },
      { ...visible, name: hidden.name.toUpperCase() },
      { ...visible, name: "New name" },
      makeView([primary], hidden.name),
    ]) {
      expect(await denied(agent, { expectedRevision, view }, 400)).toEqual(ordinary);
    }
    expect(await denied(agent, { expectedRevision, removeId: hidden.id }, 404)).toEqual(
      await denied(agent, { expectedRevision, removeId: randomUUID() }, 404),
    );
    await denied(agent, { expectedRevision, view: { ...visible, accountIds: [secondary] } }, 400);
    expect(await stored()).toEqual(saved);
    const changed = { ...visible, query: "intent:invoice" };
    const result = await call(agent, change, { expectedRevision, view: changed });
    expect(result).toEqual({ revision: expectedRevision + 1, views: [...before.views, changed] });
    expect(await call(agent, read)).toEqual(result);
    expect((await stored()).views).toEqual([...before.views, hidden, changed]);
    const removed = await call(agent, change, {
      expectedRevision: result.revision,
      removeId: visible.id,
    });
    expect(removed.views).toEqual(before.views);
    expect((await stored()).views).toEqual([...before.views, hidden]);
    await f.db
      .update(calendarAccounts)
      .set({ mailEnabled: true })
      .where(eq(calendarAccounts.id, secondary));
    expect(await call(agent, read)).toEqual(await stored());
    await denied(
      agent,
      { expectedRevision: removed.revision, view: makeView([primary], hidden.name) },
      400,
    );
    expect(
      await call(agent, change, { expectedRevision: removed.revision, view: visible }),
    ).toEqual(await stored());
    expect(JSON.stringify(logs)).not.toContain("private-term");
  });
});
