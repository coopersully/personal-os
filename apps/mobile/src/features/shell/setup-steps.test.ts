// @vitest-environment jsdom
import { workspaceAccess } from "@personal-os/client-features/navigation";
import type { User } from "@personal-os/domain";
import { afterEach, describe, expect, it } from "vitest";
import { isReplay, readSetupReplay, setupExit, writeSetupReplay } from "./setup-steps";

afterEach(() => window.sessionStorage.clear());

describe("replay", () => {
  const user = (status: User["setup"]["status"]) =>
    ({ id: "owner", setup: { status } }) as unknown as User;
  it("replays only a finished account, from the flag or a saved cursor", () => {
    expect(isReplay(user("complete"), "?replay=1")).toBe(true);
    expect(isReplay(user("in_progress"), "?replay=1")).toBe(false);
    expect(isReplay(user("dismissed"), "")).toBe(false);
    writeSetupReplay("owner", "google");
    expect(readSetupReplay("owner")).toBe("google");
    expect(isReplay(user("dismissed"), "")).toBe(true);
    writeSetupReplay("owner", null);
    expect(readSetupReplay("owner")).toBeNull();
    window.sessionStorage.setItem("nohmi.setup-replay.owner", "nonsense");
    expect(readSetupReplay("owner")).toBeNull();
  });
  it("returns a replay to Settings and a first run to its destination", () => {
    expect(setupExit(false)).toBe("/today");
    expect(setupExit(true)).toBe("/settings?page=profile");
    expect(setupExit(true, "/settings?page=connections")).toBe("/settings?page=connections");
  });
  it("ends a Finances-only account in Finances", () => {
    const access = workspaceAccess({ workspaces: ["finances"] });
    expect(setupExit(false, undefined, access)).toBe("/finances");
    expect(setupExit(true, "/finances", access)).toBe("/settings?page=profile");
  });
});
