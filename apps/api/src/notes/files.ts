import { createHash } from "node:crypto";
import { type DatabaseClient, noteFiles, notePages, noteVersions } from "@personal-os/database";
import {
  type createNoteFileInputSchema,
  type NoteFile,
  type NoteFileContent,
  noteFileLimits,
  readImage,
} from "@personal-os/domain";
import { and, eq, inArray, lt, type SQL, sql } from "drizzle-orm";
import type { z } from "zod";
import { AppError } from "../errors.js";
import type { Principal } from "../types.js";

type Database = DatabaseClient["db"];
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** A picture nobody put on a page is kept this long: a page can wait on a device to be saved. */
const looseMs = 30 * 86_400_000;
const shownIn = (blocks: SQL) =>
  sql`${blocks} @> jsonb_build_array(jsonb_build_object('type', 'image', 'file', ${noteFiles.id}::text))`;
const unused = sql`not exists (select 1 from ${notePages} p where p.user_id = ${noteFiles.userId} and (p.cover = ${noteFiles.id} or ${shownIn(sql`p.blocks`)})) and not exists (select 1 from ${noteVersions} v where v.user_id = ${noteFiles.userId} and ${shownIn(sql`v.blocks`)})`;

/** Deletes pictures no page and no earlier version shows any more. */
export async function dropUnused(tx: Transaction, userId: string, which: SQL | undefined) {
  await tx.delete(noteFiles).where(and(eq(noteFiles.userId, userId), which, unused));
}
/** The pictures on some pages and in their earlier versions. */
export async function filesOn(tx: Transaction, pages: readonly string[]): Promise<string[]> {
  const ids = sql.join(
    pages.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const inside = (blocks: SQL) =>
    sql`jsonb_path_query(${blocks}, '$[*] ? (@.type == "image").file') #>> '{}'`;
  const { rows } = await tx.execute<{ file: string }>(sql`
    select cover::text as file from ${notePages} where id in (${ids}) and cover is not null
    union select ${inside(sql`blocks`)} from ${notePages} where id in (${ids})
    union select ${inside(sql`blocks`)} from ${noteVersions} where page_id in (${ids})`);
  return rows.map(({ file }) => file);
}
export const theseFiles = (ids: readonly string[]) => inArray(noteFiles.id, [...ids]);

export function createNoteFiles({
  db,
  now = () => new Date(),
}: {
  db: Database;
  now?: () => Date;
}) {
  /** When each person's unused pictures were last looked for. That reads every page they have. */
  const cleaned = new Map<string, number>();
  const personOnly = ({ actorType }: Principal) => {
    // An agent reads a page's words and captions. The pictures stay between the person and nohmi.
    if (actorType !== "user")
      throw new AppError("forbidden", "Pictures in Notes are only shown to the person.");
  };
  const about = { id: noteFiles.id, type: noteFiles.type, width: noteFiles.width };
  const columns = { ...about, height: noteFiles.height };
  return {
    async add(
      principal: Principal,
      { id, data }: z.output<typeof createNoteFileInputSchema>,
    ): Promise<NoteFile> {
      personOnly(principal);
      const bytes = Buffer.from(data, "base64");
      const image = readImage(bytes);
      if (!image) throw new AppError("invalid_request", "Use a JPEG, PNG, WebP or GIF picture.");
      if (bytes.length > noteFileLimits.bytes)
        throw new AppError("invalid_request", "That picture is too large.");
      const { userId } = principal;
      return db.transaction(async (tx) => {
        // One at a time for each person, so many at once can't go past the limit together.
        const lock = createHash("sha256").update(`note-files:${userId}`).digest().readBigInt64BE();
        await tx.execute(sql`select pg_advisory_xact_lock(${lock.toString()}::bigint)`);
        const at = now().getTime();
        if (at - (cleaned.get(userId) ?? 0) > 86_400_000) {
          await dropUnused(tx, userId, lt(noteFiles.createdAt, new Date(at - looseMs)));
          cleaned.set(userId, at);
        }
        const [kept] = await tx
          .select({ total: sql<number>`coalesce(sum(${noteFiles.size}), 0)::float8` })
          .from(noteFiles)
          .where(eq(noteFiles.userId, userId));
        if ((kept?.total ?? 0) + bytes.length > noteFileLimits.total)
          throw new AppError(
            "conflict",
            "Notes has no room for more pictures. Delete pages with pictures from Trash first.",
          );
        await tx
          .insert(noteFiles)
          .values({ id, userId, ...image, size: bytes.length, data: bytes, createdAt: now() })
          .onConflictDoNothing({ target: noteFiles.id });
        // A retry finds the picture it sent. Someone else's id stays unknown to the caller.
        const [file] = await tx
          .select(columns)
          .from(noteFiles)
          .where(and(eq(noteFiles.userId, userId), eq(noteFiles.id, id)));
        if (!file) throw new AppError("conflict", "Add the picture again.");
        return file;
      });
    },
    async get(principal: Principal, id: string): Promise<NoteFileContent> {
      personOnly(principal);
      const [file] = await db
        .select({ ...columns, data: noteFiles.data })
        .from(noteFiles)
        .where(and(eq(noteFiles.userId, principal.userId), eq(noteFiles.id, id)));
      if (!file) throw new AppError("not_found", "That picture is gone.");
      return { ...file, data: file.data.toString("base64") };
    },
  };
}
export type NoteFiles = ReturnType<typeof createNoteFiles>;
