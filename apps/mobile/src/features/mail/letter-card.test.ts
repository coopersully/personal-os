import { expect, it, vi } from "vitest";
import { sinceWords } from "./letter-card";

vi.mock("react-native", () => ({}));
vi.mock("../../theme", () => ({ useTheme: () => ({}), spacing: {} }));
vi.mock("./inbox-glance", () => ({}));
vi.mock("./sender-avatar", () => ({}));

it("says since when someone has waited in the person's own days", () => {
  const now = new Date("2026-12-07T15:00:00Z");
  expect(sinceWords("2026-12-07T08:12:00Z", now, "UTC")).toBe("Since 8:12");
  expect(sinceWords("2026-12-06T23:00:00Z", now, "UTC")).toBe("Since yesterday");
  // The same instant is already today in Tokyo.
  expect(sinceWords("2026-12-06T23:00:00Z", now, "Asia/Tokyo")).toBe("Since yesterday");
  expect(sinceWords("2026-12-05T08:00:00Z", now, "UTC")).toBe("Since Dec 5");
});
