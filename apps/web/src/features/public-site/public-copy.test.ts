import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = (name: string) =>
  readFileSync(new URL(`../../../content/public/${name}.html`, import.meta.url), "utf8");

describe("what the public pages say people can do", () => {
  it("sends account deletion to Settings, and to support only without a sign-in", () => {
    const [, chapter = ""] = page("docs/guide").split("<!-- chapter:data:Your data -->");
    expect(chapter).toContain("open Settings, Security, Delete account.");
    expect(page("privacy")).toContain("open Settings, Security, Delete account in nohmi.");
    expect(page("support")).toContain("account deletion");
  });

  it("describes the texting enrollment that Settings shows: one switch, and no profile controls", () => {
    const [, steps = ""] = page("sms").split("<h2>How to enroll</h2>");
    const enrollment = steps.split("</ol>")[0];
    expect(enrollment).toContain("turn on “Allow agent text messages.” It is off until");
    expect(enrollment).not.toMatch(/checkbox|profile/);
  });

  it("does not send new accounts looking for a time zone step that setup lacks", () => {
    expect(page("docs/guide")).toContain(
      "nohmi takes your time zone from your device, and you can change it in your profile.",
    );
  });
});
