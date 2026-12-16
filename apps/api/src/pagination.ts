import { idSchema } from "@personal-os/domain";
import { type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { AppError } from "./errors.js";

export type Cursor = {
  createdAt: Date;
  id: string;
};

export function encodeCursor(value: Cursor): string {
  return Buffer.from(`${value.createdAt.toISOString()}|${value.id}`, "utf8").toString("base64url");
}

export function decodeCursor(value: string): Cursor {
  const [createdAtValue, id, extra] = Buffer.from(value, "base64url").toString("utf8").split("|");
  const createdAt = new Date(String(createdAtValue));
  const parsedId = idSchema.safeParse(id);
  if (
    !createdAtValue ||
    !parsedId.success ||
    extra !== undefined ||
    Number.isNaN(createdAt.getTime())
  ) {
    throw new AppError("invalid_request", "The pagination cursor is invalid.");
  }
  return { createdAt, id: parsedId.data };
}

/**
 * Rows after a `(createdAt, id)` keyset cursor, newest first by default. The cursor's
 * timestamp is millisecond-precise but the column is microsecond-precise, so compare
 * against the anchor row's stored key; a row created in the same millisecond as the
 * page boundary is then never skipped. A deleted anchor falls back to the cursor time.
 * Pass the owner column so an anchor is only ever read from the caller's own rows.
 */
export function createdAtCursorCondition(
  table: PgTable,
  columns: { createdAt: AnyPgColumn; id: AnyPgColumn; userId?: AnyPgColumn },
  cursor: Cursor,
  options: { direction?: "asc" | "desc"; userId?: string } = {},
): SQL {
  const owned =
    columns.userId && options.userId ? sql` and ${columns.userId} = ${options.userId}` : sql``;
  const anchor = sql`coalesce((select ${columns.createdAt} from ${table} where ${columns.id} = ${cursor.id}${owned}), ${cursor.createdAt.toISOString()}::timestamptz)`;
  const after = options.direction === "asc" ? sql.raw(">") : sql.raw("<");
  return sql`(${columns.createdAt} ${after} ${anchor} or (${columns.createdAt} = ${anchor} and ${columns.id} ${after} ${cursor.id}))`;
}
