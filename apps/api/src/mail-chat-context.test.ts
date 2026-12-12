import { describe, expect, it } from "vitest";
import { discussedThreadId } from "./mail-chat-context.js";

const id = "6f9619ff-8b86-4d01-b42d-00cf4fc964ff";

describe("discussedThreadId", () => {
  it("reads the thread from a Mail decision header", () => {
    expect(
      discussedThreadId(`Mail decision: Reply to Sam [mail-decision:${id}@3]\n\nWhat now?`),
    ).toBe(id);
    expect(discussedThreadId(`Decision: Archive it [mail-decision:${id}@1]`)).toBe(id);
  });

  it("ignores ordinary text and a malformed decision", () => {
    expect(discussedThreadId("Just a question about my inbox")).toBeNull();
    expect(
      discussedThreadId(
        "Mail decision: Bad [mail-decision:zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz@1]",
      ),
    ).toBeNull();
  });
});
