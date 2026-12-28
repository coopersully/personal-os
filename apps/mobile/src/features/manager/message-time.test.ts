import { expect, it } from "vitest";
import { messageTime, showsTime } from "./message-time";

const message = (direction: string, occurredAt: string) => ({ direction, occurredAt });

it("times the agent's last message before an answer, and anything before a long pause", () => {
  const messages = [
    message("outbound", "2026-03-02T12:00:00Z"),
    message("outbound", "2026-03-02T12:01:00Z"),
    message("inbound", "2026-03-02T12:02:00Z"),
    message("outbound", "2026-03-02T12:03:00Z"),
    message("outbound", "2026-03-02T13:03:00Z"),
  ];
  expect(messages.map((_, index) => showsTime(messages, index))).toEqual([
    false,
    true,
    false,
    true,
    false,
  ]);
  expect(showsTime(messages, 9)).toBe(false);
});

it("adds the day once the message is not from today, in the person's time zone", () => {
  const now = new Date("2026-03-04T15:00:00Z");
  const at = (instant: string) => messageTime(instant, "America/New_York", now).replace(/\s/g, " ");
  expect(at("2026-03-04T12:02:00Z")).toBe("7:02 AM");
  // Still Tuesday evening in New York.
  expect(at("2026-03-04T03:00:00Z")).toBe("Tue 10:00 PM");
  expect(at("2026-02-20T12:02:00Z")).toBe("Feb 20, 7:02 AM");
});
