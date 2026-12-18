import { createHash } from "node:crypto";
import { type Database, reminders } from "@personal-os/database";
import { createTaskInputSchema } from "@personal-os/domain";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { requireDatabaseRecord } from "./database.js";
import { AppError } from "./errors.js";
import { createTaskService } from "./task-service.js";
import type { Principal } from "./types.js";

const opaqueId = z.uuid().toLowerCase();
const source = z.object({
  // The bridge hashes EventKit identifiers locally. No native IDs leave the device.
  key: opaqueId,
  version: z.string().min(1).max(256),
});
const open = source
  .extend({
    completed: z.literal(false),
    ...createTaskInputSchema.pick({ title: true, notes: true, dueAt: true, timezone: true }).shape,
  })
  .strict();
const request = z
  .object({
    runId: opaqueId,
    provider: z.literal("apple_reminders"),
    accountId: opaqueId,
    items: z
      .array(
        z.discriminatedUnion("completed", [open, source.extend({ completed: z.literal(true) })]),
      )
      .max(10000),
  })
  .strict();

export type TaskImportRequest = z.input<typeof request>;
type Context = { principal: Principal; requestId: string };
type Binding = Pick<TaskImportRequest, "accountId" | "provider"> & { userId: string };
type Grant = {
  revision: number;
  copier: "onboarding" | "account_bound";
  allowed: ReadonlyMap<string, { legacyTaskId?: string }>;
};
type Options = {
  db: Database;
  now: () => Date;
  movePreviewSecret: string;
  /**
   * Local database reads only. Lock the account policy and requested source
   * grants for share through commit. Throw when the account is inaccessible.
   * Include an old Task ID only for a verified historical account binding.
   *
   * Cutover is mutually exclusive per owner. Disable and drain the onboarding
   * copier (including old clients) before enabling account_bound, and gate the
   * old create path on that same policy. Never run both writers concurrently.
   */
  lockGrant: (tx: Transaction, binding: Binding, keys: readonly string[]) => Promise<Grant>;
};
type Item = {
  key: string;
  version: string;
  outcome: "created" | "unchanged" | "conflict" | "skipped";
  taskId: string | null;
  taskRevision: number | null;
  occurrenceId: string | null;
};
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const digest = (input: unknown) => createHash("sha256").update(JSON.stringify(input)).digest("hex");

async function checkGrant(
  options: Options,
  tx: Transaction,
  binding: Binding,
  keys: readonly string[],
  expectedRevision?: number,
) {
  const grant = await options.lockGrant(tx, binding, keys);
  if (
    grant.copier !== "account_bound" ||
    !Number.isSafeInteger(grant.revision) ||
    (expectedRevision !== undefined && grant.revision !== expectedRevision) ||
    keys.some((key) => !grant.allowed.has(key))
  ) {
    throw new AppError("forbidden", "Reminder access or the active copier changed.");
  }
  return grant;
}

async function copyOpen(
  tx: Transaction,
  options: Options,
  context: Context,
  binding: Binding,
  row: z.output<typeof open>,
  fingerprint: string,
  legacyTaskId?: string,
) {
  const { userId, provider, accountId } = binding;
  const { key, version, title, notes, dueAt, timezone } = row;
  const [prior] = (
    await tx.execute<{
      taskId: string;
      occurrenceId: string;
      sourceVersion: string | null;
      fingerprint: string | null;
      originalRevision: number;
      currentRevision: number | null;
      deletedAt: Date | null;
    }>(sql`
    SELECT s.task_id AS "taskId", s.occurrence_id AS "occurrenceId", s.source_version AS "sourceVersion",
      s.fingerprint, s.task_revision AS "originalRevision", t.task_revision AS "currentRevision", t.deleted_at AS "deletedAt"
    FROM task_import_sources s
    LEFT JOIN reminders t ON t.id=s.task_id AND t.user_id=s.user_id AND t.kind='task'
    WHERE s.user_id=${userId} AND s.provider=${provider} AND s.account_id=${accountId} AND s.external_id=${key}
  `)
  ).rows;
  if (prior) {
    const unchanged =
      prior.sourceVersion === version &&
      prior.fingerprint === fingerprint &&
      prior.currentRevision === prior.originalRevision &&
      prior.deletedAt === null;
    return {
      taskId: prior.taskId,
      taskRevision: prior.currentRevision,
      occurrenceId: prior.occurrenceId,
      outcome: unchanged ? "unchanged" : "conflict",
    };
  }

  const [legacy] = await tx
    .select({ id: reminders.id, revision: reminders.taskRevision, deletedAt: reminders.deletedAt })
    .from(reminders)
    .where(
      and(
        eq(reminders.userId, userId),
        eq(reminders.kind, "task"),
        eq(reminders.taskCreateIdempotencyKey, key),
      ),
    )
    .for("update");
  if (legacy?.id !== legacyTaskId)
    throw new AppError("conflict", "The original copy could not be verified.");
  // create() uses a savepoint on this transaction. On a legacy replay it checks
  // the original create fingerprint and returns the old Task without writing.
  const tasks = createTaskService({
    db: tx,
    now: options.now,
    movePreviewSecret: options.movePreviewSecret,
  });
  let matched = true;
  const task = await tasks
    .create(
      createTaskInputSchema.parse({
        title,
        notes,
        dueAt,
        timezone,
        ...(legacy ? { idempotencyKey: key } : { activeReminder: false }),
      }),
      context,
    )
    .catch((error: unknown) => {
      if (
        !legacy ||
        !(error instanceof AppError) ||
        error.code !== "conflict" ||
        !error.details ||
        typeof error.details !== "object" ||
        !("code" in error.details) ||
        error.details.code !== "task_idempotency_mismatch"
      )
        throw error;
      // Preserve the proven association without pretending this new version was imported.
      matched = false;
      return legacy;
    });
  const link = (
    await tx.execute<{ occurrenceId: string }>(sql`
    INSERT INTO task_import_sources(user_id,provider,account_id,external_id,source_version,fingerprint,task_id,task_revision)
    VALUES (${userId},${provider},${accountId},${key},${matched ? version : null},${matched ? fingerprint : null},${task.id},1) ON CONFLICT (user_id,task_id) DO NOTHING
    RETURNING occurrence_id AS "occurrenceId"
  `)
  ).rows[0];
  if (!link)
    throw new AppError("conflict", "The original copy is already bound to another account.");
  return {
    taskId: task.id,
    taskRevision: task.revision,
    occurrenceId: link.occurrenceId,
    outcome: !legacyTaskId
      ? "created"
      : matched && task.revision === 1 && !task.deletedAt
        ? "unchanged"
        : "conflict",
  };
}

/** One deliberate snapshot, no mirroring. Re-submit the same run to resume.
 * The original source link survives Trash and purge so retries cannot resurrect a task.
 * The first occurrence is a singleton. Repetition requires a separate, explicit edit.
 */
export function createTaskImportService(options: Options) {
  const { db } = options;
  return {
    async copy(input: TaskImportRequest, context: Context) {
      const { principal } = context;
      if (
        principal.actorType !== "user" ||
        !principal.scopes.has("tasks:write") ||
        !principal.scopes.has("tasks:read")
      ) {
        throw new AppError("forbidden", "Only the signed-in person can copy reminders.");
      }
      const { runId, provider, accountId, items } = request.parse(input);
      const byKey = new Map(items.map((item) => [item.key, item]));
      if (byKey.size !== items.length)
        throw new AppError("invalid_request", "The snapshot contains duplicate reminder keys.");
      const binding = { userId: principal.userId, provider, accountId };
      const { userId } = binding;
      const manifest = digest([provider, accountId, items]);
      const revision = await db.transaction(async (tx) => {
        const grant = await checkGrant(options, tx, binding, []);
        await tx.execute(sql`
        INSERT INTO task_import_runs(user_id,run_id,provider,account_id,fingerprint,item_count,ordered_keys)
        VALUES (${userId},${runId},${provider},${accountId},${manifest},${items.length},${JSON.stringify([...byKey.keys()])}::jsonb)
        ON CONFLICT (user_id,run_id) DO NOTHING
      `);
        return grant.revision;
      });
      const run = requireDatabaseRecord(
        (
          await db.execute<{ cursor: number; fingerprint: string; orderedKeys: string[] }>(sql`
        SELECT cursor,fingerprint,ordered_keys AS "orderedKeys" FROM task_import_runs WHERE user_id=${userId} AND run_id=${runId}
      `)
        ).rows[0],
        "The import run is unavailable.",
      );
      // EventKit can return the same collection in a different order on retry.
      // Restore the first order before checking content and applying the cursor.
      const ordered = run.orderedKeys.map((key) => byKey.get(key));
      if (
        ordered.length !== items.length ||
        run.fingerprint !== digest([provider, accountId, ordered])
      )
        throw new AppError("conflict", "Resume with the original snapshot or start a new import.");
      // Confirm access to already-copied rows before resuming a partial run.
      if (run.cursor > 0 && run.cursor < ordered.length) {
        await db.transaction((tx) =>
          checkGrant(options, tx, binding, run.orderedKeys.slice(0, run.cursor), revision),
        );
      }
      for (const [position, item] of ordered.entries()) {
        const row = requireDatabaseRecord(item, "The import snapshot is incomplete.");
        if (position < run.cursor) continue;
        await db.transaction(async (tx) => {
          // A racing resume may have advanced the same run. If this item fails,
          // the cursor, canonical Task and receipt all roll back together.
          const claimed = await tx.execute(sql`
            UPDATE task_import_runs SET cursor=cursor+1
            WHERE user_id=${userId} AND run_id=${runId} AND cursor=${position}
          `);
          if (!claimed.rowCount) return;
          // Check the live grant after waiting on both the run and the source.
          const lock = digest([userId, provider, accountId, row.key]);
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))`);
          const grant = await checkGrant(options, tx, binding, [row.key], revision);
          const legacyTaskId = grant.allowed.get(row.key)?.legacyTaskId;
          const fingerprint = digest(row);
          const result = row.completed
            ? { taskId: null, taskRevision: null, occurrenceId: null, outcome: "skipped" }
            : await copyOpen(tx, options, context, binding, row, fingerprint, legacyTaskId);
          await tx.execute(sql`
            INSERT INTO task_import_items(user_id,run_id,position,external_id,source_version,fingerprint,outcome,task_id,task_revision,occurrence_id)
            VALUES (${userId},${runId},${position},${row.key},${row.version},${fingerprint},${result.outcome},${result.taskId},${result.taskRevision},${result.occurrenceId})
          `);
        });
      }
      return db.transaction(async (tx) => {
        // Replays also disclose historical outcomes, including skipped items.
        await checkGrant(options, tx, binding, run.orderedKeys, revision);
        const results = await tx.execute<Item>(sql`
        SELECT external_id AS key,source_version AS version,outcome,task_id AS "taskId",
          task_revision AS "taskRevision",occurrence_id AS "occurrenceId"
        FROM task_import_items WHERE user_id=${userId} AND run_id=${runId} ORDER BY position
      `);
        return { runId, items: results.rows };
      });
    },
  };
}
