import { readFile } from "node:fs/promises";
import { DrizzleQueryError } from "drizzle-orm";
import { jobFailureLine } from "./job-failure.js";

describe("background job failure lines", () => {
  it("names a failed query without repeating the values it was given", () => {
    const cause = Object.assign(new Error("duplicate key: (phone)=(+12125550100)"), {
      code: "23505",
      constraint: "text_messages_provider_sid_idx",
    });
    const error = new DrizzleQueryError(
      'insert into "text_messages" ("body") values ($1)',
      ["My test results came back"],
      cause,
    );
    // The library's own message is what makes printing the error unsafe.
    expect(String(error)).toContain("My test results came back");

    const line = jobFailureLine("Texting recovery", error);
    expect(line).not.toContain("My test results came back");
    expect(line).not.toContain("+12125550100");
    expect(line).toMatch(/^\[personal-os\] Texting recovery failed: \{.*\}\n$/u);
    expect(JSON.parse(line.slice(line.indexOf("{")))).toMatchObject({
      causeCode: "23505",
      constraint: "text_messages_provider_sid_idx",
      errorStack: expect.stringContaining("job-failure.test.ts"),
    });
  });

  it("describes a failure that isn't an error", () => {
    expect(jobFailureLine("Mail ingest outbox dispatch", "private text")).toBe(
      '[personal-os] Mail ingest outbox dispatch failed: {"errorName":"NonError"}\n',
    );
  });

  it("is how the API reports every scheduled job", async () => {
    const source = await readFile(new URL("./main.ts", import.meta.url), "utf8");
    const printed = [...source.matchAll(/\[personal-os\] ([^`]*?):? \$\{String\(error\)\}/gu)];
    // Neither of these can hold a person's own data: one is demo data, one is shutdown timing.
    expect(printed.map(([, job]) => job)).toEqual([
      "Local demo refresh failed; retrying next minute",
      "API drain failed",
    ]);
  });
});
