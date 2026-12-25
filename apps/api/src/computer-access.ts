import { computerAccess, computerActions, type Database } from "@personal-os/database";
import { and, eq, inArray } from "drizzle-orm";

/**
 * Ends what a connection could do on the person's computers, and withdraws what it asked for.
 * Connecting the same app again must not bring either back.
 */
export async function endComputerAccess(
  tx: Pick<Database, "delete" | "update">,
  connectionIds: readonly string[],
  at: Date,
  computerId?: string,
) {
  if (!connectionIds.length) return;
  await tx
    .delete(computerAccess)
    .where(
      and(
        inArray(computerAccess.connectionId, [...connectionIds]),
        computerId ? eq(computerAccess.computerId, computerId) : undefined,
      ),
    );
  await tx
    .update(computerActions)
    .set({ status: "declined", reason: "This app no longer has access.", finishedAt: at })
    .where(
      and(
        inArray(computerActions.connectionId, [...connectionIds]),
        computerId ? eq(computerActions.computerId, computerId) : undefined,
        eq(computerActions.status, "asked"),
      ),
    );
}
