import type { RitualDefinition } from "@personal-os/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setRitualEnabled } from "./setup-data";

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-crypto", () => {
  let next = 0;
  return {
    randomUUID: () => `00000000-0000-4000-8000-${(next++).toString().padStart(12, "0")}`,
  };
});
vi.mock("../../components/action-toast", () => ({ actionToast: vi.fn() }));
vi.mock("../auth/context", () => ({ useAuth: vi.fn() }));
vi.mock("../rituals/device", () => ({ ritualDeviceId: async () => "device" }));

type Api = Parameters<typeof setRitualEnabled>[0];

function ritual(overrides: Partial<RitualDefinition> = {}): RitualDefinition {
  return {
    id: "morning",
    kind: "morning",
    title: "Sunrise",
    enabled: false,
    time: "06:30",
    timeZone: "America/Chicago",
    revision: 4,
    enabledAt: null,
    steps: [{ id: "s", label: "Stretch", kind: "checkbox" }],
    ...overrides,
  } as RitualDefinition;
}

let rituals: RitualDefinition[];
let api: { listRituals: ReturnType<typeof vi.fn>; saveRitual: ReturnType<typeof vi.fn> };

beforeEach(() => {
  rituals = [];
  api = {
    listRituals: vi.fn(async () => ({ rituals })),
    saveRitual: vi.fn(async () => ({})),
  };
});

describe("setRitualEnabled", () => {
  it("writes nothing when the ritual already has the answer", async () => {
    rituals = [ritual({ enabled: true })];
    await setRitualEnabled(api as unknown as Api, "morning", true, "UTC");
    expect(api.saveRitual).not.toHaveBeenCalled();
  });

  it("writes nothing when turning off a ritual that does not exist", async () => {
    await setRitualEnabled(api as unknown as Api, "night", false, "UTC");
    expect(api.saveRitual).not.toHaveBeenCalled();
  });

  it("keeps an existing ritual's title, times, zone and steps when turning it on", async () => {
    rituals = [ritual({ reminderTime: "09:15" })];
    await setRitualEnabled(api as unknown as Api, "morning", true, "UTC");
    expect(api.saveRitual).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        enabled: true,
        expectedRevision: 4,
        kind: "morning",
        reminderTime: "09:15",
        steps: [{ id: "s", label: "Stretch", kind: "checkbox" }],
        time: "06:30",
        timeZone: "America/Chicago",
        title: "Sunrise",
      }),
    );
  });

  it("starts a new evening check-in with its default title, time and single-tap steps", async () => {
    await setRitualEnabled(api as unknown as Api, "night", true, "Europe/London");
    const saved = api.saveRitual.mock.calls[0]?.[0];
    expect(saved).toMatchObject({
      enabled: true,
      expectedRevision: 0,
      kind: "night",
      time: "20:00",
      timeZone: "Europe/London",
      title: "Evening",
    });
    expect(saved).not.toHaveProperty("reminderTime");
    expect(saved.steps.map((step: { label: string }) => step.label)).toEqual([
      "Check off what got done",
      "Glance at tomorrow",
    ]);
  });
});
