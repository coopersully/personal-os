import { expect, it } from "vitest";
import { messageTime } from "./message-time";

it("adds the day once the message is not from today, in the person's time zone", () => {
  const now = new Date("2026-03-04T15:00:00Z");
  const at = (instant: string) => messageTime(instant, "America/New_York", now).replace(/\s/g, " ");
  expect(at("2026-03-04T12:02:00Z")).toBe("7:02 AM");
  // Still Tuesday evening in New York.
  expect(at("2026-03-04T03:00:00Z")).toBe("Tue 10:00 PM");
  expect(at("2026-02-20T12:02:00Z")).toBe("Feb 20, 7:02 AM");
});
