import {
  accessTokens,
  type Database,
  goals,
  knowledgeDerivations,
  knowledgeOwnerEpochs,
  knowledgeRecords,
  knowledgeRevisionMetadata,
  knowledgeRevisions,
  knowledgeSources,
  textInboundClaims,
} from "@personal-os/database";
import {
  type AccessScope,
  type KnowledgeDerivationKind,
  type KnowledgeReadInput,
  type KnowledgeRecord,
  type KnowledgeRecordSnapshot,
  type KnowledgeRevisionMetadata,
  type KnowledgeSource,
  knowledgeClaimContent,
  knowledgeClaimKey,
  knowledgeClaimValue,
  knowledgeRecordSnapshotSchema,
  knowledgeRevisionMetadataSchema,
} from "@personal-os/domain";
import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";

export type KnowledgeTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Purpose = KnowledgeReadInput["purpose"];
type Disclosure = Pick<KnowledgeRecordSnapshot, "scope" | "sensitivity" | "purposes">;
export type KnowledgeRevision = {
  snapshot: KnowledgeRecordSnapshot;
  metadata: KnowledgeRevisionMetadata;
  claimKey: string | null;
  hasSidecar: boolean;
};
export type KnowledgeDerivation = {
  sourceRecordId: string;
  sourceRevision: number;
  kind: KnowledgeDerivationKind;
};

export const emptyKnowledgeMetadata = {
  schemaVersion: 1,
  generatedInference: false,
  disputedBy: null,
  supersededBy: null,
  inheritedRecordIds: [],
  inheritedSourceIds: [],
} as const;

export function requireKnowledgeOwner(principal: Principal) {
  if (principal.actorType !== "user")
    throw new AppError("forbidden", "This change requires the account owner.");
}

export function lockKnowledgeOwner(
  tx: KnowledgeTransaction,
  userId: string,
  mode: "write" | "read" = "write",
) {
  const lockKey = `knowledge:${userId}`;
  return mode === "write"
    ? tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`)
    : tx.execute(sql`SELECT pg_advisory_xact_lock_shared(hashtextextended(${lockKey}, 0))`);
}

export async function readKnowledgeEpoch(tx: KnowledgeTransaction, userId: string) {
  const [row] = await tx
    .select()
    .from(knowledgeOwnerEpochs)
    .where(eq(knowledgeOwnerEpochs.userId, userId));
  return row?.epoch ?? 0;
}

export async function bumpKnowledgeEpoch(tx: KnowledgeTransaction, userId: string) {
  const [row] = await tx
    .insert(knowledgeOwnerEpochs)
    .values({ userId, epoch: 1 })
    .onConflictDoUpdate({
      target: knowledgeOwnerEpochs.userId,
      set: { epoch: sql`${knowledgeOwnerEpochs.epoch} + 1` },
    })
    .returning({ epoch: knowledgeOwnerEpochs.epoch });
  if (!row) throw new AppError("internal_error", "The knowledge epoch was not updated.");
  return row.epoch;
}

export function preserveKnowledgeDisclosure(input: Disclosure, source: Disclosure) {
  if (
    (source.scope.workspace && input.scope.workspace !== source.scope.workspace) ||
    (source.sensitivity === "sensitive" && input.sensitivity !== "sensitive") ||
    input.purposes.some((purpose) => !source.purposes.includes(purpose))
  ) {
    throw new AppError("forbidden", "A derived record cannot broaden source disclosure.");
  }
}

function legacyMetadata(snapshot: KnowledgeRecordSnapshot): KnowledgeRevisionMetadata {
  const origin =
    snapshot.content.kind === "inference" ||
    (snapshot.author.actorType === "agent" &&
      !snapshot.sources.some((source) => source.classification === "agent_recorded_statement"))
      ? "inferred"
      : "stated";
  return {
    ...emptyKnowledgeMetadata,
    inheritedRecordIds: [],
    inheritedSourceIds: [],
    origin,
    acceptance:
      snapshot.status === "active" && origin === "stated" && snapshot.author.actorType === "user"
        ? {
            kind: "owner",
            actorId: snapshot.author.actorId,
            acceptedAt: snapshot.createdAt,
            evidenceIds: snapshot.sources
              .filter((source) => source.classification === "owner_statement")
              .map((source) => source.id),
          }
        : null,
  };
}

const revisionSelection = {
  snapshot: knowledgeRevisions.snapshot,
  metadata: knowledgeRevisionMetadata.metadata,
  claimKey: knowledgeRevisionMetadata.claimKey,
};

function currentRevisions(tx: KnowledgeTransaction) {
  return tx
    .select(revisionSelection)
    .from(knowledgeRecords)
    .innerJoin(
      knowledgeRevisions,
      and(
        eq(knowledgeRevisions.userId, knowledgeRecords.userId),
        eq(knowledgeRevisions.recordId, knowledgeRecords.id),
        eq(knowledgeRevisions.revision, knowledgeRecords.revision),
      ),
    )
    .leftJoin(
      knowledgeRevisionMetadata,
      and(
        eq(knowledgeRevisionMetadata.userId, knowledgeRevisions.userId),
        eq(knowledgeRevisionMetadata.recordId, knowledgeRevisions.recordId),
        eq(knowledgeRevisionMetadata.revision, knowledgeRevisions.revision),
      ),
    );
}

export function projectKnowledgeRevision(row: {
  snapshot: KnowledgeRecordSnapshot;
  metadata: KnowledgeRevisionMetadata | null;
  claimKey: string | null;
}): KnowledgeRevision {
  const snapshot = knowledgeRecordSnapshotSchema.parse(row.snapshot);
  const metadata = row.metadata
    ? knowledgeRevisionMetadataSchema.parse(row.metadata)
    : legacyMetadata(snapshot);
  return {
    snapshot,
    metadata,
    hasSidecar: row.metadata !== null,
    claimKey: row.metadata
      ? row.claimKey
      : knowledgeClaimKey(snapshot.scope.workspace, snapshot.content),
  };
}

export async function findOwnedKnowledgeRevision(
  tx: KnowledgeTransaction,
  userId: string,
  id: string,
  lock = false,
) {
  const query = currentRevisions(tx).where(
    and(eq(knowledgeRecords.userId, userId), eq(knowledgeRecords.id, id)),
  );
  const [row] = await (lock ? query.for("update", { of: knowledgeRecords }) : query);
  return row ? projectKnowledgeRevision(row) : null;
}

export async function ownedKnowledgeRevision(
  tx: KnowledgeTransaction,
  principal: Principal,
  id: string,
  lock = false,
) {
  const record = await findOwnedKnowledgeRevision(tx, principal.userId, id, lock);
  if (!record) throw new AppError("not_found", "The knowledge record was not found.");
  return record;
}

export function knowledgeReferences(revision: KnowledgeRevision) {
  const { snapshot, metadata } = revision;
  const content = knowledgeClaimContent(snapshot, metadata.generatedInference);
  const referenced = new Set([...snapshot.relatedRecordIds, ...metadata.inheritedRecordIds]);
  if (content.kind === "relationship") {
    referenced.add(content.value.subjectId);
    referenced.add(content.value.objectId);
  }
  if (content.kind === "entity_meaning") referenced.add(content.value.recordId);
  return referenced;
}

export async function knowledgeRevisionDerivations(
  tx: KnowledgeTransaction,
  userId: string,
  revision: KnowledgeRevision,
): Promise<KnowledgeDerivation[]> {
  const { snapshot, hasSidecar } = revision;
  if (hasSidecar) {
    return tx
      .select({
        sourceRecordId: knowledgeDerivations.sourceRecordId,
        sourceRevision: knowledgeDerivations.sourceRevision,
        kind: knowledgeDerivations.kind,
      })
      .from(knowledgeDerivations)
      .where(
        and(
          eq(knowledgeDerivations.userId, userId),
          eq(knowledgeDerivations.recordId, snapshot.id),
          eq(knowledgeDerivations.revision, snapshot.revision),
        ),
      );
  }
  const edges: KnowledgeDerivation[] = [];
  for (const source of snapshot.sources) {
    const evidence = source.evidence;
    if (evidence.type === "domain_record" && evidence.domain === "knowledge") {
      edges.push({
        sourceRecordId: evidence.id,
        sourceRevision: evidence.revision,
        kind: "source_record",
      });
    }
  }
  return edges;
}

/** Older implicit copies have an owned target ID but did not record a source revision. */
export function legacyKnowledgeCopiedRecordIds(snapshot: KnowledgeRecordSnapshot): string[] {
  const { content } = snapshot;
  if (content.kind === "entity_meaning") return [content.value.recordId];
  if (content.kind === "decision" || content.kind === "inference")
    return content.value.evidenceIds.filter((id) => snapshot.relatedRecordIds.includes(id));
  return [];
}

export function createKnowledgeAccess(now: () => Date) {
  async function authorize(
    tx: KnowledgeTransaction,
    principal: Principal,
    required: AccessScope[],
  ) {
    if (principal.actorType === "user") return;
    const [token] = await tx
      .select()
      .from(accessTokens)
      .where(and(eq(accessTokens.id, principal.actorId), eq(accessTokens.userId, principal.userId)))
      .for("share");
    if (!token || token.revokedAt || (token.expiresAt && token.expiresAt <= now()))
      throw new AppError("forbidden", "The knowledge credential is no longer active.");
    if (required.some((scope) => !principal.scopes.has(scope) || !token.scopes.includes(scope)))
      throw new AppError(
        "forbidden",
        "This credential lacks the required knowledge or source scope.",
      );
  }

  async function liveSource(
    tx: KnowledgeTransaction,
    userId: string,
    evidence: KnowledgeSource["evidence"],
  ) {
    if (evidence.type === "signed_inbound_message") {
      const [claim] = await tx
        .select({ id: textInboundClaims.id })
        .from(textInboundClaims)
        .where(
          and(eq(textInboundClaims.userId, userId), eq(textInboundClaims.messageId, evidence.id)),
        )
        .for("share");
      return Boolean(claim);
    }
    if (evidence.type === "domain_record") {
      if (evidence.domain === "goals") return false;
      const source = await findOwnedKnowledgeRevision(tx, userId, evidence.id);
      return source?.snapshot.revision === evidence.revision;
    }
    return true;
  }

  async function goalAvailable(tx: KnowledgeTransaction, userId: string, id: string) {
    const [goal] = await tx
      .select({ id: goals.id })
      .from(goals)
      .where(and(eq(goals.userId, userId), eq(goals.id, id)))
      .for("share");
    return Boolean(goal);
  }

  async function disclose(
    tx: KnowledgeTransaction,
    principal: Principal,
    revision: KnowledgeRevision,
    purpose: Purpose,
    options: {
      pendingReceipt?: boolean;
      ancestors?: ReadonlySet<string>;
      checked?: Map<string, { sources: KnowledgeSource[]; evidenceAvailable: boolean }>;
    } = {},
  ): Promise<{ sources: KnowledgeSource[]; evidenceAvailable: boolean }> {
    const { snapshot, metadata } = revision;
    if (options.ancestors?.has(snapshot.id))
      throw new AppError("conflict", "Knowledge disclosure dependencies cannot form a cycle.");
    const checked = options.checked ?? new Map();
    const prior = checked.get(snapshot.id);
    if (prior) return prior;
    const ancestors = new Set([...(options.ancestors ?? []), snapshot.id]);
    const scopes: AccessScope[] = ["knowledge:read", ...snapshot.requiredReadScopes];
    const content = knowledgeClaimContent(snapshot, metadata.generatedInference);
    if (content.kind === "goal") scopes.push("goals:read");
    if (snapshot.scope.workspace) scopes.push(`${snapshot.scope.workspace}:read`);
    await authorize(tx, principal, scopes);
    if (!snapshot.purposes.includes(purpose))
      throw new AppError("forbidden", "This record is unavailable for that purpose.");
    if (
      principal.actorType === "agent" &&
      snapshot.sensitivity === "sensitive" &&
      !options.pendingReceipt
    )
      throw new AppError("forbidden", "Sensitive knowledge is available to the owner.");

    const inherited = metadata.inheritedSourceIds.length
      ? await tx
          .select({ source: knowledgeSources.source })
          .from(knowledgeSources)
          .where(
            and(
              eq(knowledgeSources.userId, principal.userId),
              eq(knowledgeSources.recordId, snapshot.id),
              inArray(knowledgeSources.id, metadata.inheritedSourceIds),
            ),
          )
      : [];
    const sources = new Map<string, KnowledgeSource>();
    const references = knowledgeReferences(revision);
    let missingEvidence = inherited.length < metadata.inheritedSourceIds.length;
    for (const id of legacyKnowledgeCopiedRecordIds(snapshot)) {
      const source = await findOwnedKnowledgeRevision(tx, principal.userId, id);
      missingEvidence ||= !source;
    }
    for (const source of [...snapshot.sources, ...inherited.map((row) => row.source)]) {
      if (source.evidence.type === "domain_record" && source.evidence.domain === "knowledge")
        references.add(source.evidence.id);
      const available = await liveSource(tx, principal.userId, source.evidence);
      sources.set(source.id, available ? source : { ...source, availability: "unavailable" });
      missingEvidence ||= !available;
    }
    const edges = await knowledgeRevisionDerivations(tx, principal.userId, revision);
    for (const edge of edges) {
      references.add(edge.sourceRecordId);
      const source = await findOwnedKnowledgeRevision(tx, principal.userId, edge.sourceRecordId);
      missingEvidence ||= source?.snapshot.revision !== edge.sourceRevision;
    }
    const missingGoal =
      content.kind === "goal" && !(await goalAvailable(tx, principal.userId, content.value.goalId));
    if (principal.actorType === "agent" && (missingGoal || missingEvidence))
      throw new AppError("not_found", "The knowledge source is unavailable.");
    for (const id of references) {
      try {
        const source = await findOwnedKnowledgeRevision(tx, principal.userId, id);
        if (!source) throw new AppError("not_found", "The knowledge source is unavailable.");
        if (principal.actorType === "agent")
          preserveKnowledgeDisclosure({ ...snapshot, purposes: [purpose] }, source.snapshot);
        const projection = await disclose(tx, principal, source, purpose, { ancestors, checked });
        missingEvidence ||= !projection.evidenceAvailable;
      } catch (error) {
        if (principal.actorType === "agent" || !isKnowledgeDisclosureError(error)) throw error;
        missingEvidence = true;
      }
    }
    const result = {
      sources: snapshot.sources.map((source) => sources.get(source.id) ?? source),
      evidenceAvailable: !missingEvidence && !missingGoal,
    };
    checked.set(snapshot.id, result);
    return result;
  }

  async function present(
    tx: KnowledgeTransaction,
    principal: Principal,
    revision: KnowledgeRevision,
    purpose: Purpose,
  ): Promise<KnowledgeRecord> {
    const { sources, evidenceAvailable } = await disclose(tx, principal, revision, purpose);
    const { snapshot, metadata, claimKey } = revision;
    const conflictRecordIds: string[] = [];
    if (claimKey && snapshot.status !== "superseded" && snapshot.status !== "expired") {
      const candidates = await currentRevisions(tx).where(
        and(
          eq(knowledgeRecords.userId, principal.userId),
          ne(knowledgeRecords.id, snapshot.id),
          or(
            sql`md5(${knowledgeRevisionMetadata.claimKey}) = md5(${claimKey})`,
            isNull(knowledgeRevisionMetadata.revision),
          ),
        ),
      );
      const value = JSON.stringify(
        knowledgeClaimValue(knowledgeClaimContent(snapshot, metadata.generatedInference)),
      );
      for (const row of candidates) {
        const other = projectKnowledgeRevision(row);
        if (
          other.claimKey !== claimKey ||
          other.snapshot.status === "superseded" ||
          other.snapshot.status === "expired" ||
          !knowledgeValidityOverlaps(snapshot, other.snapshot) ||
          JSON.stringify(
            knowledgeClaimValue(
              knowledgeClaimContent(other.snapshot, other.metadata.generatedInference),
            ),
          ) === value
        )
          continue;
        if (await isDisclosable(tx, principal, other, purpose))
          conflictRecordIds.push(other.snapshot.id);
      }
    }
    const replacement = metadata.supersededBy
      ? await findOwnedKnowledgeRevision(tx, principal.userId, metadata.supersededBy)
      : null;
    const supersededBy =
      replacement && (await isDisclosable(tx, principal, replacement, purpose))
        ? replacement.snapshot.id
        : null;
    return {
      ...snapshot,
      sources,
      evidenceAvailable,
      origin: metadata.origin,
      acceptance: metadata.acceptance,
      claimKey,
      supersededBy,
      conflictRecordIds: conflictRecordIds.sort(),
    };
  }

  async function isDisclosable(
    tx: KnowledgeTransaction,
    principal: Principal,
    revision: KnowledgeRevision,
    purpose: Purpose,
  ) {
    try {
      await disclose(tx, principal, revision, purpose);
      return true;
    } catch (error) {
      if (isKnowledgeDisclosureError(error)) return false;
      throw error;
    }
  }

  return { authorize, disclose, goalAvailable, isDisclosable, liveSource, present };
}

function isKnowledgeDisclosureError(error: unknown) {
  return (
    error instanceof AppError &&
    (error.status === 403 || error.status === 404 || error.status === 409)
  );
}

export function knowledgeValidityOverlaps(
  left: Pick<KnowledgeRecordSnapshot, "validFrom" | "validUntil">,
  right: Pick<KnowledgeRecordSnapshot, "validFrom" | "validUntil">,
) {
  const start = (value: string | null) => (value ? Date.parse(value) : Number.NEGATIVE_INFINITY);
  const end = (value: string | null) => (value ? Date.parse(value) : Number.POSITIVE_INFINITY);
  return (
    start(left.validFrom) < end(right.validUntil) && start(right.validFrom) < end(left.validUntil)
  );
}
