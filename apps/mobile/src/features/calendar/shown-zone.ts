import { useAuth } from "../auth/context";
import { awayTimeZone, deviceTimeZone } from "./away";

/**
 * The phone's zone while it keeps a different time from the saved home zone, exactly when Calendar
 * switches to it. Undefined at home, in the browser and on the Mac, where the saved zone is used.
 */
export function useAwayTimeZone(): string | undefined {
  const home = useAuth().state.user?.planningTimezone;
  return awayTimeZone(home, deviceTimeZone(), new Date()) ?? undefined;
}

/** The zone event times are written in: the phone's while away, the saved one otherwise. */
export function useShownTimeZone(): string {
  const home = useAuth().state.user?.planningTimezone;
  return useAwayTimeZone() ?? home ?? deviceTimeZone() ?? "UTC";
}
