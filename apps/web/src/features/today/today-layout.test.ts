import { saveTodayLayout, todayLayout } from "@personal-os/client-features/navigation";
import {
  defaultTodayComposition,
  resolveTodayDashboard,
  type TodayOverrides,
} from "@personal-os/domain";
import { expect, it, vi } from "vitest";

const date = "2026-12-07";
const makeBoard = (preferences: TodayOverrides = {}, revision = 2) =>
  resolveTodayDashboard(date, revision, preferences, defaultTodayComposition, false);
it("reserves hidden pins and respects explicit weather visibility until the next day", () => {
  const settings = {
    schedule: { pin: 0 },
    tasks: { pin: 1, daily: { date, visible: false } },
    weather: { daily: { date, visible: false } },
  };
  expect(todayLayout(makeBoard(settings)).slots.filter(Boolean)).toEqual(["schedule"]);
  const next = resolveTodayDashboard("2026-12-08", 3, settings, defaultTodayComposition, false);
  expect(todayLayout(next).slots.slice(0, 3)).toEqual(["schedule", "tasks", "weather"]);
});
it("pins automatic weather with the revision returned by show and never writes over another card", async () => {
  const write = vi
    .fn()
    .mockResolvedValueOnce(makeBoard({ weather: { daily: { date, visible: true } } }, 3))
    .mockResolvedValueOnce(makeBoard({ weather: { pin: 0 } }, 4));
  const change = { card: "weather", action: "pin", slot: 0 } as const;
  await expect(saveTodayLayout(makeBoard({ tasks: { pin: 0 } }), change, write)).rejects.toThrow(
    "Position unavailable",
  );
  expect(write).not.toHaveBeenCalled();
  const updated = await saveTodayLayout(makeBoard(), change, write);
  expect(write.mock.calls).toEqual([
    [{ date, revision: 2, card: "weather", action: "show" }],
    [{ date, revision: 3, ...change }],
  ]);
  expect(todayLayout(updated).slots[0]).toBe("weather");
});
it("does not retry over a newer phone layout or pin on a different day", async () => {
  const write = vi
    .fn()
    .mockRejectedValueOnce(Error("conflict"))
    .mockResolvedValueOnce({ ...makeBoard(), date: "2026-12-08" });
  const pin = { action: "pin", slot: 1 } as const;
  await expect(saveTodayLayout(makeBoard(), { ...pin, card: "tasks" }, write)).rejects.toThrow(
    "conflict",
  );
  await expect(saveTodayLayout(makeBoard(), { ...pin, card: "weather" }, write)).rejects.toThrow(
    "Dashboard changed",
  );
  expect(write).toHaveBeenCalledTimes(2);
});
