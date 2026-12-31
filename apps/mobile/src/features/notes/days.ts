import { addLocalDays, dateIn, type LocalDate, localDateAt } from "@personal-os/domain";
import { type Href, router } from "expo-router";
import { useDateIn } from "../../lib/use-date-in";
import { useAuth } from "../auth/context";
import { leavePage } from "../shell/leave-page";

const two = (value: number) => String(value).padStart(2, "0");
const written = ({ year, month, day }: LocalDate) => `${year}-${two(month)}-${two(day)}`;
const read = (day: string): LocalDate => {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return { year, month, day: date };
};
export const dayAfter = (day: string, by: number) => written(addLocalDays(read(day), by));

const useZone = () => useAuth().state.user?.planningTimezone || "UTC";
/** Opens today as it is when this runs, however long the window has been open. */
export function useOpenToday() {
  const zone = useZone();
  return () => leavePage(() => openDay(dateIn(zone)));
}

/** Today where the person lives, not where the device happens to be. */
export function useToday() {
  const zone = useZone();
  return useDateIn(zone) ?? dateIn(zone);
}
export const dayHref = (day: string) =>
  ({ pathname: "/notes/page", params: { day } }) as unknown as Href;
const openDay = (day: string) => router.push(dayHref(day));

/** "Today", "Yesterday" or "Tomorrow", for a page whose title is its date. */
export const dayWord = (day: string, today: string) =>
  day === today
    ? "Today"
    : day === dayAfter(today, -1)
      ? "Yesterday"
      : day === dayAfter(today, 1)
        ? "Tomorrow"
        : null;

/** The day a moment falls on where the person lives. */
export function useDayOf() {
  const zone = useZone();
  return (instant: string) => written(localDateAt(new Date(instant), zone));
}
