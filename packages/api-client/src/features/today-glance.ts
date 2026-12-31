import type {
  OpenDecisions,
  TodayDecisionAlerts,
  TodayGlance,
  TodayMorningBriefingUpdate,
  TodaySetup,
  TodaySetupStep,
} from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

/** The shared Today glance read by Today, widgets, the morning notification and Siri. */
export function createTodayGlanceApi(request: Request) {
  return {
    /** `timeZone` is where the person is; left out, the account's own zone sets the day and its times. */
    async getTodayGlance(timeZone?: string): Promise<TodayGlance> {
      const query = timeZone ? `?timeZone=${encodeURIComponent(timeZone)}` : "";
      return (await request<{ glance: TodayGlance }>(`/v1/today/glance${query}`)).glance;
    },
    /** What waits for a yes or no in every workspace, as the Decisions widget shows it. */
    async getOpenDecisions(): Promise<OpenDecisions> {
      return (await request<{ decisions: OpenDecisions }>("/v1/decisions/open")).decisions;
    },
    /** Setup progress and the morning briefing setting, shared across the account's devices. */
    getTodaySetup(): Promise<TodaySetup> {
      return request<TodaySetup>("/v1/today/setup");
    },
    updateMorningBriefing(input: TodayMorningBriefingUpdate): Promise<TodaySetup> {
      return request<TodaySetup>("/v1/today/morning-briefing", {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    updateDecisionAlerts(input: TodayDecisionAlerts): Promise<TodaySetup> {
      return request<TodaySetup>("/v1/today/decision-alerts", {
        method: "PATCH",
        body: JSON.stringify(input),
      });
    },
    recordTodaySetupStep(step: TodaySetupStep["step"]): Promise<TodaySetup> {
      return request<TodaySetup>("/v1/today/setup", {
        method: "POST",
        body: JSON.stringify({ step }),
      });
    },
  };
}
