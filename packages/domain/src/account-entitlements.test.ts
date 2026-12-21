import {
  accountEntitlementsSchema,
  createInvitationInputSchema,
  updateAccountSetupInputSchema,
} from "./auth.js";

describe("account workspace authority", () => {
  const userId = crypto.randomUUID();

  it("distinguishes complete revocation from missing or malformed authority", () => {
    const revoked = { userId, revision: 3, workspaces: [] };
    expect(accountEntitlementsSchema.parse(revoked)).toEqual(revoked);
    for (const invalid of [
      { userId, revision: 1 },
      { ...revoked, revision: 0 },
      { ...revoked, workspaces: ["finances", "finances"] },
      { ...revoked, workspaces: ["today"] },
    ])
      expect(accountEntitlementsSchema.safeParse(invalid).success).toBe(false);
  });

  it("retains valid invite grants and never interprets a preference as authority", () => {
    expect(createInvitationInputSchema.parse({ workspaces: ["finances"] })).toEqual({
      expiresInDays: 14,
      workspaces: ["finances"],
    });
    expect(createInvitationInputSchema.safeParse({ workspaceGrants: ["finances"] }).success).toBe(
      false,
    );
    expect(
      createInvitationInputSchema.safeParse({ workspaces: ["calendar", "calendar"] }).success,
    ).toBe(false);
    const edit = { action: "preferences", selectedWorkspaces: ["calendar"] };
    expect(
      updateAccountSetupInputSchema.parse({ ...edit, workspaces: ["calendar"], revision: 1 }),
    ).toEqual(edit);
  });
});
