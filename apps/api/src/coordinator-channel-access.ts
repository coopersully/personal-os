import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { type Database, reminders, workspaceChatMessages } from "@personal-os/database";
import {
  type AccountSetupWorkspace,
  type CoordinatorChannels,
  workspaceAgents,
} from "@personal-os/domain";
import { sql } from "drizzle-orm";
import { AppError } from "./errors.js";
import type { Principal } from "./types.js";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type TaskChannelGrant = {
  entitlements: { userId: string; revision: number; workspaces: readonly AccountSetupWorkspace[] };
  actorId: string;
  connectionId: string;
  revision: number;
  /** Earliest expiry across the entitlement and sources. Null explicitly means no deadline. */
  expiresAt: Date | null;
  /** Task revisions whose titles may be shown in coordinator summaries. */
  tasks: readonly { id: string; revision: number }[];
};

type Source = {
  recordId: string;
  kind: "task";
  id: string;
  revision: number;
  fields: readonly ["title"];
};

/**
 * Resolve the intersection for this connection. Return null on missing authority. The final
 * lookup must lock entitlement and grant revisions against changes until the load commits.
 */
export type CoordinatorChannelAccess = {
  resolve: (
    tx: Tx,
    principal: Principal,
    phase: "read" | "lock",
  ) => Promise<TaskChannelGrant | null>;
  /** Keep source IDs and revisions in protected storage, outside public Activity fields. */
  storeManifest(
    tx: Tx,
    manifest: { userId: string; intentId: string; attemptId: string; sources: readonly Source[] },
  ): Promise<void>;
  /** Must persist the receipt on this transaction or throw. */
  recordDisclosure(
    tx: Tx,
    principal: Principal,
    disclosure: {
      operation: string;
      outcome: "allowed" | "denied";
      attemptId: string;
      intentId: string;
      cutoff: Date;
      scopeRevision: string;
      recordIds: readonly string[];
      fields: readonly string[];
      resultDigest?: string;
    },
  ): Promise<void>;
};

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function denied() {
  return new AppError("forbidden", "Coordinator channel access is no longer available.");
}

const operation = "coordinator.channel.tasks.read";

export function recordChannelDenial(
  tx: Tx,
  principal: Principal,
  access: CoordinatorChannelAccess,
  context: { requestId: string; cutoff: Date },
) {
  return access.recordDisclosure(tx, principal, {
    operation,
    outcome: "denied",
    intentId: context.requestId,
    attemptId: randomUUID(),
    cutoff: context.cutoff,
    scopeRevision: "denied",
    recordIds: [],
    fields: [],
  });
}

export async function readTaskChannel(
  tx: Tx,
  principal: Principal,
  access: CoordinatorChannelAccess,
  { requestId, cutoff }: { requestId: string; cutoff: Date },
  now: () => Date,
): Promise<{ channels: CoordinatorChannels; expiresAt: Date | null }> {
  const grant = await access.resolve(tx, principal, "read");
  if (
    !grant ||
    (grant.expiresAt !== null && !(grant.expiresAt > now())) ||
    principal.actorType !== "agent" ||
    !principal.authorizationConnectionId ||
    grant.connectionId !== principal.authorizationConnectionId ||
    grant.actorId !== principal.actorId ||
    grant.entitlements?.userId !== principal.userId ||
    !grant.entitlements.workspaces.includes("tasks") ||
    !principal.scopes.has("tasks:read")
  )
    throw denied();
  const original = structuredClone(grant);

  // A channel body may quote a different source. Derive the summary only from authorized
  // task revisions. A post qualifies only if every link is a supported, exact task reference.
  const { rows } = await tx.execute<{
    id: string;
    summary: string;
    sources: { id: string; revision: number }[];
  }>(sql`
    WITH eligible AS (
      SELECT task.id, task.title, task.task_revision
      FROM ${reminders} task
      WHERE task.user_id = ${principal.userId} AND task.kind = 'task' AND task.deleted_at IS NULL
        AND (task.id, task.task_revision) IN (
          SELECT allowed.id, allowed.revision
          FROM jsonb_to_recordset(${JSON.stringify(original.tasks)}::jsonb) allowed(id uuid, revision integer)
        )
      FOR SHARE OF task
    )
    SELECT post.id, string_agg(task.title, ', ' ORDER BY ref.position) AS summary,
      jsonb_agg(jsonb_build_object('id',task.id,'revision',task.task_revision) ORDER BY ref.position) AS sources
    FROM ${workspaceChatMessages} post
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(post.record_refs) = 'array' THEN post.record_refs ELSE '[]'::jsonb END
    ) WITH ORDINALITY ref(value, position)
    LEFT JOIN eligible task ON task.id::text = ref.value->>'id'
      AND ref.value = jsonb_build_object('kind', 'task', 'id', task.id)
    WHERE post.user_id = ${principal.userId} AND post.workspace = 'tasks'
      AND post.author_kind = 'agent' AND post.reply_to IS NULL AND post.created_at <= ${cutoff}
    GROUP BY post.id, post.created_at
    HAVING count(*) = count(task.id)
    ORDER BY post.created_at DESC, post.id DESC
    LIMIT 8
  `);

  if (
    !isDeepStrictEqual(original, await access.resolve(tx, principal, "lock")) ||
    (original.expiresAt !== null && !(original.expiresAt > now()))
  )
    throw denied();
  const channels: CoordinatorChannels = [
    {
      workspace: "tasks",
      messages: rows.reverse().map(({ id, summary }) => ({
        id,
        authorKind: "agent",
        author: workspaceAgents.tasks.name,
        answeredBy: null,
        text: summary.slice(0, 500),
        truncated: summary.length > 500,
      })),
    },
  ];
  const sources: Source[] = rows.flatMap((row) =>
    row.sources.map((source) => ({
      recordId: row.id,
      kind: "task" as const,
      id: source.id,
      revision: source.revision,
      fields: ["title"] as const,
    })),
  );
  const attemptId = randomUUID();
  await access.storeManifest(tx, {
    userId: principal.userId,
    intentId: requestId,
    attemptId,
    sources,
  });
  await access.recordDisclosure(tx, principal, {
    operation,
    attemptId,
    outcome: "allowed",
    intentId: requestId,
    cutoff,
    scopeRevision: digest([
      original.actorId,
      original.connectionId,
      original.entitlements.revision,
      original.revision,
      original.expiresAt,
    ]),
    recordIds: [],
    fields: ["title"],
    resultDigest: digest({ channels, sources }),
  });
  return { channels, expiresAt: original.expiresAt };
}
