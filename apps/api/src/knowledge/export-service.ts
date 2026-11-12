import {
  type KnowledgeExportInput,
  type KnowledgePage,
  type KnowledgeRecord,
  knowledgeExportInputSchema,
  knowledgeRetrievalMaxRecords,
} from "@personal-os/domain";
import type { Principal } from "../types.js";
import {
  findOwnedKnowledgeRevision,
  type KnowledgeRevision,
  ownedKnowledgeHistory,
  projectKnowledgeRevision,
} from "./access.js";
import {
  createKnowledgeRetrievalSession,
  type KnowledgeRetrievalDependencies,
  pageRecords,
} from "./retrieval-session.js";

export function createKnowledgeExportService(dependencies: KnowledgeRetrievalDependencies) {
  const run = createKnowledgeRetrievalSession(dependencies);
  return {
    async exportPage(principal: Principal, raw: KnowledgeExportInput): Promise<KnowledgePage> {
      const input = knowledgeExportInputSchema.parse(raw);
      return run(
        principal,
        { operation: "export", ownerOnly: true, cursor: input.cursor },
        async (session) => {
          const { tx, access } = session;
          const rows = await ownedKnowledgeHistory(tx, principal.userId);
          const records: KnowledgeRecord[] = [];
          let current: KnowledgeRevision | null = null;
          let unavailable = false;
          const allowed = new Map<
            KnowledgeRecord["purposes"][number],
            "available" | "denied" | "unavailable"
          >();
          for (const row of rows) {
            const revision = projectKnowledgeRevision(row);
            if (current?.snapshot.id !== revision.snapshot.id) {
              current = await findOwnedKnowledgeRevision(
                tx,
                principal.userId,
                revision.snapshot.id,
              );
              allowed.clear();
            }
            if (!current) continue;
            let missingSource = false;
            for (const purpose of current.snapshot.purposes) {
              if (!revision.snapshot.purposes.includes(purpose)) continue;
              let state = allowed.get(purpose);
              if (!state) {
                state = (await access.projectForRetrieval(tx, principal, current, purpose)).state;
                allowed.set(purpose, state);
              }
              if (state === "denied") continue;
              const projection = await access.projectForRetrieval(tx, principal, revision, purpose);
              if (projection.state === "available") {
                records.push(projection.record);
                missingSource = false;
                break;
              }
              if (projection.state === "unavailable") missingSource = true;
            }
            unavailable ||= missingSource;
          }
          return pageRecords(session, records, unavailable, knowledgeRetrievalMaxRecords);
        },
      );
    },
  };
}
