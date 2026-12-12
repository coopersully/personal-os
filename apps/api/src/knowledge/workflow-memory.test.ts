import { describe, expect, it } from "vitest";
import { AppError } from "../errors.js";
import { knowledgeFailureFields } from "./workflow-memory.js";

describe("knowledgeFailureFields", () => {
  it("names a non-error without reading it", () => {
    expect(knowledgeFailureFields("secret memory text")).toEqual({ errorName: "NonError" });
  });

  it("keeps only stack frames, never the message", () => {
    const error = new Error("value: private fact\n    at fake (looks-like-a-frame)");
    const fields = knowledgeFailureFields(error);
    expect(fields.errorName).toBe("Error");
    expect(fields).toHaveProperty("errorStack");
    expect((fields as { errorStack?: string }).errorStack).not.toContain("private fact");
  });

  it("drops a stack that does not start with the message header", () => {
    const error = new TypeError("bad");
    error.stack = "something else\n    at frame (file.ts:1:1)";
    expect(knowledgeFailureFields(error)).toEqual({ errorName: "TypeError" });
  });

  it("drops a header-only stack and keeps an app error's code", () => {
    const error = new AppError("forbidden", "No memory access.");
    error.stack = `${error.name}: ${error.message}`;
    expect(knowledgeFailureFields(error)).toEqual({
      errorName: error.name,
      errorCode: "forbidden",
    });
  });

  it("uses the bare name when the message is empty", () => {
    const error = new Error("");
    error.stack = "Error\n    at frame (file.ts:1:1)";
    expect(knowledgeFailureFields(error)).toEqual({
      errorName: "Error",
      errorStack: "    at frame (file.ts:1:1)",
    });
  });
});
