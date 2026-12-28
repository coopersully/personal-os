import {
  type KnowledgeCluster,
  type KnowledgeOverview,
  type KnowledgeRecord,
  knowledgeCluster,
  knowledgeClusters,
  knowledgeContentSchema,
  knowledgeOverviewMaxMemories,
  knowledgeOverviewMaxQuestions,
  knowledgeOverviewStatementMaxChars,
  knowledgeStatement,
} from "@personal-os/domain";
import { revisionIsCurrent } from "./access.js";

const week = 7 * 24 * 60 * 60 * 1000;

/** What an inferred record claims: agents store a typed claim as JSON inside the inference. */
function claimOf({ content, claimKey }: KnowledgeRecord): KnowledgeRecord["content"] {
  if (content.kind !== "inference" || !claimKey) return content;
  try {
    const parsed = knowledgeContentSchema.safeParse(JSON.parse(content.value.proposition));
    return parsed.success ? parsed.data : content;
  } catch {
    // Its own proposition is ordinary text.
    return content;
  }
}

function clip(text: string) {
  const characters = Array.from(text);
  return characters.length > knowledgeOverviewStatementMaxChars
    ? `${characters.slice(0, knowledgeOverviewStatementMaxChars - 1).join("")}…`
    : text;
}

/**
 * Conflicts first, then guesses; nothing else needs the person. A disputed memory is left out: the
 * record doesn't say who disputed it, and asking again about their own dispute would nag.
 */
function questionRank(record: KnowledgeRecord, byId: ReadonlyMap<string, KnowledgeRecord>) {
  if (record.status === "proposed")
    return record.proposalTargetId && byId.has(record.proposalTargetId) ? 0 : null;
  return record.status === "active" && record.origin === "inferred" && !record.ownerHeld ? 1 : null;
}

/** Turns every memory the person may read into the counts, dots and questions a glance needs. */
export function summarizeKnowledge(
  records: readonly KnowledgeRecord[],
  usesOf: (id: string) => number,
  at: Date,
): KnowledgeOverview {
  const newest = [...records].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
  );
  const byId = new Map(newest.map((record) => [record.id, record]));
  const statement = (record: KnowledgeRecord) =>
    clip(
      knowledgeStatement(claimOf(record), (id) => {
        const end = byId.get(id);
        // One level only: an end that is itself a relationship keeps its short name.
        return end && knowledgeStatement(claimOf(end));
      }),
    );
  const known = newest.filter(
    (record) => record.status === "active" && revisionIsCurrent(record, at),
  );
  const counts = new Map<KnowledgeCluster, number>();
  const memories = known.map((record) => {
    const cluster = knowledgeCluster({ ...record, content: claimOf(record) });
    counts.set(cluster, (counts.get(cluster) ?? 0) + 1);
    return { record, cluster };
  });
  const questions = newest
    .flatMap((record) => {
      const rank = questionRank(record, byId);
      return rank === null ? [] : [{ rank, record }];
    })
    .sort((a, b) => a.rank - b.rank);
  return {
    total: known.length,
    newThisWeek: known.filter(({ createdAt }) => at.getTime() - Date.parse(createdAt) < week)
      .length,
    sensitive: known.filter(({ sensitivity }) => sensitivity === "sensitive").length,
    clusters: knowledgeClusters.flatMap((id) => {
      const count = counts.get(id);
      return count ? [{ id, count }] : [];
    }),
    memories: memories.slice(0, knowledgeOverviewMaxMemories).map(({ record, cluster }) => ({
      id: record.id,
      cluster,
      statement: statement(record),
      origin: record.origin,
      ownerHeld: record.ownerHeld,
      sensitive: record.sensitivity === "sensitive",
      core: record.core,
      uses: usesOf(record.id),
      createdAt: record.createdAt,
    })),
    questions: questions.slice(0, knowledgeOverviewMaxQuestions).map(({ record }) => {
      const target =
        record.status === "proposed" ? (byId.get(record.proposalTargetId ?? "") ?? null) : null;
      return {
        record,
        target,
        statement: statement(record),
        targetStatement: target && statement(target),
      };
    }),
    questionCount: questions.length,
  };
}
