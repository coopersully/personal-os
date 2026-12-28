import {
  cloudStorageAccounts,
  cloudStorageChanges,
  cloudStorageFiles,
  type Database,
} from "@personal-os/database";
import type { ICloudNames, ICloudOrder, ICloudResult, ICloudWork } from "@personal-os/domain";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { AppError } from "../errors.js";

type AccountRow = typeof cloudStorageAccounts.$inferSelect;
type ChangeRow = typeof cloudStorageChanges.$inferSelect;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Mac = { id: string; userId: string };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Apple tells nobody what changed, so the names are listed again this often. */
const RELIST_MS = 6 * HOUR;
/** A Mac can fall asleep halfway through a list. After this long it is asked for a new one. */
const LISTING_MS = 30 * MINUTE;
/** Longer than a Mac takes to report back, so a change is not sent again while it is at it. */
const RETRY_MS = 5 * MINUTE;
/** A laptop can stay shut for a long weekend. */
const GIVE_UP_MS = 7 * DAY;
/** How long a Mac may be away, or signed out, before another one starts over in its place. */
const HANDOVER_MS = 3 * DAY;
const MOST_CHANGES = 50;

const split = (path: string) => ({
  folder: path.slice(0, path.lastIndexOf("/")),
  name: path.slice(path.lastIndexOf("/") + 1),
});

/**
 * iCloud Drive through a Mac. Apple gives other apps no way in, so one of the person's Macs lists
 * the names and makes the changes. It calls nohmi every half minute; nohmi never calls it.
 */
export function createICloudService({ db, now }: { db: Database; now: () => Date }) {
  /** The account this Mac looks after, which is none while names are off. Locked until the end. */
  async function lookedAfter(tx: Transaction, mac: Mac): Promise<AccountRow | null> {
    const [account] = await tx
      .select()
      .from(cloudStorageAccounts)
      .where(
        and(
          eq(cloudStorageAccounts.userId, mac.userId),
          eq(cloudStorageAccounts.provider, "icloud"),
          eq(cloudStorageAccounts.detail, "files"),
        ),
      )
      .for("update");
    if (!account) return null;
    const { filesComputerId: holder, filesHeldAt: heldAt } = account;
    // Two Macs on one iCloud would only repeat each other, until one of them is put away.
    return holder && holder !== mac.id && heldAt && now().getTime() - heldAt.getTime() < HANDOVER_MS
      ? null
      : account;
  }

  /**
   * A file's id only means something on its own Mac, so a new one starts from nothing. It could be
   * signed in to another Apple account too, so the person lets agents in again themselves.
   */
  async function takeOver(tx: Transaction, account: AccountRow, mac: Mac): Promise<AccountRow> {
    await tx.delete(cloudStorageFiles).where(eq(cloudStorageFiles.accountId, account.id));
    await tx
      .update(cloudStorageChanges)
      .set({ status: "failed", problem: "Another Mac reads iCloud now.", finishedAt: now() })
      .where(
        and(
          eq(cloudStorageChanges.accountId, account.id),
          inArray(cloudStorageChanges.status, ["asked", "waiting"]),
        ),
      );
    // Without its revision a change can't be undone: the new Mac doesn't know that file.
    await tx
      .update(cloudStorageChanges)
      .set({
        revision: "",
        problem: sql`case when ${cloudStorageChanges.status} = 'undoing' then 'Another Mac reads iCloud now.' else ${cloudStorageChanges.problem} end`,
        status: sql`case when ${cloudStorageChanges.status} = 'undoing' then 'done' else ${cloudStorageChanges.status} end`,
      })
      .where(eq(cloudStorageChanges.accountId, account.id));
    const [taken] = await tx
      .update(cloudStorageAccounts)
      .set({
        ...(account.filesHeldAt ? { agentAccess: "off" as const } : {}),
        filesBlocked: false,
        filesComputerId: mac.id,
        filesCursor: null,
        filesHeldAt: now(),
        filesReadAt: null,
        filesStartedAt: null,
      })
      .where(eq(cloudStorageAccounts.id, account.id))
      .returning();
    return taken as AccountRow;
  }

  async function settle(tx: Transaction, account: AccountRow, result: ICloudResult): Promise<void> {
    const at = now();
    const [row] = await tx
      .select()
      .from(cloudStorageChanges)
      .where(
        and(
          eq(cloudStorageChanges.id, result.id),
          eq(cloudStorageChanges.accountId, account.id),
          // What the Mac did counts, also when nohmi had already given up waiting to hear it.
          or(
            eq(cloudStorageChanges.status, result.undo ? "undoing" : "waiting"),
            result.ok
              ? and(
                  eq(cloudStorageChanges.status, result.undo ? "done" : "failed"),
                  isNotNull(cloudStorageChanges.triedAt),
                  ne(cloudStorageChanges.revision, ""),
                )
              : undefined,
          ),
        ),
      )
      .for("update");
    if (!row) return;
    const undoing = result.undo;
    if (!result.ok) {
      await tx
        .update(cloudStorageChanges)
        .set({
          // An undo that failed leaves the change as it was, with the reason beside it.
          status: undoing ? "done" : "failed",
          problem: result.reason || "Your Mac couldn’t do it.",
          finishedAt: at,
        })
        .where(eq(cloudStorageChanges.id, row.id));
      return;
    }
    const file = and(
      eq(cloudStorageFiles.accountId, account.id),
      eq(cloudStorageFiles.remoteId, row.remoteId),
    );
    const path = result.path ?? null;
    if (path === null) await tx.delete(cloudStorageFiles).where(file);
    else {
      const place = { ...split(path), revision: row.revision, seenAt: at, size: row.size };
      await tx
        .insert(cloudStorageFiles)
        .values({
          ...place,
          accountId: account.id,
          modifiedAt: new Date(Number(row.revision) * 1000),
          remoteId: row.remoteId,
        })
        .onConflictDoUpdate({
          target: [cloudStorageFiles.accountId, cloudStorageFiles.remoteId],
          set: place,
        });
    }
    await tx
      .update(cloudStorageChanges)
      .set({
        status: undoing ? "undone" : "done",
        // Undoing keeps where the file had been. A taken name got a number, so the Mac's word counts.
        ...(!undoing && row.toPath && path ? { toPath: path } : {}),
        problem: null,
        finishedAt: at,
      })
      .where(eq(cloudStorageChanges.id, row.id));
  }

  /** Drops an agent's moves that still wait after the person turned agents down. */
  async function withdraw(tx: Transaction, account: AccountRow): Promise<void> {
    if (account.agentAccess === "change") return;
    await tx
      .update(cloudStorageChanges)
      .set({
        status: "failed",
        problem: "You turned this off for agents before it happened.",
        finishedAt: now(),
      })
      .where(
        and(
          eq(cloudStorageChanges.accountId, account.id),
          eq(cloudStorageChanges.status, "waiting"),
          eq(cloudStorageChanges.kind, "move"),
          ne(cloudStorageChanges.actorType, "user"),
        ),
      );
  }

  async function claim(tx: Transaction, account: AccountRow): Promise<ICloudOrder[]> {
    const at = now();
    const claimed = await tx
      .update(cloudStorageChanges)
      .set({ triedAt: at })
      .where(
        inArray(
          cloudStorageChanges.id,
          tx
            .select({ id: cloudStorageChanges.id })
            .from(cloudStorageChanges)
            .where(
              and(
                eq(cloudStorageChanges.accountId, account.id),
                inArray(cloudStorageChanges.status, ["waiting", "undoing"]),
                or(
                  isNull(cloudStorageChanges.triedAt),
                  lt(cloudStorageChanges.triedAt, new Date(at.getTime() - RETRY_MS)),
                ),
              ),
            )
            // The newest undo first, and each one backwards, so files that traded places go back.
            .orderBy(
              desc(eq(cloudStorageChanges.status, "undoing")),
              sql`case when ${cloudStorageChanges.status} = 'undoing' then ${cloudStorageChanges.createdAt} end desc`,
              asc(cloudStorageChanges.createdAt),
              sql`case when ${cloudStorageChanges.status} = 'undoing' then -${cloudStorageChanges.position} else ${cloudStorageChanges.position} end`,
            )
            .limit(MOST_CHANGES),
        ),
      )
      .returning();
    const undoing = (row: ChangeRow) => row.status === "undoing";
    return claimed
      .sort((left, right) => {
        if (undoing(left) !== undoing(right)) return undoing(left) ? -1 : 1;
        const order =
          left.createdAt.getTime() - right.createdAt.getTime() || left.position - right.position;
        return undoing(left) ? -order : order;
      })
      .map(orderOf);
  }

  function orderOf(row: ChangeRow): ICloudOrder {
    const { fromPath, id, remoteId: file, size, status, toPath } = row;
    const same = { id, file, size, changed: Number(row.revision), undo: status === "undoing" };
    if (status !== "undoing")
      return { ...same, kind: toPath ? "move" : "trash", from: fromPath, to: toPath };
    return toPath
      ? { ...same, kind: "move", from: toPath, to: fromPath }
      : { ...same, kind: "restore", from: fromPath, to: fromPath };
  }

  return {
    /** Gives up on changes no Mac came for, whether or not one ever reports again. */
    async expire(): Promise<void> {
      const at = now();
      const problem = "Your Mac didn’t get to it for a week.";
      const tooOld = (status: "undoing" | "waiting") =>
        and(
          eq(cloudStorageChanges.status, status),
          lt(
            sql`coalesce(${cloudStorageChanges.finishedAt}, ${cloudStorageChanges.createdAt})`,
            new Date(at.getTime() - GIVE_UP_MS).toISOString(),
          ),
          inArray(
            cloudStorageChanges.accountId,
            db
              .select({ id: cloudStorageAccounts.id })
              .from(cloudStorageAccounts)
              .where(eq(cloudStorageAccounts.provider, "icloud")),
          ),
        );
      await db
        .update(cloudStorageChanges)
        .set({ status: "failed", problem, finishedAt: at })
        .where(tooOld("waiting"));
      await db
        .update(cloudStorageChanges)
        .set({ status: "done", problem })
        .where(tooOld("undoing"));
    },

    /** Takes in what a Mac did and answers with what it should do next. */
    async work(mac: Mac, able: boolean, results: readonly ICloudResult[]): Promise<ICloudWork> {
      return db.transaction(async (tx) => {
        const held = await lookedAfter(tx, mac);
        const none = { list: null, changes: [] };
        if (!held) return none;
        if (held.filesComputerId === mac.id)
          for (const result of results) await settle(tx, held, result);
        // One check that failed says little, so its names stay until another Mac takes over.
        if (!able) return none;
        const account = held.filesComputerId === mac.id ? held : await takeOver(tx, held, mac);
        await withdraw(tx, account);
        const at = now();
        const age = (when: Date | null) => (when ? at.getTime() - when.getTime() : Infinity);
        if (age(account.filesHeldAt) > HOUR)
          await tx
            .update(cloudStorageAccounts)
            .set({ filesHeldAt: at })
            .where(eq(cloudStorageAccounts.id, account.id));
        let list: string | null = null;
        if (age(account.filesStartedAt) > LISTING_MS && age(account.filesReadAt) > RELIST_MS) {
          list = crypto.randomUUID();
          await tx
            .update(cloudStorageAccounts)
            .set({ filesCursor: list, filesStartedAt: at })
            .where(eq(cloudStorageAccounts.id, account.id));
        }
        return { list, changes: account.filesBlocked ? [] : await claim(tx, account) };
      });
    },

    /** Saves one part of a list. What the whole list did not mention is gone. */
    async saveNames(mac: Mac, page: ICloudNames): Promise<void> {
      await db.transaction(async (tx) => {
        const account = await lookedAfter(tx, mac);
        const { filesStartedAt: startedAt } = account ?? {};
        if (!account || !startedAt || account.filesCursor !== page.list)
          throw new AppError("conflict", "nohmi no longer needs this list.");
        const update = (values: Partial<AccountRow>) =>
          tx
            .update(cloudStorageAccounts)
            .set(values)
            .where(eq(cloudStorageAccounts.id, account.id));
        if (page.blocked) {
          // The start stays, so it is tried again after a while and not on every report.
          await update({ filesBlocked: true, filesCursor: null });
          return;
        }
        // A list being made can still hold what went to the trash in the meantime.
        const trashed = await tx
          .select({ id: cloudStorageChanges.remoteId })
          .from(cloudStorageChanges)
          .where(
            and(
              eq(cloudStorageChanges.accountId, account.id),
              eq(cloudStorageChanges.kind, "trash"),
              eq(cloudStorageChanges.status, "done"),
              gte(cloudStorageChanges.finishedAt, startedAt),
            ),
          );
        const gone = new Set(trashed.map(({ id }) => id));
        const files = [
          ...new Map(
            page.files.filter(({ id }) => !gone.has(id)).map((file) => [file.id, file]),
          ).values(),
        ];
        if (files.length)
          await tx
            .insert(cloudStorageFiles)
            .values(
              files.map(({ changed, id, path, size }) => ({
                ...split(path),
                accountId: account.id,
                modifiedAt: new Date(changed * 1000),
                remoteId: id,
                revision: String(changed),
                seenAt: startedAt,
                size,
              })),
            )
            .onConflictDoUpdate({
              target: [cloudStorageFiles.accountId, cloudStorageFiles.remoteId],
              set: {
                folder: sql`excluded.folder`,
                modifiedAt: sql`excluded.modified_at`,
                name: sql`excluded.name`,
                revision: sql`excluded.revision`,
                seenAt: sql`excluded.seen_at`,
                size: sql`excluded.size`,
              },
              // A file nohmi moved while the list was being made is where that move put it.
              setWhere: sql`${cloudStorageFiles.seenAt} <= excluded.seen_at`,
            });
        if (!page.done) return update({ filesBlocked: false }).then(() => undefined);
        await tx
          .delete(cloudStorageFiles)
          .where(
            and(
              eq(cloudStorageFiles.accountId, account.id),
              lt(cloudStorageFiles.seenAt, startedAt),
            ),
          );
        await update({
          filesBlocked: false,
          filesCursor: null,
          filesReadAt: now(),
          filesStartedAt: null,
        });
      });
    },
  };
}
