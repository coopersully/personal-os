import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  users,
} from "@personal-os/database";
import {
  type AccessScope,
  createTaskInputSchema,
  updateTaskInputSchema,
} from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createTaskImportService } from "./task-import-service.js";
import { createTaskService } from "./task-service.js";
import type { Principal } from "./types.js";

describe.sequential("Apple Reminders copy", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let tasks: ReturnType<typeof createTaskService>;
  const now = () => new Date("2026-12-18T12:00:00Z");
  const as = (userId: string) => ({
    principal: {
      actorType: "user",
      actorId: userId,
      userId,
      scopes: new Set<AccessScope>(["tasks:read", "tasks:write"]),
    } satisfies Principal,
    requestId: crypto.randomUUID(),
  });
  const owner = as(crypto.randomUUID());
  const other = as(crypto.randomUUID());
  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    await database.pool.query(
      await readFile(new URL("./task-import.test-support.sql", import.meta.url), "utf8"),
    );
    await database.db.insert(users).values(
      [owner, other].map(({ principal: { userId } }) => ({
        id: userId,
        displayName: "Test",
        email: `${userId}@example.com`,
        passwordHash: "unused",
        planningTimezone: "UTC",
      })),
    );
    tasks = createTaskService({ db: database.db, movePreviewSecret: "unused", now });
  }, 240_000);
  afterAll(async () => {
    await database?.close();
    await container?.stop();
  }, 60_000);

  const item = () => ({
    key: crypto.randomUUID(),
    title: "Renew permit",
    completed: false as const,
    version: "v1",
  });
  const snapshot = () => ({
    runId: crypto.randomUUID(),
    provider: "apple_reminders" as const,
    accountId: crypto.randomUUID(),
    items: [item()],
  });
  const adapter = (
    authorize: Parameters<typeof createTaskImportService>[0]["authorize"] = async () => ({}),
  ) => createTaskImportService({ db: database.db, movePreviewSecret: "unused", now, authorize });
  const newRun = () => ({ runId: crypto.randomUUID() });

  it("keeps the same source key and title distinct across provider accounts and owners", async () => {
    const input = snapshot();
    const home = await adapter().copy(input, owner);
    const work = await adapter().copy(
      { ...input, ...newRun(), accountId: crypto.randomUUID() },
      owner,
    );
    const someoneElse = await adapter().copy(input, other);
    expect(new Set([home, work, someoneElse].map((r) => r.items[0]?.taskId)).size).toBe(3);
    expect(new Set([home, work, someoneElse].map((r) => r.items[0]?.occurrenceId)).size).toBe(3);
    expect(home.items[0]).toMatchObject({ outcome: "created", taskRevision: 1, version: "v1" });
  });

  it("resumes after revocation and preserves each result beyond create retries", async () => {
    const first = item();
    const second = item();
    const input = { ...snapshot(), items: [first, second] };
    const interrupted = adapter(async (binding, key) => {
      expect(binding).toEqual({
        userId: owner.principal.userId,
        provider: input.provider,
        accountId: input.accountId,
      });
      if (key === second.key) throw new Error("Access revoked");
      return {};
    });
    await expect(interrupted.copy(input, owner)).rejects.toThrow("Access revoked");
    const stored = await database.pool.query(
      "SELECT cursor, task_id, occurrence_id FROM task_import_runs JOIN task_import_items USING(user_id, run_id) WHERE run_id=$1",
      [input.runId],
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0].cursor).toBe(1);
    await expect(
      adapter().copy({ ...input, items: [{ ...second, title: "Changed" }, first] }, owner),
    ).rejects.toMatchObject({ code: "conflict" });
    const resumed = await adapter(async (_, key) => {
      expect(key).not.toBe(first.key);
      return {};
    }).copy({ ...input, items: [second, first] }, owner);
    expect(resumed.items.map((i) => i.outcome)).toEqual(["created", "created"]);
    expect(resumed.items[0]).toMatchObject({
      taskId: stored.rows[0].task_id,
      occurrenceId: stored.rows[0].occurrence_id,
    });
    expect(await adapter().copy(input, owner)).toEqual(resumed);
    const again = await adapter().copy({ ...input, ...newRun() }, owner);
    expect(again.items).toEqual(resumed.items.map((row) => ({ ...row, outcome: "unchanged" })));
  });

  it("retains the local edit, source history and original occurrence across a deliberate conflict", async () => {
    const original = item();
    const input = { ...snapshot(), items: [original] };
    const before = await adapter().copy(input, owner);
    const id = before.items[0]?.taskId ?? "";
    await tasks.update(
      id,
      updateTaskInputSchema.parse({ title: "Keep my edit", expectedRevision: 1 }),
      owner,
    );
    const changed = { ...original, title: "Remote edit", version: "v2" };
    const after = await adapter().copy({ ...input, ...newRun(), items: [changed] }, owner);
    expect(after.items).toEqual([
      { ...before.items[0], version: "v2", outcome: "conflict", taskRevision: 2 },
    ]);
    expect(await tasks.get(id, owner.principal.userId)).toMatchObject({
      title: "Keep my edit",
      revision: 2,
    });
    expect(await adapter().copy(input, owner)).toEqual(before);
    const history = await database.pool.query(
      "SELECT source_version, outcome, task_revision FROM task_import_items WHERE user_id=$1 AND task_id=$2 ORDER BY task_revision",
      [owner.principal.userId, id],
    );
    expect(history.rows).toEqual([
      { source_version: "v1", outcome: "created", task_revision: 1 },
      { source_version: "v2", outcome: "conflict", task_revision: 2 },
    ]);
  });

  it("copies open rows once with no Apple alerts or recurrence, leaving completed work out", async () => {
    const first = { ...item(), dueAt: "2026-12-20T23:59:00Z", timezone: "UTC", notes: "Original" };
    const input = { ...snapshot(), items: [first, { ...item(), completed: true as const }] };
    const result = await adapter().copy(input, owner);
    expect(result.items[1]).toMatchObject({ taskId: null, occurrenceId: null, outcome: "skipped" });
    const task = await tasks.get(result.items[0]?.taskId ?? "", owner.principal.userId);
    expect(task).toMatchObject({
      lifecycle: "open",
      activeReminder: false,
      scheduledAt: null,
      dueAt: "2026-12-20T23:59:00.000Z",
      notes: first.notes,
    });
    const unsupported = { ...item(), recurrence: "daily" };
    await expect(
      adapter().copy({ ...input, ...newRun(), items: [first, unsupported] }, owner),
    ).rejects.toThrow();
    await expect(
      adapter().copy({ ...input, ...newRun(), items: [first, first] }, owner),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("reuses a verified onboarding copy without granting access to another owner", async () => {
    const original = item();
    const old = await tasks.create(
      createTaskInputSchema.parse({ idempotencyKey: original.key, title: original.title }),
      owner,
    );
    const input = { ...snapshot(), items: [original] };
    const bound = adapter(async () => ({ legacyTaskId: old.id }));
    await expect(bound.copy(input, other)).rejects.toMatchObject({ code: "conflict" });
    await expect(adapter().copy(input, owner)).rejects.toMatchObject({ code: "conflict" });
    const adopted = await bound.copy(input, owner);
    await expect(
      bound.copy({ ...input, ...newRun(), accountId: crypto.randomUUID() }, owner),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(adopted.items[0]).toMatchObject({ taskId: old.id, outcome: "unchanged" });
    const again = await adapter().copy({ ...input, ...newRun() }, owner);
    expect(again.items).toEqual(adopted.items);
  });

  it("records a conflict when a verified legacy key now has different content", async () => {
    const changed = item();
    const old = await tasks.create(
      createTaskInputSchema.parse({ idempotencyKey: changed.key, title: "Original" }),
      owner,
    );
    const input = { ...snapshot(), items: [changed] };
    const result = await adapter(async () => ({ legacyTaskId: old.id })).copy(input, owner);
    expect(result.items[0]).toMatchObject({ taskId: old.id, outcome: "conflict", version: "v1" });
    const later = await adapter().copy({ ...input, ...newRun() }, owner);
    expect(later.items).toEqual(result.items);
    expect((await tasks.get(old.id, owner.principal.userId)).title).toBe("Original");
  });

  it("rechecks authorization before disclosing committed results, even on replay", async () => {
    const input = snapshot();
    const committed = await adapter().copy(input, owner);
    let checks = 0;
    const denied = adapter(async () => {
      if (++checks === 2) throw new Error("Revoked");
      return {};
    });
    await expect(denied.copy(input, owner)).rejects.toThrow("Revoked");
    expect(await adapter().copy(input, owner)).toEqual(committed);
  });

  it("serializes racing runs and prevents agent copies", async () => {
    const input = snapshot();
    await expect(
      adapter().copy(input, { ...owner, principal: { ...owner.principal, actorType: "agent" } }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const results = await Promise.all(
      [input, { ...input, ...newRun() }].map((r) => adapter().copy(r, owner)),
    );
    expect(results.map((r) => r.items[0]?.outcome).sort()).toEqual(["created", "unchanged"]);
    expect(results[0]?.items[0]?.occurrenceId).toEqual(results[1]?.items[0]?.occurrenceId);
  });
});
