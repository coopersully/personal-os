import type { Database } from "@personal-os/database";
import { createAuthService } from "./auth-service.js";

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
