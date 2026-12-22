import { beforeEach, expect, it, vi } from "vitest";
import {
  syncRitualLiveActivity as elsewhere,
  redrawRitualLiveActivity as redrawElsewhere,
} from "./ritual-live-activity";
import { redrawRitualLiveActivity, syncRitualLiveActivity } from "./ritual-live-activity.ios";

const h = vi.hoisted(() => ({
  module: null as null | { isSupported: () => boolean; sync: ReturnType<typeof vi.fn> },
  supported: true,
  names: true,
}));
vi.mock("./today-widget-settings", () => ({ showRitualStepsOnLockScreen: () => h.names }));
vi.mock("expo", () => ({
  requireOptionalNativeModule: (name: string) => (name === "RitualActivity" ? h.module : null),
}));

const morning = {
  ritualId: "ritual-1",
  title: "Morning check-in",
  phase: "morning" as const,
  total: 4,
  done: 1,
  next: [
    { id: "bed", name: "Make the bed", kind: "check" as const },
    { id: "sleep", name: "How did you sleep?", kind: "answer" as const },
    { id: "day", name: "Your day", kind: "show" as const },
  ],
  after: "3 things need you",
  endsAt: "2026-12-08T15:00:00.000Z",
};

beforeEach(() => {
  h.supported = true;
  h.names = true;
  h.module = {
    isSupported: () => h.supported,
    sync: vi.fn(async (input: unknown) => (input ? "activity-1" : null)),
  };
});

it("does nothing on platforms without Live Activities", async () => {
  await expect(elsewhere(morning)).resolves.toBeNull();
  await expect(elsewhere(null)).resolves.toBeNull();
  await expect(redrawElsewhere()).resolves.toBeNull();
});

it("does nothing in a build without the native module", async () => {
  h.module = null;
  await expect(syncRitualLiveActivity(morning)).resolves.toBeNull();
  await expect(syncRitualLiveActivity(null)).resolves.toBeNull();
});

it("starts or updates the due ritual and ends it with null", async () => {
  await expect(syncRitualLiveActivity({ ...morning, total: 4.7 })).resolves.toBe("activity-1");
  expect(h.module?.sync).toHaveBeenCalledWith(morning);
  await expect(syncRitualLiveActivity(null)).resolves.toBeNull();
  expect(h.module?.sync).toHaveBeenLastCalledWith(null);
});

it("sends no step names while the person hides them, and redraws when that changes", async () => {
  await syncRitualLiveActivity(null);
  await expect(redrawRitualLiveActivity()).resolves.toBeNull();
  h.module?.sync.mockClear();
  h.names = false;
  await syncRitualLiveActivity(morning);
  expect(h.module?.sync).toHaveBeenLastCalledWith({ ...morning, next: [] });
  h.names = true;
  await redrawRitualLiveActivity();
  expect(h.module?.sync).toHaveBeenLastCalledWith(morning);
});

it("keeps a long ritual inside ActivityKit's size limit", async () => {
  const next = Array.from({ length: 20 }, (_, index) => ({
    id: `step-${index}`,
    name: "🌅".repeat(240),
    kind: "check" as const,
  }));
  await syncRitualLiveActivity({ ...morning, total: 20, done: Number.NaN, next });
  const sent = h.module?.sync.mock.calls.at(-1)?.[0];
  expect(sent).toMatchObject({ total: 20, done: 0 });
  expect(sent.next).toHaveLength(8);
  expect(sent.next[0].name).toBe(`${"🌅".repeat(59)}…`);
  expect(new TextEncoder().encode(JSON.stringify(sent)).length).toBeLessThan(4096);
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
  const { existsSync, realpathSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const root = join(__dirname, "../../..");
  for (const file of ["RitualActivityModel.swift", "RitualActivityAttributes+ActivityKit.swift"])
    expect(realpathSync(join(root, "modules/ritual-activity/ios", file))).toBe(
      realpathSync(join(root, "targets/widgets/_shared", file)),
    );
  // The check button runs in the app's process, so its intent must build into the app too.
  expect(existsSync(join(root, "targets/widgets/_shared/RitualTickIntent.swift"))).toBe(true);
  const bundle = readFileSync(join(root, "targets/widgets/MailNeedsYouWidget.swift"), "utf8");
  expect(bundle).toContain("RitualLiveActivity()");
});
