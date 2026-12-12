import { resolve } from "node:path";
import {
  auditEvents,
  calendarAccounts,
  createDatabaseClient,
  type DatabaseClient,
  mailDrafts,
  migrateDatabase,
  users,
} from "@personal-os/database";
import { createMailDraftInputSchema } from "@personal-os/domain";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { eq } from "drizzle-orm";
import type { ConnectedMailGateway } from "./connector-service.js";
import { createMailService } from "./mail-service.js";

/**
 * Mail delivery recovery (NOH-152): a lost create acknowledgement, two devices
 * and a provider that answers after the send claim times out must never leave
 * two drafts or produce a second provider send.
 */
describe.sequential("mail draft recovery", () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let service: ReturnType<typeof createMailService>;
  let userId: string;
  let accountId: string;
  let otherAccountId: string;
  let clock = new Date("2026-12-05T12:00:00.000Z");
  const send = vi.fn<ConnectedMailGateway["send"]>(async () => undefined);
  const gateway: ConnectedMailGateway = {
    send,
    update: vi.fn<ConnectedMailGateway["update"]>(async () => undefined),
  };
  const context = (requestId: string) => ({
    principal: {
      actorId: userId,
      actorType: "user" as const,
      scopes: new Set(["mail:read" as const, "mail:write" as const]),
      userId,
    },
    requestId,
  });
  const advance = (milliseconds: number) => {
    clock = new Date(clock.getTime() + milliseconds);
  };
  /** Holds the provider call open until the test settles it. */
  function deferredProviderSend() {
    let settle: { reject: (error: unknown) => void; resolve: () => void } | undefined;
    let started: () => void = () => undefined;
    const startedPromise = new Promise<void>((resolveStarted) => {
      started = resolveStarted;
    });
    send.mockImplementationOnce(
      () =>
        new Promise<void>((resolveSend, rejectSend) => {
          settle = { reject: rejectSend, resolve: resolveSend };
          started();
        }),
    );
    return {
      reject: (error: unknown) => settle?.reject(error),
      resolve: () => settle?.resolve(),
      started: startedPromise,
    };
  }
  const draftInput = (subject: string, extra: Record<string, unknown> = {}) =>
    createMailDraftInputSchema.parse({
      accountId,
      body: "Recovery body",
      subject,
      to: [{ address: "person@example.com", name: null }],
      ...extra,
    });
  const stored = async (id: string) =>
    (await database.db.select().from(mailDrafts).where(eq(mailDrafts.id, id)))[0];

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve(process.cwd(), "packages/database/migrations"));
    const [user] = await database.db
      .insert(users)
      .values({ displayName: "Recovery", email: "recovery@example.test", passwordHash: "unused" })
      .returning();
    if (!user) throw new Error("Fixture user was not created.");
    userId = user.id;
    const [account, other] = await database.db
      .insert(calendarAccounts)
      .values(
        ["primary", "secondary"].map((name) => ({
          calendarEnabled: true,
          email: `${name}@example.test`,
          label: name,
          mailEnabled: true,
          provider: "google" as const,
          providerAccountId: name,
          userId,
        })),
      )
      .returning();
    if (!account || !other) throw new Error("Fixture accounts were not created.");
    accountId = account.id;
    otherAccountId = other.id;
    service = createMailService({
      db: database.db,
      gateway,
      now: () => clock,
      reviewSigningKey: "mail-recovery-signing-key-for-tests",
    });
  }, 120_000);

  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  beforeEach(async () => {
    send.mockReset();
    send.mockImplementation(async () => undefined);
    clock = new Date("2026-12-05T12:00:00.000Z");
    await database.db.delete(mailDrafts);
  });

  it("replays a create whose acknowledgement was lost instead of creating a second draft", async () => {
    const clientRequestId = "11111111-1111-4111-8111-111111111111";
    const first = await service.createDraft(userId, draftInput("Lost ack", { clientRequestId }));
    // The client never saw `first`; it retries the identical request.
    const replay = await service.createDraft(userId, draftInput("Lost ack", { clientRequestId }));
    expect(replay.id).toBe(first.id);
    expect(await database.db.select().from(mailDrafts)).toHaveLength(1);

    // A replay returns the draft's current record, even after a later save.
    const saved = await service.updateDraft(userId, first.id, {
      ...draftInput("Lost ack edited"),
      expectedUpdatedAt: first.updatedAt,
    });
    await expect(
      service.createDraft(userId, draftInput("Lost ack", { clientRequestId })),
    ).resolves.toMatchObject({
      id: first.id,
      subject: "Lost ack edited",
      updatedAt: saved.updatedAt,
    });

    // Creates without an identity keep their existing behavior.
    await service.createDraft(userId, draftInput("No identity"));
    await service.createDraft(userId, draftInput("No identity"));
    expect(await database.db.select().from(mailDrafts)).toHaveLength(3);
  });

  it("gives concurrent devices one draft for one create identity", async () => {
    const clientRequestId = "22222222-2222-4222-8222-222222222222";
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        service.createDraft(userId, draftInput("Two devices", { clientRequestId })),
      ),
    );
    expect(new Set(results.map((draft) => draft.id)).size).toBe(1);
    expect(await database.db.select().from(mailDrafts)).toHaveLength(1);
  });

  it("refuses an identity reused for different content and scopes it to the mailbox", async () => {
    const clientRequestId = "33333333-3333-4333-8333-333333333333";
    const first = await service.createDraft(userId, draftInput("Original", { clientRequestId }));
    await expect(
      service.createDraft(userId, draftInput("Different", { clientRequestId })),
    ).rejects.toMatchObject({
      code: "conflict",
      details: { clientRequestId, reason: "create_identity_reused" },
    });
    const otherMailbox = await service.createDraft(
      userId,
      draftInput("Original", { accountId: otherAccountId, clientRequestId }),
    );
    expect(otherMailbox.id).not.toBe(first.id);
    expect(await database.db.select().from(mailDrafts)).toHaveLength(2);
  });

  it("settles a provider answer that arrives after the claim timeout without a second send", async () => {
    const draft = await service.createDraft(userId, draftInput("Slow provider"));
    const provider = deferredProviderSend();
    const sending = service.sendDraft(
      userId,
      { confirmedUpdatedAt: draft.updatedAt, draftId: draft.id },
      context("slow-send"),
    );
    await provider.started;
    advance(3 * 60 * 1_000);

    // Another device sees an unsettled send and cannot resubmit it.
    const [listed] = await service.listDrafts(userId);
    expect(listed).toMatchObject({ reconciliationState: "sent_mail_review_required" });
    await expect(
      service.sendDraft(
        userId,
        { confirmedUpdatedAt: listed?.updatedAt ?? draft.updatedAt, draftId: draft.id },
        context("second-device-send"),
      ),
    ).rejects.toMatchObject({ code: "conflict", details: { reason: "stale_claim" } });

    provider.resolve();
    await expect(sending).resolves.toBeUndefined();
    expect(await stored(draft.id)).toMatchObject({ sendStatus: "sent" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("records a late provider acceptance after a person marked the send not sent", async () => {
    const draft = await service.createDraft(userId, draftInput("Late acceptance"));
    const provider = deferredProviderSend();
    const sending = service.sendDraft(
      userId,
      { confirmedUpdatedAt: draft.updatedAt, draftId: draft.id },
      context("late-send"),
    );
    await provider.started;
    advance(3 * 60 * 1_000);
    // Sent Mail is still empty, so the person records It was not sent and the
    // client saves the draft unchanged before unlocking it.
    const reconciled = await service.reconcileDraft(
      userId,
      draft.id,
      "not_sent",
      context("late-reconcile"),
    );
    expect(reconciled).toMatchObject({ sendStatus: "draft" });
    await service.updateDraft(userId, draft.id, {
      ...draftInput("Late acceptance"),
      expectedUpdatedAt: reconciled.updatedAt,
    });

    provider.resolve();
    await expect(sending).resolves.toBeUndefined();
    const after = await stored(draft.id);
    expect(after).toMatchObject({ sendStatus: "sent" });
    expect(after?.sentAt).not.toBeNull();
    const [audit] = await database.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.requestId, "late-send"));
    expect(audit).toMatchObject({ action: "mail.sent", after: { lateAcceptance: true } });

    // A retry from any device is refused; the provider is called once.
    await expect(
      service.sendDraft(
        userId,
        { confirmedUpdatedAt: after?.updatedAt.toISOString() ?? "", draftId: draft.id },
        context("late-retry"),
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("keeps a released send locked while its provider call may still complete", async () => {
    const draft = await service.createDraft(userId, draftInput("Released"));
    const provider = deferredProviderSend();
    const sending = service.sendDraft(
      userId,
      { confirmedUpdatedAt: draft.updatedAt, draftId: draft.id },
      context("released-send"),
    );
    await provider.started;
    advance(3 * 60 * 1_000);
    const reconciled = await service.reconcileDraft(
      userId,
      draft.id,
      "not_sent",
      context("released-reconcile"),
    );

    // A resend inside the in-flight window would race the original request.
    await expect(
      service.sendDraft(
        userId,
        { confirmedUpdatedAt: reconciled.updatedAt, draftId: draft.id },
        context("released-resend"),
      ),
    ).rejects.toMatchObject({
      code: "conflict",
      details: { reason: "earlier_send_may_still_complete", retrySafe: false },
    });
    expect(send).toHaveBeenCalledTimes(1);

    // The original request ends without acceptance; the window then passes.
    provider.reject(new Error("socket closed"));
    await expect(sending).rejects.toMatchObject({ code: "conflict" });
    expect(await stored(draft.id)).toMatchObject({ sendStatus: "draft" });
    advance(10 * 60 * 1_000);
    await expect(
      service.sendDraft(
        userId,
        { confirmedUpdatedAt: reconciled.updatedAt, draftId: draft.id },
        context("released-resend-after-window"),
      ),
    ).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(2);
    expect(await stored(draft.id)).toMatchObject({
      sendReleasedClaimId: null,
      sendStatus: "sent",
    });
  });

  it("keeps an interrupted send explicitly locked across a restart", async () => {
    const draft = await service.createDraft(userId, draftInput("Interrupted"));
    const provider = deferredProviderSend();
    const original = service
      .sendDraft(
        userId,
        { confirmedUpdatedAt: draft.updatedAt, draftId: draft.id },
        context("interrupted-send"),
      )
      .catch((error: unknown) => error);
    await provider.started;
    // The API process stops; a fresh instance reads the durable claim.
    const restarted = createMailService({
      db: database.db,
      gateway,
      now: () => clock,
      reviewSigningKey: "mail-recovery-signing-key-for-tests",
    });
    const [inProgress] = await restarted.listDrafts(userId);
    expect(inProgress).toMatchObject({ reconciliationState: "in_progress", sendStatus: "sending" });
    await expect(
      restarted.sendDraft(
        userId,
        { confirmedUpdatedAt: inProgress?.updatedAt ?? "", draftId: draft.id },
        context("interrupted-retry"),
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    advance(60 * 60 * 1_000);
    const [locked] = await restarted.listDrafts(userId);
    expect(locked).toMatchObject({ reconciliationState: "sent_mail_review_required" });
    await expect(
      restarted.sendDraft(
        userId,
        { confirmedUpdatedAt: locked?.updatedAt ?? "", draftId: draft.id },
        context("interrupted-retry-later"),
      ),
    ).rejects.toMatchObject({ code: "conflict", details: { userActionRequired: true } });
    await expect(
      restarted.updateDraft(userId, draft.id, {
        ...draftInput("Interrupted"),
        expectedUpdatedAt: locked?.updatedAt ?? "",
      }),
    ).rejects.toMatchObject({ code: "conflict" });
    expect(send).toHaveBeenCalledTimes(1);
    // Settle the abandoned request so it cannot outlive the test.
    provider.reject(new Error("never answered"));
    await original;
  });
});
