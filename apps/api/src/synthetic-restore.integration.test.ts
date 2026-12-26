import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import {
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  migrateDatabase,
  sessions,
  users,
} from "@personal-os/database";
import { createMailDraftInputSchema, knowledgeReceiptSchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createAuthService } from "./auth/service.js";
import type { ConnectedMailGateway } from "./connectors/service.js";
import { createKnowledgeExportService } from "./knowledge/export-service.js";
import { createKnowledgeLifecycleService } from "./knowledge/lifecycle-service.js";
import { createKnowledgeRecordService } from "./knowledge/record-service.js";
import { createMailService } from "./mail/service.js";
import { hashToken } from "./security.js";

// F7 exercises services only against data created here. Never start them on a production dump.
function services(client: DatabaseClient, now: () => Date, gateway: ConnectedMailGateway) {
  const config = { db: client.db, now, encryptionKey: Buffer.alloc(32, 17).toString("base64") };
  return {
    auth: createAuthService({ ...config, sessionTtlDays: 1 }),
    records: createKnowledgeRecordService(config),
    lifecycle: createKnowledgeLifecycleService(config),
    exporter: createKnowledgeExportService(config),
    mail: createMailService({ ...config, gateway, reviewSigningKey: "synthetic-restore-test" }),
    downloads: stagedDownloads(client),
  };
}

// I7 fixture only. Snapshot the bytes of an actual owner export independently of the source
// record so removing the record alone cannot make this test pass.
function stagedDownloads({ pool }: DatabaseClient) {
  return {
    async stage(userId: string, id: string, payload: string) {
      await pool.query(
        "CREATE TABLE fixture_downloads (owner_id uuid, id uuid PRIMARY KEY, payload text)",
      );
      await pool.query("INSERT INTO fixture_downloads VALUES ($1, $2, $3)", [userId, id, payload]);
    },
    async revoke(userId: string, id: string) {
      await pool.query("DELETE FROM fixture_downloads WHERE owner_id=$1 AND id=$2", [userId, id]);
    },
    async read(userId: string, id: string) {
      const result = await pool.query<{ payload: string }>(
        "SELECT payload FROM fixture_downloads WHERE owner_id=$1 AND id=$2",
        [userId, id],
      );
      return result.rows[0]?.payload ?? null;
    },
  };
}

async function postgres(container: StartedPostgreSqlContainer, tool: string, args: string[]) {
  const result = await container.exec([tool, "-U", container.getUsername(), ...args]);
  if (result.exitCode !== 0) throw new Error(`${tool} failed: ${result.output}`);
}

it("replays newer denials and checks simulated Sent Mail before reopening a restored snapshot", async () => {
  const container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
  let client: DatabaseClient | undefined;
  try {
    client = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(client.db, resolve(process.cwd(), "packages/database/migrations"));
    const userId = randomUUID();
    const session = randomUUID();
    const accountId = randomUUID();
    const downloadId = randomUUID();
    const marker = randomUUID();
    let clock = Date.parse("2026-12-18T10:00:00Z");
    const now = () => new Date(clock);
    await client.db.insert(users).values({
      id: userId,
      email: "restore@example.test",
      displayName: "Restore",
      passwordHash: "unused",
    });
    await client.db.insert(sessions).values({
      userId,
      tokenHash: hashToken(session),
      expiresAt: new Date(clock + 86_400_000),
    });
    await client.db.insert(calendarAccounts).values({
      id: accountId,
      userId,
      label: "Synthetic",
      provider: "google",
      providerAccountId: "synthetic",
      mailEnabled: true,
      email: "restore@example.test",
    });

    // Cut the snapshot after the claim commits but before provider acceptance. The simulated
    // mailbox survives the restore. Neither instance has access to a live connector.
    const dump = "/tmp/fixture.dump";
    const sent: Parameters<ConnectedMailGateway["send"]>[] = [];
    const gateway: ConnectedMailGateway = {
      async send(...request) {
        if (sent.length === 0)
          await postgres(container, "pg_dump", ["-Fc", "-f", dump, container.getDatabase()]);
        sent.push(request);
        throw new Error("Lost acknowledgement");
      },
      async update() {
        throw new Error("Unexpected provider write");
      },
    };
    const source = services(client, now, gateway);
    const owner = await source.auth.authenticateSession(session);
    const grant = await source.auth.createAccessToken(userId, {
      name: "Reader",
      scopes: ["knowledge:read"],
    });
    const { record } = knowledgeReceiptSchema.parse(
      await source.records.create(owner, {
        mutationKey: randomUUID(),
        content: {
          kind: "fact",
          value: {
            subject: "Recovery",
            predicate: "private note",
            value: { type: "string", value: marker },
          },
        },
        scope: { workspace: null },
        tags: ["fixture"],
        evidence: [{ type: "statement", wording: "The owner supplied this note." }],
      }),
    );
    if (record.trashVersion === undefined) throw new Error("Missing deletion version");
    const exported = await source.exporter.exportPage(owner, {});
    await source.downloads.stage(userId, downloadId, JSON.stringify(exported));
    const draft = await source.mail.createDraft(
      userId,
      createMailDraftInputSchema.parse({
        accountId,
        subject: randomUUID(),
        body: "Synthetic delivery",
        to: [{ address: "recipient@example.test", name: null }],
      }),
    );
    const input = { draftId: draft.id, confirmedUpdatedAt: draft.updatedAt };
    await expect(
      source.mail.sendDraft(userId, input, { principal: owner, requestId: randomUUID() }),
    ).rejects.toMatchObject({
      details: { partialEffect: true, draftReconciliationStatePersisted: true },
    });
    expect(sent).toHaveLength(1);

    // I6 fixture for an independently retained post-cutoff journal. Use the same deletion
    // revision and mutation key on both sides, never fresh authority over newer data.
    clock += 60_000;
    const changes = {
      erase: {
        action: "delete_now" as const,
        mutationKey: randomUUID(),
        recordId: record.id,
        expectedRevision: record.revision,
        expectedTrashVersion: record.trashVersion,
      },
      revokeTokenId: grant.id,
      revokeDownloadId: downloadId,
    };
    async function applyChanges(target: ReturnType<typeof services>) {
      const principal = await target.auth.authenticateSession(session);
      await target.auth.revokeAccessToken(userId, changes.revokeTokenId);
      await target.downloads.revoke(userId, changes.revokeDownloadId);
      await expect(target.lifecycle.mutate(principal, changes.erase)).resolves.toMatchObject({
        outcome: "forgotten",
      });
    }
    await applyChanges(source);
    await client.close();

    await postgres(container, "createdb", ["recovered"]);
    await postgres(container, "pg_restore", [
      "--exit-on-error",
      "--single-transaction",
      "-d",
      "recovered",
      dump,
    ]);
    const url = new URL(container.getConnectionUri());
    url.pathname = "/recovered";
    client = createDatabaseClient(url.toString());
    clock += 60 * 60_000;
    const restored = services(client, now, gateway);
    const principal = await restored.auth.authenticateSession(session);
    // Negative control inside the isolated drill. The uncorrected snapshot resurrects all three.
    const agent = await restored.auth.authenticateAccessToken(grant.token);
    const read = { id: record.id, purpose: "planning" as const };
    expect(JSON.stringify(await restored.records.get(agent, read))).toContain(marker);
    expect(await restored.downloads.read(userId, downloadId)).toContain(marker);
    await applyChanges(restored);
    await expect(restored.auth.authenticateAccessToken(grant.token)).rejects.toMatchObject({
      code: "unauthorized",
    });
    await expect(restored.records.get(agent, read)).rejects.toMatchObject({ code: "forbidden" });
    await expect(restored.downloads.read(userId, downloadId)).resolves.toBeNull();
    const forgotten = await restored.records.get(principal, read);
    expect(forgotten).toMatchObject({ state: "forgotten" });
    expect(JSON.stringify(forgotten)).not.toContain(marker);
    expect((await restored.exporter.exportPage(principal, {})).items).toEqual([]);

    const context = () => ({ principal, requestId: randomUUID() });
    await expect(restored.mail.sendDraft(userId, input, context())).rejects.toMatchObject({
      code: "conflict",
      details: { reason: "stale_claim" },
    });
    // Simulate the owner's Sent Mail inspection before authorizing reconciliation.
    expect(sent).toEqual([
      [
        userId,
        accountId,
        expect.objectContaining({
          subject: draft.subject,
          body: draft.body,
          to: draft.to,
        }),
      ],
    ]);
    await expect(
      restored.mail.reconcileDraft(userId, draft.id, "sent", context()),
    ).resolves.toMatchObject({ sendStatus: "sent" });
    expect(sent).toHaveLength(1);

    // Reopen on a new pool only after denial and reconciliation succeed. Replaying the
    // original request must still be harmless without any in-memory service state.
    await client.close();
    client = createDatabaseClient(url.toString());
    const reopened = services(client, now, gateway);
    const reopenedOwner = await reopened.auth.authenticateSession(session);
    await expect(reopened.auth.authenticateAccessToken(grant.token)).rejects.toMatchObject({
      code: "unauthorized",
    });
    await expect(reopened.downloads.read(userId, downloadId)).resolves.toBeNull();
    await expect(reopened.records.get(reopenedOwner, read)).resolves.toMatchObject({
      state: "forgotten",
    });
    await expect(
      reopened.mail.sendDraft(userId, input, { principal: reopenedOwner, requestId: randomUUID() }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(sent).toHaveLength(1);
  } finally {
    try {
      await client?.close();
    } finally {
      await container.stop();
    }
  }
}, 120_000);
