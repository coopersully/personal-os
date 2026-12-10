import { api } from "@/api";

/** The Today glance read. Today, the app bar and the coverage repair all share this one query. */
export const todayGlanceQueryKey = ["today-glance"] as const;

export const todayGlanceQuery = {
  queryFn: () => api.getTodayGlance(),
  queryKey: todayGlanceQueryKey,
  refetchInterval: 60_000,
};
