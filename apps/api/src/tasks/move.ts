import { createHmac, timingSafeEqual } from "node:crypto";
import { type Database, taskLists } from "@personal-os/database";
import { and, eq, inArray, isNull } from "drizzle-orm";

type DbTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type ListRow = typeof taskLists.$inferSelect;

/** Signs exactly what a move preview showed, so the move is refused once any of it changes. */
export const moveToken = (secret: string, preview: object): string =>
  createHmac("sha256", secret).update(JSON.stringify(preview)).digest("hex");

export function moveTokenMatches(secret: string, preview: object, candidate: string): boolean {
  const expected = Buffer.from(moveToken(secret, preview));
  const received = Buffer.from(candidate);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

/** Locks the person's own lists in one order, so two moves cannot wait on each other. */
export async function lockLists(
  transaction: DbTransaction,
  userId: string,
  ids: string[],
): Promise<ListRow[]> {
  return transaction
    .select()
    .from(taskLists)
    .where(
      and(
        inArray(taskLists.id, [...new Set(ids)].sort()),
        eq(taskLists.userId, userId),
        isNull(taskLists.deletedAt),
      ),
    )
    .orderBy(taskLists.id)
    .for("update");
}
