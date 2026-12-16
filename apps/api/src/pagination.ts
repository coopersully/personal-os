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

/**
 * An exact keyset boundary: the stored microsecond `createdAt` text and the row ID. It needs
 * no anchor lookup, so a deleted boundary row neither repeats nor skips a row.
 */
export type ExactCursor = { createdAt: string; id: string };

const EXACT_KEY = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u;

/** The column's stored value as UTC text with every microsecond, for an exact cursor. */
export function exactCreatedAtKey(column: AnyPgColumn): SQL<string> {
  return sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

export function encodeExactCursor(value: ExactCursor): string {
  return Buffer.from(`${value.createdAt}|${value.id}`, "utf8").toString("base64url");
}

export function decodeExactCursor(value: string): ExactCursor {
  const [createdAt, id, extra] = Buffer.from(value, "base64url").toString("utf8").split("|");
  const parsedId = idSchema.safeParse(id);
  if (!createdAt || !EXACT_KEY.test(createdAt) || !parsedId.success || extra !== undefined)
    throw new AppError("invalid_request", "The pagination cursor is invalid.");
  return { createdAt, id: parsedId.data };
}

/** Rows after an exact `(createdAt, id)` boundary, oldest first. */
export function afterExactCursor(
  columns: { createdAt: AnyPgColumn; id: AnyPgColumn },
  cursor: ExactCursor,
): SQL {
  return sql`(${columns.createdAt}, ${columns.id}) > (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`;
}
