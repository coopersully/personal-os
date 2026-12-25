import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = (name: string) =>
  readFileSync(new URL(`../../../content/public/${name}.html`, import.meta.url), "utf8");

describe("what the public pages say people can do", () => {
  it("sends account deletion to support, because Settings has no such control", () => {
    const [, chapter = ""] = page("docs/guide").split("<!-- chapter:data:Your data -->");
    expect(chapter).toContain('to delete your account, <a href="/support/">contact support</a>.');
    expect(chapter).not.toMatch(/from Settings/);
    expect(page("support")).toContain("account deletion");
  });
});
