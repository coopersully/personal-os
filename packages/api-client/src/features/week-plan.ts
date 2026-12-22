import type { PrepareWeekPlanInput, SkipWeekPlanInput, WeekPlan } from "@personal-os/domain";

type Request = <T>(path: string, init?: RequestInit) => Promise<T>;
const base = "/v1/today/week-plan";

/** The Sunday plan. Its cards are answered as schedule decisions, with their own revisions. */
export function createWeekPlanApi(request: Request) {
  return {
    /** Without a week, the one being planned now: this week until Thursday, then the next. */
    getWeekPlan(weekOf?: string): Promise<WeekPlan> {
      return request(`${base}${weekOf ? `?weekOf=${encodeURIComponent(weekOf)}` : ""}`);
    },
    prepareWeekPlan(input: PrepareWeekPlanInput): Promise<WeekPlan> {
      return request(`${base}/prepare`, { method: "POST", body: JSON.stringify(input) });
    },
    skipWeekPlan(input: SkipWeekPlanInput): Promise<WeekPlan> {
      return request(`${base}/skip`, { method: "POST", body: JSON.stringify(input) });
    },
    setWeekPlanAutomatic(automatic: boolean): Promise<WeekPlan> {
      return request(`${base}/automatic`, {
        method: "PATCH",
        body: JSON.stringify({ automatic }),
      });
    },
  };
}
