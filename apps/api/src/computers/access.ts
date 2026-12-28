import { computerAccess, computerActions, type Database } from "@personal-os/database";
import { and, eq, inArray, or } from "drizzle-orm";

/** Withdraws what a connection asked for or started that no computer has picked up yet. */
export async function withdrawComputerActions(
  tx: Pick<Database, "update">,
  connectionIds: readonly string[],
  at: Date,
  computerId?: string,
) {
  if (!connectionIds.length) return;
  await tx
    .update(computerActions)
    .set({ status: "declined", reason: "This app no longer has access.", finishedAt: at })
    .where(
      and(
        inArray(computerActions.connectionId, [...connectionIds]),
        computerId ? eq(computerActions.computerId, computerId) : undefined,
        or(
          eq(computerActions.status, "asked"),
          // An app starts a wake-up by itself. Anything else that waits, the person said yes to.
          and(eq(computerActions.status, "waiting"), eq(computerActions.kind, "wake")),
        ),
      ),
    );
}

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
  await withdrawComputerActions(tx, connectionIds, at, computerId);
}
