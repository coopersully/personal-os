import { dateIn } from "@personal-os/domain";
import { useEffect, useState } from "react";
import { AppState } from "react-native";

/** Today in a time zone, such as 2026-12-31. Read again at midnight and when the app comes back. */
export function useDateIn(timeZone: string | undefined): string | null {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!timeZone) return;
    // Read every minute, not timed for midnight: a timer stands still while a Mac sleeps.
    const timer = setInterval(
      () =>
        setNow((read) =>
          dateIn(timeZone, read) === dateIn(timeZone, new Date()) ? read : new Date(),
        ),
      60_000,
    );
    return () => clearInterval(timer);
  }, [timeZone]);
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") setNow(new Date());
    });
    return () => listener.remove();
  }, []);
  return timeZone ? dateIn(timeZone, now) : null;
}
