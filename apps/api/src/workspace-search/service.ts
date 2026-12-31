import type { Database } from "@personal-os/database";
import type {
  AgentAccessWorkItem,
  SearchableWorkspace,
  WorkspaceSearchPage,
  WorkspaceSearchQuery,
  WorkspaceSearchResult,
} from "@personal-os/domain";
import { type SQL, sql } from "drizzle-orm";
import { AppError } from "../errors.js";
import { type SearchSource, workspaceSearchSources } from "./sources.js";

/** A trigram index can look a word up only by three letters or digits in a row. */
export const indexedWord = /[\p{L}\p{N}]{3}/u;

export function timedOut(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return ("code" in error && error.code === "57014") || timedOut(error.cause);
}

/** Scope in SQL before matching. Queries stay on the server; only bounded previews leave it. */
export function createWorkspaceSearchService(db: Database) {
  return {
    async search(
      userId: string,
      workspace: SearchableWorkspace,
      query: WorkspaceSearchQuery,
      reviews: AgentAccessWorkItem[] = [],
      byPerson = false,
    ): Promise<WorkspaceSearchPage> {
      const literal = query.q.replace(/[\\%_]/g, "\\$&");
      const terms = [...new Set(query.q.toLocaleLowerCase("en-US").split(/\s+/).filter(Boolean))];
      if (terms.length > 12) throw new AppError("invalid_request", "Use at most 12 search terms.");
      const patterns = terms.map((term) => `%${term.replace(/[\\%_]/g, "\\$&")}%`);
      const all = (conditions: SQL[]) => sql.join(conditions, sql` AND `);
      const matches = (text: SQL, deep?: SearchSource["deep"]) => {
        const plain = (pattern: string) => sql`${text} ILIKE ${pattern}`;
        if (!deep) return all(patterns.map(plain));
        const within = (part: string) => (pattern: string) =>
          sql`(${plain(pattern)} OR ${sql.join(
            part.split("$term").map((piece) => sql.raw(piece)),
            sql`${pattern}`,
          )})`;
        const [first, ...others] = [...patterns].sort(
          (a, b) =>
            Number(indexedWord.test(b)) - Number(indexedWord.test(a)) || b.length - a.length,
        );
        // Nearly every message holds any one or two letters, and finding them means reading them all.
        if (!first || !indexedWord.test(first)) return all(patterns.map(plain));
        const found = within(deep.indexed)(first);
        // The longest word is the rarest, so the others are read only in the records it finds.
        return others.length
          ? sql`CASE WHEN ${found} THEN ${all(others.map(within(deep.each)))} ELSE FALSE END`
          : found;
      };
      const readsDeep = patterns.some((pattern) => indexedWord.test(pattern));
      const sources = workspaceSearchSources[workspace];
      const project = (deep: boolean) =>
        sources.map(
          (source) => sql`
        SELECT t.id::text AS id, ${source.kindSql ? sql.raw(source.kindSql) : sql`${source.kind}::text`} AS kind,
          ${sql.raw(source.title)} AS title, left(${sql.raw(source.preview)}, 240) AS preview,
          ${sql.raw(source.text)} AS document, ${sql.raw(source.href)} AS href,
          ${sql.raw(source.state)} AS state, ${sql.raw(source.startsAt ?? "NULL::text")} AS starts_at,
          ${sql.raw(source.at ?? "NULL::timestamptz")} AS at
        FROM ${sql.raw(source.from)} WHERE t.user_id = ${userId}::uuid AND (${sql.raw(source.where)})
          ${sql.raw(byPerson || !source.personOnly ? "" : `AND NOT (${source.personOnly})`)}
          AND (${matches(sql.raw(source.text), deep ? source.deep : undefined)})
      `,
        );
      const reviewed: SQL[] = [];
      if (reviews.length) {
        const projected = reviews.map((item) => ({
          id: item.id,
          kind: "Review",
          title: item.title,
          preview: Array.from(
            item.preview?.map((part) => `${part.label}: ${part.value}`).join(" · ") || item.summary,
          )
            .slice(0, 240)
            .join(""),
          document: `${item.title} ${item.summary} ${item.preview?.map((part) => part.value).join(" ") ?? ""}`,
          href: `/${workspace}?review=${encodeURIComponent(item.id)}`,
          state: null,
        }));
        reviewed.push(
          sql`SELECT r.*, NULL::text AS starts_at, NULL::timestamptz AS at FROM jsonb_to_recordset(${JSON.stringify(projected)}::jsonb) AS r(id text, kind text, title text, preview text, document text, href text, state text)
            WHERE ${matches(sql`document`)}`,
        );
      }
      const read = (deep: boolean, timeoutMs: number) =>
        db.transaction(async (tx) => {
          await tx.execute(sql.raw(`SET LOCAL statement_timeout = '${timeoutMs}ms'`));
          if (deep && workspace === "mail") {
            // PostgreSQL doesn't count the work of unpacking long messages, so on a full mailbox it
            // reads them all, which takes 12 s, instead of asking the index, which takes 0.3 s.
            await tx.execute(sql`SET LOCAL enable_seqscan = off`);
            // Enough to keep the found conversations in memory, so each is checked only once.
            await tx.execute(sql`SET LOCAL work_mem = '32MB'`);
          }
          return tx.execute<
            Omit<WorkspaceSearchResult, "startsAt"> & { starts_at: string | null }
          >(sql`
        WITH candidates AS (${sql.join([...project(deep), ...reviewed], sql` UNION ALL `)})
        SELECT id, kind, title, preview, href, state, starts_at FROM candidates
        WHERE (${query.kind} = 'all' OR (${query.kind} = 'reviews' AND kind = 'Review') OR (${query.kind} = 'content' AND kind <> 'Review'))
          AND (${query.includeArchived} OR state IS NULL OR state IN ('Pending', 'Hidden calendar'))
        ORDER BY CASE WHEN lower(title) = lower(${query.q}) THEN 0 WHEN title ILIKE ${`${literal}%`} THEN 1 ELSE 2 END,
          ts_rank_cd(to_tsvector('simple', document), plainto_tsquery('simple', ${query.q})) DESC,
          abs(extract(epoch FROM at - date_trunc('hour', now()))) NULLS FIRST, lower(title), kind, id
        LIMIT ${query.limit + 1} OFFSET ${query.offset}
      `);
        });
      let complete = readsDeep || !sources.some((source) => source.deep);
      let result: Awaited<ReturnType<typeof read>>;
      if (workspace !== "mail") result = await read(true, 2_000);
      else if (!readsDeep) result = await read(false, 3_000);
      // A word in thousands of messages can take too long to read; its subjects still answer.
      else
        result = await read(true, 5_000).catch((error: unknown) => {
          if (!timedOut(error)) throw error;
          complete = false;
          return read(false, 3_000);
        });
      return {
        items: result.rows
          .slice(0, query.limit)
          .map(({ starts_at: startsAt, ...row }) => (startsAt ? { ...row, startsAt } : row)),
        nextOffset: result.rows.length > query.limit ? query.offset + query.limit : null,
        coverage: complete ? "synced" : "without_message_text",
      };
    },
  };
}
