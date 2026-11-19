import type { FinanceAccount } from "@personal-os/domain";
import { expect, it } from "vitest";
import { accountHealth, relativeAccountUpdate } from "./account-presentation";

const now = Date.parse("2026-11-10T12:00:00Z");
it.each([
  [null, "Not synced"],
  ["invalid", "Not synced"],
  ["2026-11-10T12:01:00Z", "Just now"],
  ["2026-11-10T11:50:00Z", "10 min ago"],
  ["2026-11-10T11:00:00Z", "1 hour ago"],
  ["2026-11-10T10:00:00Z", "2 hours ago"],
  ["2026-11-09T12:00:00Z", "1 day ago"],
  ["2026-11-07T12:00:00Z", "3 days ago"],
])("formats update %s as %s", (value, label) => {
  expect(relativeAccountUpdate(value, now)).toBe(label);
});
it.each([
  ["connected", "current", undefined],
  ["connected", "stale", "attention"],
  ["connected", "retrying", "attention"],
  ["connected", "blocked", "incorrect"],
  ["needs_reauth", "current", "incorrect"],
  ["manual", "stale", undefined],
])("uses the shared semantic tone for %s/%s", (status, state, tone) => {
  expect(
    accountHealth({
      status,
      synchronization: { state },
      lastSyncedAt: "2026-11-10T11:50:00Z",
    } as FinanceAccount).tone,
  ).toBe(tone);
});
it("marks missing sync as a warning", () => {
  expect(
    accountHealth({
      status: "connected",
      synchronization: { state: "current" },
      lastSyncedAt: null,
    } as FinanceAccount),
  ).toEqual({ label: "Not synced", tone: "attention" });
});
