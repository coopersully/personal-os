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

  it("treats an unknown account as neither an owner nor recoverable", async () => {
    const missing = crypto.randomUUID();
    expect(await auth.isOwner(missing)).toBe(false);
    expect(await auth.isOwner(ownerId)).toBe(true);
    expect(await auth.createPasswordResetToken("nobody@example.com")).toBeNull();
    await expect(auth.createEmailVerificationToken(missing)).rejects.toMatchObject({
      code: "not_found",
    });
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
