import {
  type KnowledgePage,
  type KnowledgeRecord,
  type KnowledgeRecordReference,
  knowledgeRetrievalMaxRecords,
} from "@personal-os/domain";
import { AppError } from "../errors.js";
import {
  hasMoreKnowledgeHistory,
  type KnowledgeHistorySeek,
  ownedKnowledgeHistory,
} from "./access.js";
import { type KnowledgeRetrievalSession, pageAvailability } from "./retrieval-session.js";

type RevisionProjection =
  | { state: "denied" | "denied_record" | "unavailable" }
  | { state: "available"; record: KnowledgeRecord };

type HistoryRow = Awaited<ReturnType<typeof ownedKnowledgeHistory>>[number];
const scanLimit = 2 * knowledgeRetrievalMaxRecords;

/** A continuation starts at the next revision whose disclosure has been verified. */
export async function pageKnowledgeHistory(
  session: KnowledgeRetrievalSession,
  userId: string,
  recordId: string | undefined,
  project: (row: HistoryRow) => Promise<RevisionProjection>,
): Promise<KnowledgePage> {
  const cursor = session.historyCursor();
  let seek: KnowledgeHistorySeek | null = cursor.start
    ? { ...cursor.start, inclusive: true }
    : null;
  const items: KnowledgeRecord[] = [];
  let unavailable = false;
  let remaining = scanLimit;
  let deniedRecordId: string | null = null;

  function page(next?: KnowledgeRecordReference): KnowledgePage {
    return {
      schemaVersion: 1,
      items,
      epoch: session.epoch,
      state: pageAvailability(items, unavailable),
      nextCursor: next ? cursor.encode(next) : null,
    };
  }

  while (remaining > 0) {
    const limit = Math.min(knowledgeRetrievalMaxRecords + 1, remaining);
    const rows = await ownedKnowledgeHistory(session.tx, userId, { recordId, seek, limit });
    remaining -= rows.length;
    for (const row of rows) {
      const position = { recordId: row.recordId, revision: row.revision };
      if (row.recordId === deniedRecordId) continue;
      const projection = await project(row);
      if (projection.state === "available") {
        if (items.length === knowledgeRetrievalMaxRecords) return page(position);
        items.push(projection.record);
      } else if (projection.state === "unavailable") {
        unavailable = true;
      } else if (projection.state === "denied_record") {
        deniedRecordId = row.recordId;
      }
    }
    if (rows.length < limit) return page();
    const last = rows.at(-1);
    if (!last) return page();
    seek =
      last.recordId === deniedRecordId
        ? { beforeRecordId: last.recordId }
        : { recordId: last.recordId, revision: last.revision, inclusive: false };
  }
  if (await hasMoreKnowledgeHistory(session.tx, userId, recordId, seek))
    throw new AppError("service_unavailable", "This memory page is temporarily unavailable.");
  return page();
}
