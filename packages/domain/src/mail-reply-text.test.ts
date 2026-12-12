import { expect, it } from "vitest";
import { managedReplyText } from "./mail-reply-text.js";

it("renders the selected calendar day and local time exactly as reviewed", () => {
  expect(
    managedReplyText({
      id: "meet",
      label: "Offer a time",
      segments: [
        { kind: "text", value: "How about " },
        { kind: "date", value: "2026-12-10" },
        { kind: "text", value: " at " },
        { kind: "time", value: "14:30" },
        { kind: "text", value: "?" },
      ],
    }),
  ).toBe("How about Thu, Dec 10, 2026 at 2:30 PM?");
  expect(
    managedReplyText({
      id: "own",
      label: "Custom",
      segments: [{ kind: "freeform", value: "Any morning except Friday." }],
    }),
  ).toBe("Any morning except Friday.");
});
