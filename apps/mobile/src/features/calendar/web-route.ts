import { idSchema } from "@personal-os/domain";

export function isExpoCalendarRoute(pathname: string, search: string | URLSearchParams = "") {
  if (pathname !== "/calendar") return false;
  const params = new URLSearchParams(search);
  const view = params.get("view");
  const event = params.get("event");
  if ([...params.keys()].some((key) => !["view", "date", "event"].includes(key))) return false;
  if (params.has("date")) {
    const date = params.get("date") ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(`${date}T12:00:00Z`);
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date)
      return false;
  }
  if (params.has("event") && !idSchema.safeParse(event).success) return false;
  return view === "day" || view === "agenda" || (view === null && !!event);
}
