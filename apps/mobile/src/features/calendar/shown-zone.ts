import { useEffect, useRef } from "react";
import { useAuth } from "../auth/context";
import { awayTimeZone, deviceTimeZone } from "./away";

/**
 * The phone's zone while it keeps a different time from the saved home zone, exactly when Calendar
 * switches to it. Undefined at home, in the browser and on the Mac, where the saved zone is used.
 */
export const awayZone = (home: string | undefined) =>
  awayTimeZone(home, deviceTimeZone(), new Date()) ?? undefined;

/** The zone event times are written in: the phone's while away, the saved one otherwise. */
export function useShownTimeZone(): string {
  const home = useAuth().state.user?.planningTimezone;
  return awayZone(home) ?? home ?? deviceTimeZone() ?? "UTC";
}

/**
 * Reads Today's glance again at once when what is on screen was written for another zone, as after
 * landing. The old answer stays up meanwhile, so losing the network never empties the page.
 */
export function useRereadInZone(answered: string | undefined, reread: () => unknown) {
  const home = useAuth().state.user?.planningTimezone;
  const wanted = awayZone(home) ?? home;
  const latest = useRef(reread);
  latest.current = reread;
  useEffect(() => {
    if (answered && wanted && answered !== wanted) void latest.current();
  }, [answered, wanted]);
}
