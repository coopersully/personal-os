import {
  type KnowledgePage,
  type KnowledgeRecord,
  knowledgeRetrievalMaxRecords,
} from "@personal-os/domain";
import {
  type KnowledgeRevision,
  ownedKnowledgeHistory,
  projectKnowledgeRevision,
} from "./access.js";
import { type KnowledgeRetrievalSession, pageAvailability } from "./retrieval-session.js";

type RevisionProjection =
  | { state: "denied" | "unavailable" }
  | { state: "available"; record: KnowledgeRecord };

const scanLimit = 2 * knowledgeRetrievalMaxRecords;

/** Read one lookahead. Sparse results can continue after the last examined row. */
export async function pageKnowledgeHistory(
  session: KnowledgeRetrievalSession,
  userId: string,
  recordId: string | undefined,
  project: (revision: KnowledgeRevision) => Promise<RevisionProjection>,
): Promise<KnowledgePage> {
  const cursor = session.historyCursor();
  let after = cursor.after;
  const items: KnowledgeRecord[] = [];
  let unavailable = false;
  let scanned = 0;

  function page(hasMore: boolean): KnowledgePage {
    return {
      schemaVersion: 1,
      items,
      epoch: session.epoch,
      state: pageAvailability(items, unavailable),
      nextCursor: hasMore && after ? cursor.encode(after) : null,
    };
  }

  while (scanned < scanLimit) {
    const limit = Math.min(knowledgeRetrievalMaxRecords + 1, scanLimit - scanned + 1);
    const rows = await ownedKnowledgeHistory(session.tx, userId, { recordId, after, limit });
    for (const row of rows) {
      if (scanned === scanLimit) return page(true);
      const projection = await project(projectKnowledgeRevision(row));
      if (projection.state === "available") {
        // The lookahead was not disclosed. Recheck it on the next page.
        if (items.length === knowledgeRetrievalMaxRecords) return page(true);
        items.push(projection.record);
      } else if (projection.state === "unavailable") {
        unavailable = true;
      }
      after = { recordId: row.recordId, revision: row.revision };
      scanned++;
    }
    if (rows.length < limit) break;
  }
  return page(false);
}
