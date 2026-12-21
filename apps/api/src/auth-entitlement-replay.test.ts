import type { Database } from "@personal-os/database";
import { createAuthService } from "./auth-service.js";
import { hashPassword } from "./security.js";

it("checks workspace grants again when an old session replays after a downgrade", async () => {
  const user = {
    id: crypto.randomUUID(),
    entitlementRevision: 1,
    workspaceGrants: ["calendar", "tasks", "mail", "finances"],
    setupSelectedWorkspaces: ["calendar"],
  };
  const query = {
    from: () => query,
    innerJoin: () => query,
    where: () => query,
    limit: async () => [{ user, session: { id: "unchanged" } }],
    set: () => query,
  };
  const auth = createAuthService({
    db: { select: () => query, update: () => query } as unknown as Database,
    now: () => new Date(),
    sessionTtlDays: 30,
  });
  const before = await auth.authenticateSession("same-session");
  expect(before.scopes.has("calendar:read")).toBe(true);
  user.workspaceGrants = ["finances"];
  user.entitlementRevision += 1;
  const after = await auth.authenticateSession("same-session");
  expect(after.scopes.has("calendar:read")).toBe(false);
  expect(after.scopes.has("finances:read")).toBe(true);
  expect(after.scopes.has("today:read")).toBe(false);
});

it("fails closed before either credential is marked used when a stored revision is invalid", async () => {
  const user = { id: crypto.randomUUID(), entitlementRevision: 0, workspaceGrants: ["finances"] };
  const query = {
    from: () => query,
    innerJoin: () => query,
    where: () => query,
    limit: async () => [
      {
        user,
        session: { id: "session" },
        token: { id: "token", userId: user.id, scopes: ["finances:read"] },
      },
    ],
  };
  const update = vi.fn();
  const auth = createAuthService({
    db: { select: () => query, update } as unknown as Database,
    now: () => new Date(),
    sessionTtlDays: 30,
  });
  const failure = { code: "internal_error", message: "Account access could not be verified." };
  await expect(auth.authenticateSession("session")).rejects.toMatchObject(failure);
  await expect(auth.authenticateAccessToken("token")).rejects.toMatchObject(failure);
  expect(update).not.toHaveBeenCalled();
});

it("rejects a changed login credential before inserting a session", async () => {
  const input = { email: "old@example.com", password: "FixtureOnly123!" };
  const credential = { id: crypto.randomUUID(), passwordHash: await hashPassword(input.password) };
  const initial = {
    from: () => initial,
    where: () => initial,
    limit: async () => [credential],
  };
  const locked = {
    from: () => locked,
    where: () => locked,
    limit: () => locked,
    for: async () => [{ ...credential, email: input.email, passwordHash: "changed" }],
  };
  const insert = vi.fn();
  const db = {
    select: () => initial,
    transaction: (run: (tx: unknown) => Promise<unknown>) => run({ select: () => locked, insert }),
  } as unknown as Database;
  const auth = createAuthService({ db, now: () => new Date(), sessionTtlDays: 7 });
  await expect(auth.login(input, { ipAddress: null, userAgent: null })).rejects.toMatchObject({
    code: "unauthorized",
  });
  expect(insert).not.toHaveBeenCalled();
});
