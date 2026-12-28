import { describe, expect, it } from "vitest";
import { workspaceAccess } from "./access.js";

describe("workspace access", () => {
  it("opens everything for full accounts and older servers that omit the grants", () => {
    for (const user of [
      undefined,
      null,
      {},
      { workspaces: ["calendar", "tasks", "mail", "finances"] as const },
    ]) {
      const access = workspaceAccess(user as Parameters<typeof workspaceAccess>[0]);
      expect(access).toMatchObject({ full: true, home: "/today" });
      expect(access.includes("today") && access.includes("mail")).toBe(true);
      expect(access.opens("/tasks?view=today")).toBe(true);
    }
  });

  it("keeps a Finances account in Finances and its own settings", () => {
    const access = workspaceAccess({ workspaces: ["finances"] });
    expect(access).toMatchObject({ full: false, home: "/finances" });
    expect(["finances", "today", "index", "mail"].filter(access.includes)).toEqual(["finances"]);
    for (const open of [
      "/",
      "/setup?replay=1",
      "/go-to",
      "/search?q=rent",
      "/permissions",
      "/finances",
      "/finances/transactions?q=rent",
      "/finance-account?id=1",
      "/finances/decisions",
      "/settings",
      "/settings/",
      "/settings?page=security&subpage=sessions",
      "/settings?page=finances#guidance",
      "/settings/security/devices",
      "/settings/finances",
      "/settings/notifications",
      "/settings/widgets",
      "/settings/guide?topic=basics",
      "/settings/guidance?domain=finances",
    ])
      expect(access.opens(open), open).toBe(true);
    for (const closed of [
      "/today",
      "/tasks",
      "/task-editor",
      "/mail/decisions",
      "/calendar",
      "/messages",
      "/agent-chat",
      "/memory",
      "/goals",
      "/financesque",
      "/settings?page=mail",
      "/settings?page=connections&subpage=ritual-morning",
      "/settings?section=memory",
      "/settings?page=notifications",
      "/settings/friends",
      "/settings/devices",
      "/settings/guidance?domain=mail",
      "//elsewhere.example/finances",
      "/\\elsewhere",
    ])
      expect(access.opens(closed), closed).toBe(false);
  });

  it("leaves an account with no workspace its settings", () => {
    const access = workspaceAccess({ workspaces: [] });
    expect(access.home).toBe("/settings?page=profile");
    expect(access.opens(access.home)).toBe(true);
    expect(access.opens("/finances")).toBe(false);
    expect(access.opens("/settings?page=finances")).toBe(false);
  });
});
