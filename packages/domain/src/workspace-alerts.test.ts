import {
  defaultWorkspaceAlerts,
  eventAlertBody,
  waitingDecisionsBody,
  workspaceAlertsUpdateSchema,
} from "./workspace-alerts.js";

describe("workspace alerts", () => {
  it("starts calm: a day between news about decisions, and as they come for money", () => {
    expect(defaultWorkspaceAlerts("mail")).toMatchObject({ badge: true, decisions: "daily" });
    expect(defaultWorkspaceAlerts("finances").decisions).toBe("soon");
  });
  it("takes one choice at a time, and only offered ones", () => {
    const ok = (input: unknown) => workspaceAlertsUpdateSchema.safeParse(input).success;
    expect(ok({ sound: false })).toBe(true);
    expect(ok({ eventMinutes: null })).toBe(true);
    expect(ok({ eventMinutes: 0 })).toBe(true);
    expect(ok({ eventMinutes: 7 })).toBe(false);
    expect(ok({ decisions: "hourly" })).toBe(false);
    expect(ok({ surprise: true })).toBe(false);
    expect(ok({})).toBe(false);
  });
  it("says how many wait and how long is really left", () => {
    expect(waitingDecisionsBody(1)).toBe("A decision is waiting.");
    expect(waitingDecisionsBody(3)).toBe("3 decisions are waiting.");
    const now = new Date("2027-01-02T15:00:00.000Z");
    const body = (minutes: number, count?: number) =>
      eventAlertBody(new Date(now.getTime() + minutes * 60_000).toISOString(), now, count);
    expect(body(10)).toBe("An event starts in 10 minutes.");
    expect(body(1)).toBe("An event starts in 1 minute.");
    expect(body(60)).toBe("An event starts in an hour.");
    expect(body(0)).toBe("An event is starting.");
    expect(body(-2, 2)).toBe("2 events are starting.");
    expect(body(5, 2)).toBe("2 events start in 5 minutes.");
  });
});
