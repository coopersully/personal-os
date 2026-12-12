import { describe, expect, it } from "vitest";
import { relatedSettingsHref } from "./related-settings";

describe("relatedSettingsHref", () => {
  it.each([
    ["sessions", undefined, "/settings?page=security&subpage=sessions"],
    ["invitations", undefined, "/settings?page=security&subpage=invitations"],
    ["agent-connections", undefined, "/settings?page=connections&subpage=agent-connections"],
    ["setup", undefined, "/settings?page=profile&subpage=setup"],
    ["profile", undefined, "/settings?page=profile"],
    [
      "workspace-access",
      "finances",
      "/settings?page=security&subpage=workspace-access&workspace=finances",
    ],
  ])("writes the canonical href for %s", (section, workspace, href) => {
    expect(relatedSettingsHref(section, workspace)).toBe(href);
    expect(href).not.toContain("section=");
  });
});
