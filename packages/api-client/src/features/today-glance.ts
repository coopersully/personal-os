import type { TodayGlance } from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;

/** The shared Today glance read by Today, widgets, the morning notification and Siri. */
export function createTodayGlanceApi(request: Request) {
  return {
    async getTodayGlance({ includeDone = false } = {}): Promise<TodayGlance> {
      return (
        await request<{ glance: TodayGlance }>(
          includeDone ? "/v1/today/glance?includeDone=true" : "/v1/today/glance",
        )
      ).glance;
    },
  };
}
