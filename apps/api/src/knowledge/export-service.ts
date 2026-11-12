import {
  type KnowledgeExportInput,
  type KnowledgePage,
  type KnowledgeRecord,
  knowledgeExportInputSchema,
} from "@personal-os/domain";
import type { Principal } from "../types.js";
import { findOwnedKnowledgeRevision, type KnowledgeRevision } from "./access.js";
import { pageKnowledgeHistory } from "./history-page.js";
import {
  createKnowledgeRetrievalSession,
  type KnowledgeRetrievalDependencies,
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
          let current: KnowledgeRevision | null = null;
          const allowed = new Map<
            KnowledgeRecord["purposes"][number],
            "available" | "denied" | "unavailable"
          >();
          return pageKnowledgeHistory(session, principal.userId, undefined, async (revision) => {
            if (current?.snapshot.id !== revision.snapshot.id) {
              current = await findOwnedKnowledgeRevision(
                tx,
                principal.userId,
                revision.snapshot.id,
              );
              allowed.clear();
            }
            if (!current) return { state: "denied" };

            let missingSource = false;
            for (const purpose of current.snapshot.purposes) {
              if (!revision.snapshot.purposes.includes(purpose)) continue;
              let state = allowed.get(purpose);
              if (!state) {
                state = (await access.retrievalDisclosure(tx, principal, current, purpose)).state;
                allowed.set(purpose, state);
              }
              if (state === "denied") continue;
              const projection = await access.projectForRetrieval(tx, principal, revision, purpose);
              if (projection.state === "available") return projection;
              if (projection.state === "unavailable") missingSource = true;
            }
            return { state: missingSource ? "unavailable" : "denied" };
          });
        },
      );
    },
  };
}
