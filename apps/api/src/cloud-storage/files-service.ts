import {
  ConnectorError,
  type CredentialResult,
  type DropboxConnector,
  type DropboxCredentials,
  type DropboxFile,
  type GoogleConnector,
  type GoogleCredentials,
} from "@personal-os/connectors";
import {
  auditEvents,
  cloudStorageAccounts,
  cloudStorageChanges,
  cloudStorageFiles,
  type Database,
} from "@personal-os/database";
import {
  type ChangeCloudFilesInput,
  CLOUD_UNDO_DAYS,
  type CloudChange,
  type CloudChangeStatus,
  type CloudFile,
  type CloudFiles,
  icloudHides,
  type OpenedCloudFile,
  type SearchCloudFilesInput,
  searchCloudFilesInputSchema,
} from "@personal-os/domain";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { actingApp } from "../agents/acting-app.js";
import { auditValues } from "../audit.js";
import { AppError } from "../errors.js";
import { decryptJson, encryptJson } from "../security.js";
import type { Principal } from "../types.js";

type AccountRow = typeof cloudStorageAccounts.$inferSelect;
type ChangeRow = typeof cloudStorageChanges.$inferSelect;
type FileRow = typeof cloudStorageFiles.$inferSelect;
type MutationContext = { principal: Principal; requestId: string };
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** One pass stops here and the next one carries on, so a huge account can't hold up the others. */
const PASS_MS = MINUTE;
/** Google has no list of what changed that nohmi may read, so its names are read again daily. */
const RELIST_MS = DAY;
/** Longer than any provider call, so a change is never sent twice at once. */
const RETRY_MS = 5 * MINUTE;
const MAX_TEXT_BYTES = 200 * 1024;
const KEEP_CHANGES_MS = 90 * DAY;
const unsettled = ["asked", "waiting", "undoing"] as const;

const folderOf = (path: string) => path.slice(0, path.lastIndexOf("/"));
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const pathOf = ({ folder, name }: Pick<FileRow, "folder" | "name">) => `${folder ?? ""}/${name}`;
/** Dropbox ignores case in folders and does not always write it the same way. */
const sameFolder = (left: string, right: string) =>
  folderOf(left).toLowerCase() === folderOf(right).toLowerCase();
const samePath = (left: string, right: string) =>
  sameFolder(left, right) && nameOf(left) === nameOf(right);
/** The path nohmi asked for, or that path with the number Dropbox adds to a taken name. */
function landedAt(path: string, asked: string): boolean {
  if (samePath(path, asked)) return true;
  if (!sameFolder(path, asked)) return false;
  const name = nameOf(asked);
  const dot = name.lastIndexOf(".");
  const [stem, end] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  const got = nameOf(path);
  return (
    got.startsWith(stem) &&
    got.endsWith(end) &&
    /^ \(\d+\)$/.test(got.slice(stem.length, got.length - end.length))
  );
}
const refusal = (message: string) =>
  new ConnectorError({
    category: "rejected",
    code: "cloud_file_changed",
    disposition: "operator",
    message,
    status: 409,
  });
/** Matches a word anywhere, with the characters LIKE treats as wildcards taken literally. */
const containing = (word: string) => `%${word.replace(/[\\%_]/g, "\\$&")}%`;

const addressOf = (
  { provider, label }: Pick<AccountRow, "label" | "provider">,
  file: Pick<FileRow, "folder" | "name" | "remoteId">,
): string => {
  if (provider === "google") {
    const url = new URL("https://drive.google.com/open");
    url.searchParams.set("id", file.remoteId);
    if (label) url.searchParams.set("authuser", label);
    return url.href;
  }
  // Apple has no address for one file.
  if (provider === "icloud") return "https://www.icloud.com/iclouddrive/";
  const folder = (file.folder ?? "").split("/").map(encodeURIComponent).join("/");
  return `https://www.dropbox.com/home${folder}?preview=${encodeURIComponent(file.name)}`;
};

/** The state of a whole request: what it still waits for, or what came of it. */
function overall(rows: readonly ChangeRow[]): CloudChangeStatus {
  const order: CloudChangeStatus[] = ["asked", "waiting", "undoing", "done", "undone", "declined"];
  return order.find((status) => rows.some((row) => row.status === status)) ?? "failed";
}

export function createCloudStorageFilesService(options: {
  db: Database;
  dropbox: DropboxConnector;
  encryptionKey: string;
  google: Pick<GoogleConnector, "listDriveFiles">;
  now: () => Date;
}) {
  const { db, dropbox, encryptionKey, google, now } = options;

  /** Calls a provider and keeps the sign-in it renewed along the way. */
  async function using<C extends DropboxCredentials | GoogleCredentials, T>(
    account: Pick<AccountRow, "encryptedCredentials" | "id">,
    call: (credentials: C) => Promise<CredentialResult<T>>,
  ): Promise<T> {
    const [row] = await db
      .select({ stored: cloudStorageAccounts.encryptedCredentials })
      .from(cloudStorageAccounts)
      .where(eq(cloudStorageAccounts.id, account.id));
    if (!row?.stored) throw new AppError("not_found", "That storage account is no longer here.");
    const before = decryptJson<C>(row.stored, encryptionKey);
    const { credentials, value } = await call(before);
    if ((credentials as C).accessToken !== before.accessToken)
      await db
        .update(cloudStorageAccounts)
        .set({ encryptedCredentials: encryptJson(credentials, encryptionKey) })
        .where(
          and(
            eq(cloudStorageAccounts.id, account.id),
            sql`${cloudStorageAccounts.encryptedCredentials} = ${JSON.stringify(row.stored)}::jsonb`,
          ),
        );
    return value;
  }

  async function saveFiles(
    tx: Transaction,
    accountId: string,
    files: Omit<typeof cloudStorageFiles.$inferInsert, "accountId" | "seenAt">[],
    seenAt: Date,
  ) {
    if (!files.length) return;
    await tx
      .insert(cloudStorageFiles)
      // One statement can't touch the same file twice, and the last word on it is the true one.
      .values(
        [...new Map(files.map((file) => [file.remoteId, file])).values()].map((file) => ({
          ...file,
          accountId,
          seenAt,
        })),
      )
      .onConflictDoUpdate({
        target: [cloudStorageFiles.accountId, cloudStorageFiles.remoteId],
        set: {
          folder: sql`excluded.folder`,
          isFolder: sql`excluded.is_folder`,
          modifiedAt: sql`excluded.modified_at`,
          name: sql`excluded.name`,
          openedAt: sql`excluded.opened_at`,
          parentId: sql`excluded.parent_id`,
          revision: sql`excluded.revision`,
          // Two listings can overlap. The older one must not make a file look gone.
          seenAt: sql`greatest(${cloudStorageFiles.seenAt}, excluded.seen_at)`,
          size: sql`excluded.size`,
        },
      });
  }

  const dropboxRow = (file: DropboxFile) => ({
    folder: folderOf(file.path),
    modifiedAt: new Date(file.modifiedAt),
    name: file.name,
    remoteId: file.id,
    revision: file.revision,
    size: file.size,
  });

  /** One page of names, with where the next one starts. A null `next` means this was the last. */
  async function readPage(account: AccountRow, startedAt: Date, cursor: string | null) {
    if (account.provider === "google") {
      const page = await using<GoogleCredentials, Awaited<ReturnType<typeof listGoogle>>["value"]>(
        account,
        (credentials) => listGoogle(credentials, cursor),
      ).catch((error: unknown) => {
        // Google forgets where a list was after a while, so it starts over.
        if (cursor && error instanceof ConnectorError && error.status === 400) return null;
        throw error;
      });
      if (!page) return null;
      return {
        done: !page.nextPageToken,
        next: page.nextPageToken,
        save: (tx: Transaction) =>
          saveFiles(
            tx,
            account.id,
            page.files.map(({ id, modifiedAt, openedAt, ...file }) => ({
              ...file,
              modifiedAt: new Date(modifiedAt),
              openedAt: openedAt ? new Date(openedAt) : null,
              remoteId: id,
            })),
            startedAt,
          ),
      };
    }
    const page = await using<
      DropboxCredentials,
      Awaited<ReturnType<DropboxConnector["listFiles"]>>["value"]
    >(account, (credentials) => dropbox.listFiles(credentials, cursor));
    if (!page) return null;
    return {
      done: !page.more,
      next: page.cursor,
      async save(tx: Transaction) {
        for (const path of page.removed)
          await tx
            .delete(cloudStorageFiles)
            .where(
              and(
                eq(cloudStorageFiles.accountId, account.id),
                sql`starts_with(lower(${cloudStorageFiles.folder} || '/' || ${cloudStorageFiles.name} || '/'), lower(${`${path}/`}))`,
              ),
            );
        await saveFiles(tx, account.id, page.files.map(dropboxRow), startedAt);
      },
    };
  }
  const listGoogle = (credentials: GoogleCredentials, cursor: string | null) => {
    if (!google.listDriveFiles) throw new Error("Google file names are unavailable.");
    return google.listDriveFiles(credentials, cursor);
  };

  /**
   * Brings the names up to date and says whether it got to the end. `filesStartedAt` marks a full
   * list under way: what that list did not mention is gone. Dropbox then only sends what changed.
   */
  async function syncNames(account: AccountRow): Promise<boolean> {
    if (account.detail !== "files" || account.provider === "icloud") return true;
    const until = Date.now() + PASS_MS;
    const { filesReadAt } = account;
    let { filesCursor: cursor, filesStartedAt: startedAt } = account;
    if (!startedAt && account.provider === "google") {
      if (filesReadAt && now().getTime() - filesReadAt.getTime() < RELIST_MS) return true;
      cursor = null;
    }
    if (!cursor) startedAt = now();
    for (;;) {
      const seenAt = startedAt ?? now();
      const page = await readPage(account, seenAt, cursor);
      if (!page) {
        cursor = null;
        startedAt = now();
        continue;
      }
      const { done, next } = page;
      const listed = done ? startedAt : null;
      const current = await db.transaction(async (tx) => {
        const [held] = await tx
          .update(cloudStorageAccounts)
          .set({
            filesCursor: next,
            filesStartedAt: done ? null : startedAt,
            ...(done ? { filesReadAt: now() } : {}),
          })
          .where(
            // Signing in again with less access must not bring the names back.
            and(eq(cloudStorageAccounts.id, account.id), eq(cloudStorageAccounts.detail, "files")),
          )
          .returning({ id: cloudStorageAccounts.id });
        if (!held) return false;
        await page.save(tx);
        if (listed)
          await tx
            .delete(cloudStorageFiles)
            .where(
              and(
                eq(cloudStorageFiles.accountId, account.id),
                lt(cloudStorageFiles.seenAt, listed),
              ),
            );
        return true;
      });
      if (!current || done) return true;
      cursor = next;
      if (Date.now() > until) return false;
    }
  }

  /** What this person or agent may look at. An account that is off for agents isn't there at all. */
  const visible = ({ actorType, userId }: Principal): SQL | undefined =>
    and(
      eq(cloudStorageAccounts.userId, userId),
      actorType === "user" ? undefined : ne(cloudStorageAccounts.agentAccess, "off"),
    );

  async function reachable(
    executor: Pick<Database, "select">,
    principal: Principal,
    accountId: string,
    access: "change" | "read",
  ): Promise<AccountRow> {
    const [account] = await executor
      .select()
      .from(cloudStorageAccounts)
      .where(and(eq(cloudStorageAccounts.id, accountId), visible(principal)));
    if (!account) throw new AppError("not_found", "That storage account is not available.");
    const held = principal.actorType === "user" ? account.grantedAccess : account.agentAccess;
    if (held !== "change" && held !== access)
      throw new AppError(
        "forbidden",
        principal.actorType === "user"
          ? "Sign in again to let nohmi do that."
          : "The person has not allowed changes in this account.",
      );
    return account;
  }

  const parent = alias(cloudStorageFiles, "parent");
  const shown = (
    account: Pick<AccountRow, "id" | "label" | "provider">,
    file: FileRow,
    parentName: string | null,
  ): CloudFile => ({
    id: file.remoteId,
    accountId: account.id,
    provider: account.provider,
    name: file.name,
    folder: file.folder === null ? (parentName ?? "") : file.folder.slice(1),
    size: file.size,
    modifiedAt: file.modifiedAt.toISOString(),
    openedAt: file.openedAt?.toISOString() ?? null,
    url: addressOf(account, file),
  });
  const files = () =>
    db
      .select({ account: cloudStorageAccounts, file: cloudStorageFiles, parentName: parent.name })
      .from(cloudStorageFiles)
      .innerJoin(cloudStorageAccounts, eq(cloudStorageAccounts.id, cloudStorageFiles.accountId))
      .leftJoin(
        parent,
        and(
          eq(parent.accountId, cloudStorageFiles.accountId),
          eq(parent.remoteId, cloudStorageFiles.parentId),
        ),
      );

  function present(rows: readonly ChangeRow[], account: AccountRow): CloudChange {
    const first = rows[0] as ChangeRow;
    const recent = now().getTime() - first.createdAt.getTime() < CLOUD_UNDO_DAYS * DAY;
    return {
      id: first.batchId,
      accountId: account.id,
      provider: account.provider,
      askedBy: first.askedBy,
      reason: first.reason,
      status: overall(rows),
      canUndo:
        recent &&
        account.grantedAccess === "change" &&
        // The Mac that made an iCloud change is the only one that can take it back.
        rows.some(
          ({ revision, status }) =>
            status === "done" && (account.provider !== "icloud" || revision !== ""),
        ),
      bytes: rows.reduce((sum, { size, status }) => sum + (status === "failed" ? 0 : size), 0),
      createdAt: first.createdAt.toISOString(),
      files: rows.map(({ fromPath, problem, size, status, toPath }) => ({
        name: nameOf(fromPath),
        size,
        from: fromPath,
        to: toPath,
        status,
        problem,
      })),
    };
  }

  async function changes(principal: Principal, batchId?: string): Promise<CloudChange[]> {
    const rows = await db
      .select({ account: cloudStorageAccounts, change: cloudStorageChanges })
      .from(cloudStorageChanges)
      .innerJoin(cloudStorageAccounts, eq(cloudStorageAccounts.id, cloudStorageChanges.accountId))
      .where(
        and(
          visible(principal),
          batchId
            ? eq(cloudStorageChanges.batchId, batchId)
            : gte(cloudStorageChanges.createdAt, new Date(now().getTime() - CLOUD_UNDO_DAYS * DAY)),
        ),
      )
      .orderBy(desc(cloudStorageChanges.createdAt), asc(cloudStorageChanges.position))
      .limit(2_000);
    const batches = new Map<string, { account: AccountRow; rows: ChangeRow[] }>();
    for (const { account, change } of rows) {
      const batch = batches.get(change.batchId) ?? { account, rows: [] };
      batch.rows.push(change);
      batches.set(change.batchId, batch);
    }
    return [...batches.values()].slice(0, 50).map((batch) => present(batch.rows, batch.account));
  }
  async function change(principal: Principal, batchId: string): Promise<CloudChange> {
    const [found] = await changes(principal, batchId);
    if (!found) throw new AppError("not_found", "That change is no longer here.");
    return found;
  }

  async function record(
    tx: Transaction,
    { principal, requestId }: MutationContext,
    action: string,
    batchId: string,
    after: Record<string, unknown>,
  ) {
    await tx.insert(auditEvents).values(
      auditValues({
        action: `cloud_storage.${action}`,
        entityId: batchId,
        entityType: "cloud_storage_change",
        before: null,
        after,
        principal,
        requestId,
      }),
    );
  }

  /**
   * Makes one change and says where the file ended up. The file goes by its id, so another file that
   * took its place is never touched, and a try whose answer was lost is recognized by its result.
   */
  async function perform(account: AccountRow, row: ChangeRow): Promise<string | null> {
    const call = <T>(run: (credentials: DropboxCredentials) => Promise<CredentialResult<T>>) =>
      using<DropboxCredentials, T>(account, run);
    const undoing = row.status === "undoing";
    async function move(from: string, to: string): Promise<DropboxFile> {
      const at = await call((credentials) => dropbox.findFile(credentials, row.remoteId));
      if (!at) throw refusal("That file is no longer in Dropbox.");
      if (!samePath(at.path, from)) {
        if (landedAt(at.path, to)) return at;
        throw refusal("That file was moved in the meantime.");
      }
      return call((credentials) => dropbox.moveFile(credentials, row.remoteId, to));
    }
    async function restore(): Promise<DropboxFile> {
      const at = await call((credentials) => dropbox.findFile(credentials, row.fromPath));
      if (at?.id === row.remoteId) return at;
      if (at) throw refusal("Another file has its name now.");
      return call((credentials) => dropbox.restoreFile(credentials, row.fromPath, row.revision));
    }
    if (undoing || row.toPath) {
      const file = !row.toPath
        ? await restore()
        : undoing
          ? await move(row.toPath, row.fromPath)
          : await move(row.fromPath, row.toPath);
      await db.transaction((tx) => saveFiles(tx, account.id, [dropboxRow(file)], now()));
      return undoing ? row.toPath : file.path;
    }
    try {
      // Its id finds the file even where it was renamed while the question waited.
      await call((credentials) => dropbox.trashFile(credentials, row.remoteId, row.revision));
    } catch (error) {
      // Already gone, perhaps by an earlier try whose answer was lost. It can still be brought back.
      if (!(error instanceof ConnectorError && error.category === "not_found")) throw error;
    }
    await db
      .delete(cloudStorageFiles)
      .where(
        and(
          eq(cloudStorageFiles.accountId, account.id),
          eq(cloudStorageFiles.remoteId, row.remoteId),
        ),
      );
    return null;
  }

  /**
   * Takes a claimed change again right before it is sent, since those ahead of it can take longer
   * than a claim lasts. Null when it is no longer this pass's to send. False when an agent asked for
   * it and the person has turned that off. What they said yes to themselves still goes ahead.
   */
  async function stillWanted(accountId: string, row: ChangeRow): Promise<boolean | null> {
    const [held] = await db
      .update(cloudStorageChanges)
      .set({ triedAt: now() })
      .where(
        and(
          eq(cloudStorageChanges.id, row.id),
          eq(cloudStorageChanges.status, row.status),
          eq(cloudStorageChanges.triedAt, row.triedAt as Date),
        ),
      )
      .returning({ id: cloudStorageChanges.id });
    if (!held) return null;
    if (row.actorType === "user" || row.kind === "trash" || row.status === "undoing") return true;
    const [account] = await db
      .select({ agentAccess: cloudStorageAccounts.agentAccess })
      .from(cloudStorageAccounts)
      .where(eq(cloudStorageAccounts.id, accountId));
    return account?.agentAccess === "change";
  }

  return {
    syncNames,
    changes,
    change,

    async search(principal: Principal, input: SearchCloudFilesInput): Promise<CloudFiles> {
      const { q, accountId, sort, offset, limit } = searchCloudFilesInputSchema.parse(input);
      const [found, accounts] = await Promise.all([
        files()
          .where(
            and(
              visible(principal),
              accountId ? eq(cloudStorageFiles.accountId, accountId) : undefined,
              eq(cloudStorageFiles.isFolder, false),
              ...q
                .split(/\s+/)
                .filter(Boolean)
                .map((word) =>
                  or(
                    sql`${cloudStorageFiles.name} ilike ${containing(word)}`,
                    sql`${cloudStorageFiles.folder} ilike ${containing(word)}`,
                    sql`${parent.name} ilike ${containing(word)}`,
                  ),
                ),
            ),
          )
          .orderBy(
            {
              best: desc(cloudStorageFiles.modifiedAt),
              largest: desc(cloudStorageFiles.size),
              oldest: asc(
                sql`greatest(${cloudStorageFiles.modifiedAt}, ${cloudStorageFiles.openedAt})`,
              ),
            }[sort],
            asc(cloudStorageFiles.remoteId),
          )
          .offset(offset)
          .limit(limit + 1),
        db
          .select({ id: cloudStorageAccounts.id })
          .from(cloudStorageAccounts)
          .where(
            and(
              visible(principal),
              accountId ? eq(cloudStorageAccounts.id, accountId) : undefined,
              eq(cloudStorageAccounts.detail, "files"),
              isNull(cloudStorageAccounts.filesReadAt),
            ),
          ),
      ]);
      return {
        files: found
          .slice(0, limit)
          .map(({ account, file, parentName }) => shown(account, file, parentName)),
        more: found.length > limit,
        reading: accounts.map(({ id }) => id),
      };
    },

    async open(context: MutationContext, accountId: string, id: string): Promise<OpenedCloudFile> {
      const account = await reachable(db, context.principal, accountId, "read");
      if (account.provider === "icloud")
        throw new AppError(
          "conflict",
          "nohmi can’t open iCloud files yet. It can find, move and trash them.",
        );
      const [found] = await files().where(
        and(
          eq(cloudStorageFiles.accountId, accountId),
          eq(cloudStorageFiles.remoteId, id),
          eq(cloudStorageFiles.isFolder, false),
        ),
      );
      if (!found) throw new AppError("not_found", "That file is no longer there.");
      const { url } = await using<DropboxCredentials, { url: string }>(account, (credentials) =>
        dropbox.openFile(credentials, found.file.remoteId),
      );
      const text =
        found.file.size <= MAX_TEXT_BYTES ? await dropbox.readText(url, MAX_TEXT_BYTES) : null;
      // Which file was opened stays with the account it is in, so only its size is written down.
      await db.transaction((tx) =>
        record(tx, context, "file_opened", accountId, { size: found.file.size }),
      );
      return { file: shown(account, found.file, found.parentName), text, downloadUrl: url };
    },

    /** Moves start right away. An agent's cleanup waits for the person's yes. */
    async request(context: MutationContext, input: ChangeCloudFilesInput): Promise<CloudChange> {
      const { principal } = context;
      const batchId = crypto.randomUUID();
      await db.transaction(async (tx) => {
        const account = await reachable(tx, principal, input.accountId, "change");
        if (
          account.provider === "icloud" &&
          input.files.some((file) => "moveTo" in file && icloudHides(file.moveTo))
        )
          throw new AppError(
            "invalid_request",
            "iCloud would hide a file there. Leave out names that start with a dot or end in .nosync, .icloud or .tmp.",
          );
        const ids = input.files.map((file) => file.id);
        const known = await tx
          .select()
          .from(cloudStorageFiles)
          .where(
            and(
              eq(cloudStorageFiles.accountId, account.id),
              inArray(cloudStorageFiles.remoteId, ids),
              eq(cloudStorageFiles.isFolder, false),
            ),
          )
          .for("update");
        const missing = ids.filter((id) => !known.some(({ remoteId }) => remoteId === id));
        if (missing.length)
          throw new AppError(
            "not_found",
            `${missing.length === 1 ? "One file is" : `${missing.length} files are`} no longer there: ${missing.join(", ")}`,
          );
        const [busy] = await tx
          .select({ path: cloudStorageChanges.fromPath })
          .from(cloudStorageChanges)
          .where(
            and(
              eq(cloudStorageChanges.accountId, account.id),
              inArray(cloudStorageChanges.remoteId, ids),
              inArray(cloudStorageChanges.status, [...unsettled]),
            ),
          )
          .limit(1);
        if (busy)
          throw new AppError("conflict", `${nameOf(busy.path)} already has a change waiting.`);
        const asks = principal.actorType !== "user" && input.files.some((file) => "trash" in file);
        const askedBy = await actingApp(tx, principal);
        await tx.insert(cloudStorageChanges).values(
          input.files.map((file, position) => {
            const row = known.find(({ remoteId }) => remoteId === file.id) as FileRow;
            return {
              accountId: account.id,
              actorId: principal.actorId,
              actorType: principal.actorType,
              askedBy,
              batchId,
              createdAt: now(),
              fromPath: pathOf(row),
              kind: "trash" in file ? ("trash" as const) : ("move" as const),
              position,
              reason: input.reason,
              remoteId: row.remoteId,
              revision: row.revision ?? "",
              size: row.size,
              status: asks ? ("asked" as const) : ("waiting" as const),
              toPath: "trash" in file ? null : file.moveTo,
            };
          }),
        );
        await record(tx, context, asks ? "change_asked" : "change_started", batchId, {
          files: ids.length,
        });
      });
      return change(principal, batchId);
    },

    async answer(context: MutationContext, batchId: string, yes: boolean): Promise<void> {
      await change(context.principal, batchId);
      await db.transaction(async (tx) => {
        const answered = await tx
          .update(cloudStorageChanges)
          .set({ status: yes ? "waiting" : "declined", finishedAt: now() })
          .where(
            and(eq(cloudStorageChanges.batchId, batchId), eq(cloudStorageChanges.status, "asked")),
          )
          .returning({ id: cloudStorageChanges.id });
        if (!answered.length) throw new AppError("conflict", "That was already answered.");
        await record(tx, context, yes ? "change_approved" : "change_declined", batchId, {
          files: answered.length,
        });
      });
    },

    async undo(context: MutationContext, batchId: string): Promise<CloudChange> {
      const { accountId, canUndo } = await change(context.principal, batchId);
      if (!canUndo) throw new AppError("conflict", "That can’t be undone any more.");
      await db.transaction(async (tx) => {
        await reachable(tx, context.principal, accountId, "change");
        const undone = await tx
          .update(cloudStorageChanges)
          .set({ status: "undoing", triedAt: null, finishedAt: now(), problem: null })
          .where(
            and(eq(cloudStorageChanges.batchId, batchId), eq(cloudStorageChanges.status, "done")),
          )
          .returning({ id: cloudStorageChanges.id });
        await record(tx, context, "change_undone", batchId, { files: undone.length });
      });
      return change(context.principal, batchId);
    },

    /** Sends waiting changes to the provider. A change counts as done only on its answer. */
    async runChanges(): Promise<{ done: number; failed: number }> {
      const at = now();
      await db
        .delete(cloudStorageChanges)
        .where(lt(cloudStorageChanges.createdAt, new Date(at.getTime() - KEEP_CHANGES_MS)));
      // A question nobody answered leaves the page after this long, so it lets go of its files.
      await db
        .update(cloudStorageChanges)
        .set({ status: "declined", finishedAt: at })
        .where(
          and(
            eq(cloudStorageChanges.status, "asked"),
            lt(cloudStorageChanges.createdAt, new Date(at.getTime() - CLOUD_UNDO_DAYS * DAY)),
          ),
        );
      const claimed = await db
        .update(cloudStorageChanges)
        .set({ triedAt: at })
        .where(
          inArray(
            cloudStorageChanges.id,
            db
              .select({ id: cloudStorageChanges.id })
              .from(cloudStorageChanges)
              .where(
                and(
                  inArray(cloudStorageChanges.status, ["waiting", "undoing"]),
                  // iCloud's changes wait for the person's Mac to come and get them.
                  notInArray(
                    cloudStorageChanges.accountId,
                    db
                      .select({ id: cloudStorageAccounts.id })
                      .from(cloudStorageAccounts)
                      .where(eq(cloudStorageAccounts.provider, "icloud")),
                  ),
                  or(
                    isNull(cloudStorageChanges.triedAt),
                    lt(cloudStorageChanges.triedAt, new Date(at.getTime() - RETRY_MS)),
                  ),
                ),
              )
              .orderBy(asc(cloudStorageChanges.createdAt), asc(cloudStorageChanges.position))
              .limit(200)
              .for("update", { skipLocked: true }),
          ),
        )
        .returning();
      if (!claimed.length) return { done: 0, failed: 0 };
      const accounts = await db
        .select()
        .from(cloudStorageAccounts)
        .where(inArray(cloudStorageAccounts.id, [...new Set(claimed.map((row) => row.accountId))]));
      const count = { done: 0, failed: 0 };
      await Promise.all(
        accounts.map(async (account) => {
          // Undone backwards, so files that traded places find their way back.
          const queue = claimed
            .filter(({ accountId }) => accountId === account.id)
            .sort(
              (left, right) =>
                left.createdAt.getTime() - right.createdAt.getTime() ||
                (left.status === "undoing" ? -1 : 1) * (left.position - right.position),
            );
          for (const row of queue) {
            const undoing = row.status === "undoing";
            const allowed = await stillWanted(account.id, row);
            if (allowed === null) continue;
            let values: Partial<ChangeRow>;
            try {
              if (!allowed) throw refusal("You turned this off for agents before it happened.");
              const toPath = await perform(account, row);
              values = { status: undoing ? "undone" : "done", toPath, problem: null };
              count.done += 1;
            } catch (error) {
              const later =
                !(error instanceof ConnectorError) ||
                (error.disposition === "retry" && error.category !== "rejected");
              const waited = at.getTime() - (row.finishedAt ?? row.createdAt).getTime();
              // The provider is out of reach, so the rest of this account would fail too.
              if (later && waited < DAY) return;
              count.failed += 1;
              values = {
                // An undo that failed leaves the change as it was, with the reason beside it.
                status: undoing ? "done" : "failed",
                problem: later
                  ? "Dropbox couldn’t be reached."
                  : (error as ConnectorError).disposition === "reconnect"
                    ? "Sign in to Dropbox again first."
                    : (error as ConnectorError).message,
              };
            }
            await db
              .update(cloudStorageChanges)
              .set({ ...values, finishedAt: now() })
              .where(
                and(eq(cloudStorageChanges.id, row.id), eq(cloudStorageChanges.status, row.status)),
              );
          }
        }),
      );
      return count;
    },
  };
}
