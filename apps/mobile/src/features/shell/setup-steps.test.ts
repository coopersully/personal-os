// @vitest-environment jsdom
import { workspaceAccess } from "@personal-os/client-features/navigation";
import type { User } from "@personal-os/domain";
import { afterEach, describe, expect, it } from "vitest";
import {
  adjacentStep,
  connectionReturn,
  isReplay,
  readSetupReplay,
  setupExit,
  setupSteps,
  shownStep,
  withoutConnectionReturn,
  writeSetupReplay,
} from "./setup-steps";

afterEach(() => window.sessionStorage.clear());

describe("setupSteps", () => {
  it("adds provider steps for Calendar or Mail, verification first when unverified", () => {
    expect(setupSteps(["tasks"], false)).toEqual(["welcome", "workspaces", "ready"]);
    expect(setupSteps(["mail", "finances"], false)).toEqual([
      "welcome",
      "workspaces",
      "verify_email",
      "google",
      "icloud",
      "finances",
      "ready",
    ]);
    expect(setupSteps(["calendar"], true)).toEqual([
      "welcome",
      "workspaces",
      "google",
      "icloud",
      "ready",
    ]);
  });
  it("moves one step either way and clamps at the ends", () => {
    expect(adjacentStep("workspaces", ["mail"], true, 1)).toBe("google");
    expect(adjacentStep("icloud", ["mail", "finances"], true, 1)).toBe("finances");
    expect(adjacentStep("welcome", ["tasks"], true, -1)).toBe("welcome");
    expect(adjacentStep("ready", ["tasks"], true, 1)).toBe("ready");
    expect(adjacentStep("google", ["mail"], false, -1)).toBe("verify_email");
  });
  it("skips verification once verified and holds provider steps until it is", () => {
    expect(shownStep("verify_email", ["mail"], true)).toBe("google");
    expect(shownStep("icloud", ["mail"], false)).toBe("verify_email");
    expect(shownStep("finances", ["finances"], false)).toBe("finances");
  });
});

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
    expect(setupExit(true)).toBe("/settings?page=profile&subpage=setup");
    expect(setupExit(true, "/settings?page=connections")).toBe("/settings?page=connections");
  });
  it("gives a Finances-only account no workspace choice and ends in Finances", () => {
    expect(setupSteps(["finances"], false, false)).toEqual(["welcome", "finances", "ready"]);
    expect(adjacentStep("welcome", ["finances"], false, 1, false)).toBe("finances");
    const access = workspaceAccess({ workspaces: ["finances"] });
    expect(setupExit(false, undefined, access)).toBe("/finances");
    expect(setupExit(true, "/finances", access)).toBe("/settings?page=profile");
  });
});

describe("connector returns", () => {
  it("reads an attempt or a restart and drops them from the address", () => {
    expect(connectionReturn("?connection_attempt=abc")).toEqual({ kind: "attempt", id: "abc" });
    expect(connectionReturn("?connection_result=restart_required")).toEqual({ kind: "restart" });
    expect(connectionReturn("?connection_result=other")).toBeNull();
    expect(connectionReturn("")).toBeNull();
    expect(withoutConnectionReturn("?connection_attempt=abc&keep=1")).toBe("/setup?keep=1");
    expect(withoutConnectionReturn("?replay=1")).toBe("/setup");
    expect(withoutConnectionReturn("")).toBe("/setup");
  });
});
