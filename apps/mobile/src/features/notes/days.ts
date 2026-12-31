import { addLocalDays, type LocalDate, localDateAt } from "@personal-os/domain";
import { type Href, router } from "expo-router";
import { useAuth } from "../auth/context";

const two = (value: number) => String(value).padStart(2, "0");
const written = ({ year, month, day }: LocalDate) => `${year}-${two(month)}-${two(day)}`;
const read = (day: string): LocalDate => {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return { year, month, day: date };
};
export const dayAfter = (day: string, by: number) => written(addLocalDays(read(day), by));
export const dayAt = (now: Date, timeZone: string) => written(localDateAt(now, timeZone));

/** Today where the person lives, not where the device happens to be. */
export function useToday() {
  const { state } = useAuth();
  return dayAt(new Date(), state.user?.planningTimezone || "UTC");
}
export const dayHref = (day: string) =>
  ({ pathname: "/notes/page", params: { day } }) as unknown as Href;
export const openDay = (day: string) => router.push(dayHref(day));

/** "Today", "Yesterday" or "Tomorrow", for a page whose title is its date. */
export const dayWord = (day: string, today: string) =>
  day === today
    ? "Today"
    : day === dayAfter(today, -1)
      ? "Yesterday"
      : day === dayAfter(today, 1)
        ? "Tomorrow"
        : null;
