import { type RitualDefinition, ritualStepWay } from "@personal-os/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { turnOnRitual } from "./setup-data";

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

type Api = Parameters<typeof turnOnRitual>[0];

function ritual(overrides: Partial<RitualDefinition> = {}): RitualDefinition {
  return {
    id: "morning",
    owner: "today",
    template: "morning",
    title: "Sunrise",
    enabled: false,
    time: "06:30",
    timeZone: "America/Chicago",
    revision: 4,
    enabledAt: "2026-11-01T00:00:00Z",
    trigger: "schedule",
    eventKind: null,
    windowEnds: "end_of_day",
    notify: false,
    liveActivity: false,
    steps: [{ id: "s", label: "Stretch", kind: "checkbox" }],
    ...overrides,
  };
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

describe("turnOnRitual", () => {
  it.each([
    ["morning", "Morning", "08:00"],
    ["night", "Evening", "20:00"],
  ] as const)("makes a %s check-in when there is none", async (kind, title, time) => {
    rituals = [];
    await turnOnRitual(api as unknown as Api, kind, "America/Chicago");
    expect(api.saveRitual).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      expect.objectContaining({
        title,
        time,
        enabled: true,
        expectedRevision: 0,
        owner: "today",
        timeZone: "America/Chicago",
      }),
    );
  });

  it("writes nothing when the ritual already has the answer", async () => {
    rituals = [ritual({ enabled: true })];
    await turnOnRitual(api as unknown as Api, "morning", "UTC");
    expect(api.saveRitual).not.toHaveBeenCalled();
  });

  it("keeps an existing ritual's title, times, zone and steps when turning it on", async () => {
    rituals = [ritual({ reminderTime: "09:15" })];
    await turnOnRitual(api as unknown as Api, "morning", "UTC");
    expect(api.saveRitual).toHaveBeenCalledExactlyOnceWith(
      "morning",
      expect.objectContaining({
        enabled: true,
        expectedRevision: 4,
        notify: false,
        liveActivity: false,
        windowEnds: "end_of_day",
        owner: "today",
        template: "morning",
        reminderTime: "09:15",
        steps: [{ id: "s", label: "Stretch", kind: "checkbox" }],
        time: "06:30",
        timeZone: "America/Chicago",
        title: "Sunrise",
      }),
    );
  });

  it("starts a new evening check-in with its default title, time and steps that do their work", async () => {
    await turnOnRitual(api as unknown as Api, "night", "Europe/London");
    const saved = api.saveRitual.mock.calls[0]?.[1];
    expect(saved).toMatchObject({
      enabled: true,
      expectedRevision: 0,
      owner: "today",
      template: "evening",
      time: "20:00",
      timeZone: "Europe/London",
      title: "Evening",
    });
    expect(saved).not.toHaveProperty("reminderTime");
    expect(saved.steps.map(ritualStepWay)).toEqual(["sort", "look_ahead", "write"]);
  });
});
