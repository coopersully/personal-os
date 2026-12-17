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

it("keeps impossible dates and malformed times exactly as written, and shows midnight as 12 AM", () => {
  expect(
    managedReplyText({
      id: "edge",
      label: "Edge",
      segments: [
        { kind: "date", value: "2026-02-30" },
        { kind: "text", value: " / " },
        { kind: "time", value: "9:30" },
        { kind: "text", value: " / " },
        { kind: "time", value: "00:05" },
        { kind: "text", value: " / " },
        { kind: "time", value: "12:00" },
      ],
    }),
  ).toBe("2026-02-30 / 9:30 / 12:05 AM / 12:00 PM");
});
