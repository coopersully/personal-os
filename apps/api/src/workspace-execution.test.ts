import type { Database } from "@personal-os/database";
import type { AccessScope } from "@personal-os/domain";
import type { Principal } from "./types.js";
import { requireWorkspaceSourceExecution } from "./workspace-execution.js";

describe("shared source execution", () => {
  const db = { select: vi.fn() } as unknown as Pick<Database, "select">;
  const principal = (scopes: AccessScope[], actorType: Principal["actorType"] = "agent") =>
    ({
      actorId: "token-1",
      actorType,
      scopes: new Set(scopes),
      userId: "user-1",
    }) satisfies Principal;

  it("lets the person change shared sources without consulting grants", async () => {
    await expect(
      requireWorkspaceSourceExecution(db, principal([], "user"), new Date()),
    ).resolves.toBeUndefined();
    expect(db.select).not.toHaveBeenCalled();
  });

  it("refuses an agent without reminders:write before reading any grant", async () => {
    await expect(
      requireWorkspaceSourceExecution(db, principal(["mail:write", "mail:execute"]), new Date()),
    ).rejects.toMatchObject({
      code: "forbidden",
      message: "Shared source changes require reminders:write access.",
    });
    expect(db.select).not.toHaveBeenCalled();
  });
});
