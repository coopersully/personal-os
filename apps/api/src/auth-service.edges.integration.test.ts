import { resolve } from "node:path";
import { createDatabaseClient, type DatabaseClient, migrateDatabase } from "@personal-os/database";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { createAuthService } from "./auth-service.js";

describe.sequential("auth service edges", { timeout: 30_000 }, () => {
  let container: StartedPostgreSqlContainer;
  let database: DatabaseClient;
  let auth: ReturnType<typeof createAuthService>;
  let ownerId = "";
  let ownerToken = "";
  const now = () => new Date("2026-12-10T15:00:00Z");

  beforeAll(async () => {
    container = await new PostgreSqlContainer("postgres:17.5-alpine").start();
    database = createDatabaseClient(container.getConnectionUri());
    await migrateDatabase(database.db, resolve("packages/database/migrations"));
    auth = createAuthService({
      db: database.db,
      now,
      ownerEmails: ["owner@example.com"],
      registrationMode: "invite",
      sessionTtlDays: 30,
    });
    const session = await auth.register(
      {
        displayName: "Owner",
        email: "owner@example.com",
        password: "FixtureOnly123!",
        planningTimezone: "UTC",
      },
      { ipAddress: null, userAgent: "test" },
    );
    ownerId = session.user.id;
    ownerToken = session.token;
  }, 120_000);

  afterAll(async () => {
    await database?.close();
    await container?.stop();
  });

  it("makes an owner of an owner address once it is confirmed", async () => {
    expect(await auth.isOwner(ownerId)).toBe(false);
    expect((await auth.getUser(ownerId)).canManageInvitations).toBe(false);
    const confirmed = await auth.verifyEmail(await auth.createEmailVerificationToken(ownerId));
    expect(confirmed.canManageInvitations).toBe(true);
    expect(await auth.isOwner(ownerId)).toBe(true);

    // Moving away and back asks for a new confirmation.
    await auth.updateUser(ownerId, {
      currentPassword: "FixtureOnly123!",
      email: "owner-elsewhere@example.com",
    });
    const returned = await auth.updateUser(ownerId, {
      currentPassword: "FixtureOnly123!",
      email: "owner@example.com",
    });
    expect(returned.canManageInvitations).toBe(false);
    expect(await auth.isOwner(ownerId)).toBe(false);
  });

  it("treats an unknown account as neither an owner nor recoverable", async () => {
    const missing = crypto.randomUUID();
    expect(await auth.isOwner(missing)).toBe(false);
    expect(await auth.createPasswordResetToken("nobody@example.com")).toBeNull();
    await expect(auth.createEmailVerificationToken(missing)).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("stops links sent to the old address when the email changes", async () => {
    const invitation = await auth.createInvitation(ownerId, { expiresInDays: 3 });
    const { user } = await auth.register(
      {
        displayName: "Mover",
        email: "old-address@example.com",
        inviteCode: invitation.code,
        password: "FixtureOnly123!",
        planningTimezone: "UTC",
      },
      { ipAddress: null, userAgent: "test" },
    );
    const verification = await auth.createEmailVerificationToken(user.id);
    const reset = await auth.createPasswordResetToken("old-address@example.com");
    // Saving the same address again keeps the links that were sent to it.
    await auth.updateUser(user.id, { email: "old-address@example.com", displayName: "Moved" });
    expect((await auth.verifyEmail(verification)).emailVerified).toBe(true);

    const sentToOld = await auth.createEmailVerificationToken(user.id);
    await auth.updateUser(user.id, {
      currentPassword: "FixtureOnly123!",
      email: "someone-else@example.com",
    });
    await expect(auth.verifyEmail(sentToOld)).rejects.toMatchObject({ code: "invalid_request" });
    expect((await auth.getUser(user.id)).emailVerified).toBe(false);
    await expect(auth.resetPassword(reset?.token ?? "", "AnotherOnly123!")).rejects.toMatchObject({
      code: "invalid_request",
    });
    // A link requested just before the change can't be stored for the new address.
    await expect(
      auth.createEmailVerificationToken(user.id, "old-address@example.com"),
    ).rejects.toMatchObject({ code: "conflict" });
    const sentToNew = await auth.createEmailVerificationToken(user.id, "someone-else@example.com");
    expect((await auth.verifyEmail(sentToNew)).emailVerified).toBe(true);
  });

  it("creates an open invitation and only accepts live codes in invite mode", async () => {
    const invitation = await auth.createInvitation(ownerId, { expiresInDays: 3 });
    expect(invitation.email).toBeNull();
    expect(invitation.expiresAt).toBe("2026-12-13T15:00:00.000Z");
    expect(await auth.invitationDetails(invitation.code)).toEqual({ valid: true });
    expect(await auth.invitationDetails("not-a-real-code")).toEqual({ valid: false });
  });

  it("keeps chosen workspaces when setup progresses without a new selection", async () => {
    await auth.updateAccountSetup(ownerId, {
      action: "preferences",
      selectedWorkspaces: ["mail", "tasks"],
    });
    const progressed = await auth.updateAccountSetup(ownerId, {
      action: "progress",
      currentStep: "google",
    });
    expect(progressed.setup).toMatchObject({
      currentStep: "google",
      selectedWorkspaces: ["mail", "tasks"],
      status: "in_progress",
    });
  });

  it("marks no session as current when the caller's token is not given", async () => {
    const withoutCurrent = await auth.listSessions(ownerId);
    expect(withoutCurrent).toHaveLength(1);
    expect(withoutCurrent[0]?.isCurrent).toBe(false);
    const withCurrent = await auth.listSessions(ownerId, ownerToken);
    expect(withCurrent[0]?.isCurrent).toBe(true);
  });
});
