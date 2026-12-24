import type { RecordMemoryUseInput } from "@personal-os/domain";
import {
  type KnowledgeContextPack,
  type KnowledgeContextReason,
  type KnowledgeDreamInput,
  type KnowledgeOverview,
  type KnowledgePurpose,
  type KnowledgeQuery,
  type KnowledgeRecord,
  type KnowledgeUsageSummary,
  knowledgeContextMaxBytes,
  knowledgeDreamInputSchema,
  knowledgeDreamReasons,
  knowledgeQuerySchema,
  knowledgeRetrievalMaxRecords,
  knowledgeSummary,
  knowledgeWorkflowMemoryMaxBytes,
} from "@personal-os/domain";
import type { Principal } from "../types.js";
import { ownedKnowledgeRevision, revisionIsCurrent } from "./access.js";
import { summarizeKnowledge } from "./overview.js";
import {
  createKnowledgeRetrievalSession,
  type KnowledgeRetrievalDependencies,
  type KnowledgeRetrievalSession,
  knowledgeQueryFilter,
  knowledgeRecordVisibility,
  pageAvailability,
  retrievalFingerprint,
} from "./retrieval-session.js";
import { selectKnowledgeCandidates } from "./search-service.js";
import { dreamUsage, emptyUsage, recordApplied, recordExposure } from "./usage.js";

function contextReason(record: KnowledgeRecord, at: Date): KnowledgeContextReason {
  if (record.status === "disputed" || record.conflictRecordIds.length > 0) return "conflicts";
  if (record.status !== "active" || !revisionIsCurrent(record, at)) return "tentative";
  return record.origin === "inferred" ? "inferred" : "stated";
}

function dreamReason(record: KnowledgeRecord, at: Date): (typeof knowledgeDreamReasons)[number] {
  if (record.conflictRecordIds.length || record.status === "disputed") return "conflict";
  if (
    record.status === "expired" ||
    (record.validUntil && Date.parse(record.validUntil) <= at.getTime())
  )
    return "validity_ended";
  if (record.reviewAt && Date.parse(record.reviewAt) <= at.getTime()) return "review_due";
  if (record.status === "proposed" || record.origin === "inferred") return "tentative";
  return record.core ? "session_core" : "routine_review";
}

function reference(record: KnowledgeRecord) {
  return { recordId: record.id, revision: record.revision };
}

type RankedContext = { record: KnowledgeRecord; reason: KnowledgeContextReason }[];
/** Where a pack starts and how it names its continuation; a workflow section has none. */
type ContextPaging = { offset: number; encode(offset: number): string | null };
const unpaged: ContextPaging = { offset: 0, encode: () => null };

function rankContext(session: KnowledgeRetrievalSession, records: KnowledgeRecord[]) {
  return records.map((record) => ({ record, reason: contextReason(record, session.at) }));
}

function contextPage(
  session: KnowledgeRetrievalSession,
  records: KnowledgeRecord[],
  unavailable: boolean,
  limit: number,
) {
  const ranked = rankContext(session, records);
  const page = session.cursor(
    retrievalFingerprint([
      unavailable,
      ranked.map(({ record, reason }) => [knowledgeRecordVisibility(record), reason]),
    ]),
  );
  return packContext(session, {
    ranked,
    unavailable,
    limit,
    page,
    maxBytes: knowledgeContextMaxBytes,
  });
}

/**
 * Fills the pack in ranked order until `limit` records or `maxBytes` of UTF-8 JSON. The first
 * record that does not fit ends the pack whole; nothing is cut mid-record.
 */
function packContext(
  session: KnowledgeRetrievalSession,
  {
    ranked,
    unavailable,
    limit,
    page,
    maxBytes,
  }: {
    ranked: RankedContext;
    unavailable: boolean;
    limit: number;
    page: ContextPaging;
    maxBytes: number;
  },
) {
  const pack: KnowledgeContextPack = {
    schemaVersion: 1,
    stated: [],
    inferred: [],
    tentative: [],
    conflicts: [],
    missingInputs: unavailable
      ? ["source_unavailable", "no_current_memory"]
      : ["no_current_memory"],
    truncated: false,
    nextCursor: null,
    nextFetchRefs: [],
    epoch: session.epoch,
  };
  const end = Math.min(ranked.length, page.offset + limit);
  for (let i = page.offset; i < end; i++) {
    const item = ranked[i];
    if (!item) break;
    const { record, reason } = item;
    pack[reason].push(record);
    const next = ranked[i + 1];
    // Include the real continuation and truncation fields in the byte test.
    pack.truncated = next !== undefined;
    pack.nextCursor = next ? page.encode(i + 1) : null;
    pack.nextFetchRefs = next ? [reference(next.record)] : [];
    if (Buffer.byteLength(JSON.stringify(pack), "utf8") > maxBytes) {
      pack[reason].pop();
      pack.truncated = true;
      pack.nextFetchRefs = [reference(record)];
      // A single oversized record can be fetched by ID; advance past it
      // so callers can still reach the remainder of the ranked results.
      pack.nextCursor = i > page.offset ? page.encode(i) : next ? page.encode(i + 1) : null;
      break;
    }
  }
  if (pack.stated.length || pack.inferred.length)
    pack.missingInputs = pack.missingInputs.filter((input) => input !== "no_current_memory");
  return pack;
}

export function createKnowledgeContextService(dependencies: KnowledgeRetrievalDependencies) {
  const run = createKnowledgeRetrievalSession(dependencies);
  return {
    async recordUse(principal: Principal, input: RecordMemoryUseInput) {
      return dependencies.db.transaction(async (tx) => {
        await recordApplied(
          tx,
          principal,
          dependencies.now(),
          "chat",
          input.outcomeId,
          input.purpose,
          input.usedMemories,
        );
        return { outcomeId: input.outcomeId, recorded: input.usedMemories.length };
      });
    },
    async dream(principal: Principal, raw: KnowledgeDreamInput) {
      const { limit = 10, cursor } = knowledgeDreamInputSchema.parse(raw);
      return run(
        principal,
        { operation: "context", filter: ["dream", limit], cursor },
        async (session) => {
          const { records, unavailable } = await selectKnowledgeCandidates(
            session,
            principal,
            {},
            { workflow: {} },
          );
          const usage = await dreamUsage(
            session.tx,
            principal,
            session.at,
            records,
            session.authorizedScopes,
          );
          const ranked = records
            .filter((record) => record.status !== "superseded")
            .map((record) => ({
              record,
              usage: usage.get(record.id) ?? emptyUsage(),
              reason: dreamReason(record, session.at),
            }))
            .sort(
              (a, b) =>
                knowledgeDreamReasons.indexOf(a.reason) - knowledgeDreamReasons.indexOf(b.reason) ||
                b.usage.applied30d - a.usage.applied30d ||
                b.usage.staleApplied30d - a.usage.staleApplied30d ||
                b.usage.corrected30d - a.usage.corrected30d ||
                a.record.id.localeCompare(b.record.id),
            );
          const page = session.cursor(
            retrievalFingerprint([
              unavailable,
              ranked.map(({ record, reason }) => [knowledgeRecordVisibility(record), reason]),
            ]),
          );
          const end = page.offset + limit;
          const items = ranked.slice(page.offset, end).map(({ record, reason, usage }) => {
            const {
              id,
              revision,
              status,
              origin,
              ownerHeld,
              core,
              reviewAt,
              validUntil,
              lastConfirmedAt,
            } = record;
            const { title, text } = knowledgeSummary(record.content);
            return {
              id,
              revision,
              status,
              origin,
              ownerHeld,
              core,
              reviewAt,
              validUntil,
              lastConfirmedAt,
              usage,
              reason,
              title: Array.from(title).slice(0, 120).join(""),
              excerpt: Array.from(text).slice(0, 240).join(""),
            };
          });
          return {
            schemaVersion: 1 as const,
            epoch: session.epoch,
            items,
            state: pageAvailability(items, unavailable),
            nextCursor: end < ranked.length ? page.encode(end) : null,
          };
        },
      );
    },
    /** The person's whole memory at a glance. It records no exposure: no agent read anything. */
    async overview(principal: Principal): Promise<KnowledgeOverview> {
      return run(
        principal,
        { operation: "context", filter: ["overview"], ownerOnly: true },
        async (session) => {
          const { records } = await selectKnowledgeCandidates(session, principal, {});
          const usage = await dreamUsage(
            session.tx,
            principal,
            session.at,
            records,
            session.authorizedScopes,
          );
          return summarizeKnowledge(
            records,
            (id) => usage.get(id)?.appliedLifetime ?? 0,
            session.at,
          );
        },
      );
    },
    /** How agents reported using one memory. The person may ask about a trashed one too. */
    async usage(principal: Principal, id: string): Promise<KnowledgeUsageSummary> {
      return run(
        principal,
        { operation: "context", filter: ["usage", id], ownerOnly: true },
        async (session) => {
          const { snapshot } = await ownedKnowledgeRevision(session.tx, principal, id, false, {
            includeTrashed: true,
          });
          const usage = await dreamUsage(
            session.tx,
            principal,
            session.at,
            [snapshot],
            session.authorizedScopes,
          );
          return usage.get(snapshot.id) ?? emptyUsage();
        },
      );
    },
    async context(principal: Principal, raw: KnowledgeQuery): Promise<KnowledgeContextPack> {
      const input = knowledgeQuerySchema.parse(raw);
      return run(
        principal,
        {
          operation: "context",
          filter: knowledgeQueryFilter(input),
          cursor: input.cursor,
          workspace: input.workspace,
        },
        async (session) => {
          const { records, unavailable } = await selectKnowledgeCandidates(
            session,
            principal,
            input,
          );
          const pack = contextPage(session, records, unavailable, input.limit ?? 20);
          await recordExposure(
            session.tx,
            principal,
            session.at,
            "context",
            [...pack.stated, ...pack.inferred, ...pack.conflicts, ...pack.tentative],
            input.purpose,
            "surfaced",
            input.workspace,
          );
          return pack;
        },
      );
    },
    /**
     * The memory a maintenance workflow loads when it starts, ranked with `purpose` first,
     * within 16 KiB. A record qualifies when its effective workspaces (its own scope plus every
     * source's) are a subset of `{ workspace }` and it is not effectively sensitive. Null when
     * the caller cannot read memory.
     */
    async workflowSection(
      principal: Principal,
      { workspace, purpose }: { workspace: "finances" | "mail"; purpose: KnowledgePurpose },
    ): Promise<KnowledgeContextPack | null> {
      if (!principal.scopes.has("knowledge:read")) return null;
      const input = knowledgeQuerySchema.parse({
        workspace,
        purpose,
        limit: knowledgeRetrievalMaxRecords,
      });
      // Admission needs only `knowledge:read`; per-record visibility still hides memory scoped
      // to a workspace this caller cannot read.
      return run(
        principal,
        { operation: "context", filter: ["workflow", ...knowledgeQueryFilter(input)] },
        async (session) => {
          const { records, unavailable } = await selectKnowledgeCandidates(
            session,
            principal,
            input,
            { workflow: { workspace } },
          );
          const pack = packContext(session, {
            ranked: rankContext(session, records),
            unavailable,
            limit: knowledgeRetrievalMaxRecords,
            page: unpaged,
            maxBytes: knowledgeWorkflowMemoryMaxBytes,
          });
          await recordExposure(
            session.tx,
            principal,
            session.at,
            workspace,
            [...pack.stated, ...pack.inferred, ...pack.conflicts, ...pack.tentative],
            purpose,
          );
          return pack;
        },
      );
    },
  };
}
