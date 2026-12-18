import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createDatabaseClient, migrateDatabase, users } from "@personal-os/database";
import type { AccessScope } from "@personal-os/domain";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import { createTaskImportService } from "../../apps/api/src/task-import-service.js";
import { createTaskService } from "../../apps/api/src/task-service.js";
import {
  type AuthorizedOccurrence,
  type PendingDueAlert,
  rehearseTaskOccurrences,
} from "../../packages/domain/src/task-occurrences.js";

type Binding = Exclude<Extract<AuthorizedOccurrence, { kind: "task" }>["binding"], "local" | null>;

it("keeps account-scoped import identities when one deadline moves", async () => {
  const container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  const database = createDatabaseClient(container.getConnectionUri());
  try {
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    await database.pool.query(
      await readFile(
        new URL("../../apps/api/src/task-import.test-support.sql", import.meta.url),
        "utf8",
      ),
    );
    const owner = randomUUID();
    const other = randomUUID();
    await database.db.insert(users).values(
      [owner, other].map((id) => ({
        id,
        email: `${id}@fixture.invalid`,
        displayName: "Fixture",
        passwordHash: "unused",
      })),
    );
    const now = () => new Date("2026-12-18T12:00:00Z");
    const context = {
      principal: {
        actorId: owner,
        actorType: "user" as const,
        userId: owner,
        scopes: new Set<AccessScope>(["tasks:read", "tasks:write"]),
      },
      requestId: randomUUID(),
    };
    const options = { db: database.db, now, movePreviewSecret: "fixture" };
    const tasks = createTaskService(options);
    const key = randomUUID();
    const accounts: [string, string] = [randomUUID(), randomUUID()];
    const imports = createTaskImportService({
      ...options,
      // Fixed grants for the two disposable accounts only.
      async lockGrant(_, binding) {
        if (binding.userId !== owner || !accounts.includes(binding.accountId))
          throw new Error("Unknown fixture account");
        return { copier: "account_bound", revision: 1, allowed: new Map([[key, {}]]) };
      },
    });
    const dueAt = "2026-12-19T13:00:00.000Z";
    async function readBinding(accountId: string, runId: string) {
      const {
        rows: [binding],
      } = await database.pool.query<Binding>(
        `
        SELECT s.user_id AS "userId", s.task_id AS "taskId", s.task_revision AS "taskRevision",
          s.occurrence_id AS "occurrenceId"
        FROM task_import_runs r JOIN task_import_items i USING (user_id, run_id)
        JOIN task_import_sources s ON s.user_id=r.user_id AND s.provider=r.provider
          AND s.account_id=r.account_id AND s.external_id=i.external_id
          AND s.task_id=i.task_id AND s.occurrence_id=i.occurrence_id
        WHERE r.user_id=$1 AND r.account_id=$2 AND r.run_id=$3
          AND r.provider='apple_reminders' AND i.external_id=$4
      `,
        [owner, accountId, runId, key],
      );
      if (!binding) throw new Error("Missing source binding");
      return binding;
    }
    async function copy(accountId: string) {
      const runId = randomUUID();
      const result = await imports.copy(
        {
          runId,
          provider: "apple_reminders",
          accountId,
          items: [
            { key, version: "v1", title: "Renew permit", completed: false, dueAt, timezone: "UTC" },
          ],
        },
        context,
      );
      const binding = await readBinding(accountId, runId);
      expect(result.items).toEqual([
        {
          key,
          version: "v1",
          outcome: "created",
          taskId: binding.taskId,
          taskRevision: 1,
          occurrenceId: binding.occurrenceId,
        },
      ]);
      return { binding, reread: () => readBinding(accountId, runId) };
    }
    const { binding: home, reread: readHome } = await copy(accounts[0]);
    const { binding: work, reread: readWork } = await copy(accounts[1]);
    expect(home.taskId).not.toBe(work.taskId);
    expect(home.occurrenceId).not.toBe(work.occurrenceId);
    await expect(tasks.get(home.taskId, other, true)).rejects.toMatchObject({ code: "not_found" });

    const serverUrl = "https://fixture.invalid";
    async function reconcile(bindings: Binding[], pending: PendingDueAlert[]) {
      const rows = await Promise.all(
        bindings.map(async (binding) => {
          // The service checks the recipient and reads the current revision and deadline.
          // Device permission and preferences are fixed to allow alerts in this rehearsal.
          const task = await tasks.get(binding.taskId, owner, true);
          const ref = {
            owner,
            serverUrl,
            kind: "task" as const,
            id: task.id,
            revision: task.revision,
          };
          return {
            source: { ...ref, binding },
            snapshot: { ...ref, dueAt: task.dueAt, state: task.lifecycle, eligible: true },
          };
        }),
      );
      const result = rehearseTaskOccurrences({
        owner,
        serverUrl,
        device: "ios",
        scopes: ["tasks:read"],
        now: now().getTime(),
        pending,
        sha256: (value) => createHash("sha256").update(value).digest("hex"),
        authorized: rows.map((row) => row.source),
        snapshots: rows.map((row) => row.snapshot),
      });
      expect(result.unresolved).toEqual([]);
      expect(result.plans).toHaveLength(2);
      return result.plans;
    }
    const initial = await reconcile([home, work], []);
    const pending = initial.map((plan) => {
      if (!plan.schedule) throw new Error("Expected a due prompt");
      expect(plan.schedule.dueAt).toBe(dueAt);
      return plan.schedule;
    });
    const original = pending.find((alert) => alert.id === home.taskId);
    if (!original) throw new Error("Missing original alert");
    const moved = "2026-12-20T15:00:00.000Z";
    await tasks.update(home.taskId, { dueAt: moved, expectedRevision: home.taskRevision }, context);
    const stored = await Promise.all([readHome(), readWork()]);
    expect(stored).toEqual([home, work]);
    const after = await reconcile(stored, pending);
    expect(after.find((p) => p.taskId === home.taskId)).toMatchObject({
      occurrenceId: home.occurrenceId,
      cancel: [original.identifier],
      schedule: { ...original, dueAt: moved, revision: 2, occurrenceId: home.occurrenceId },
    });
    expect(after.find((p) => p.taskId === work.taskId)).toMatchObject({
      occurrenceId: work.occurrenceId,
      revision: 1,
      cancel: [],
      schedule: null,
    });
  } finally {
    await database.close();
    await container.stop();
  }
}, 240_000);
