import { beforeEach, expect, it, vi } from "vitest";
import { syncRitualLiveActivity as elsewhere } from "./ritual-live-activity";
import { syncRitualLiveActivity } from "./ritual-live-activity.ios";

const h = vi.hoisted(() => ({
  module: null as null | { isSupported: () => boolean; sync: ReturnType<typeof vi.fn> },
  supported: true,
}));
vi.mock("expo", () => ({
  requireOptionalNativeModule: (name: string) => (name === "RitualActivity" ? h.module : null),
}));

const morning = {
  ritualId: "ritual-1",
  title: "Morning check-in",
  phase: "morning" as const,
  stepCount: 4,
  endsAt: "2026-12-08T15:00:00.000Z",
};

beforeEach(() => {
  h.supported = true;
  h.module = {
    isSupported: () => h.supported,
    sync: vi.fn(async (input: unknown) => (input ? "activity-1" : null)),
  };
});

it("does nothing on platforms without Live Activities", async () => {
  await expect(elsewhere(morning)).resolves.toBeNull();
  await expect(elsewhere(null)).resolves.toBeNull();
});

it("does nothing in a build without the native module", async () => {
  h.module = null;
  await expect(syncRitualLiveActivity(morning)).resolves.toBeNull();
  await expect(syncRitualLiveActivity(null)).resolves.toBeNull();
});

it("starts or updates the due ritual and ends it with null", async () => {
  await expect(syncRitualLiveActivity({ ...morning, stepCount: 4.7 })).resolves.toBe("activity-1");
  expect(h.module?.sync).toHaveBeenCalledWith({ ...morning, stepCount: 4 });
  await expect(syncRitualLiveActivity(null)).resolves.toBeNull();
  expect(h.module?.sync).toHaveBeenLastCalledWith(null);
});

it("ends even when Live Activities are off, but never starts one", async () => {
  h.supported = false;
  await expect(syncRitualLiveActivity(morning)).resolves.toBeNull();
  expect(h.module?.sync).not.toHaveBeenCalled();
  await syncRitualLiveActivity(null);
  expect(h.module?.sync).toHaveBeenCalledWith(null);
});

it("shows any titled ritual, refuses incomplete ones and swallows native errors", async () => {
  const payday = { ...morning, ritualId: "ritual-2", title: " Payday ", phase: "evening" as const };
  await expect(syncRitualLiveActivity(payday)).resolves.toBe("activity-1");
  expect(h.module?.sync).toHaveBeenLastCalledWith({ ...payday, title: "Payday" });
  h.module?.sync.mockClear();
  await expect(syncRitualLiveActivity({ ...morning, phase: "noon" as never })).resolves.toBeNull();
  await expect(syncRitualLiveActivity({ ...morning, title: "  " })).resolves.toBeNull();
  await expect(syncRitualLiveActivity({ ...morning, ritualId: "" })).resolves.toBeNull();
  expect(h.module?.sync).not.toHaveBeenCalled();
  h.module?.sync.mockRejectedValueOnce(new Error("ActivityKit refused"));
  await expect(syncRitualLiveActivity(morning)).resolves.toBeNull();
});

it("shares one attributes type between the app module and the widget", async () => {
  const { realpathSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const root = join(__dirname, "../../..");
  for (const file of ["RitualActivityModel.swift", "RitualActivityAttributes+ActivityKit.swift"])
    expect(realpathSync(join(root, "modules/ritual-activity/ios", file))).toBe(
      realpathSync(join(root, "targets/widgets", file)),
    );
  const bundle = readFileSync(join(root, "targets/widgets/MailNeedsYouWidget.swift"), "utf8");
  expect(bundle).toContain("RitualLiveActivity()");
});
