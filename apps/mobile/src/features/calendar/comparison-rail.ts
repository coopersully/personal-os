import type { LocalDate } from "@personal-os/domain";
import { localDateToIso } from "@personal-os/domain";
import { wallTimeChoices } from "./event-draft";

export const comparisonZones = [
  { value: "Europe/London", label: "London" },
  { value: "America/New_York", label: "New York" },
  { value: "Asia/Tokyo", label: "Tokyo" },
] as const;

/** Compare real instants of each selectable home half-hour, never one offset for an entire week. */
export function comparisonRail(day: LocalDate, homeZone: string, comparisonZone: string) {
  const date = localDateToIso(day);
  const clock = new Intl.DateTimeFormat("en-GB", {
    timeZone: comparisonZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "shortOffset",
  });
  const calendar = new Intl.DateTimeFormat("en-CA", {
    timeZone: comparisonZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return Array.from({ length: 24 }, (_, hour) => {
    const halves = [0, 30].map((minute) => {
      const time = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
      const readings = wallTimeChoices(date, time, homeZone).map((instant) => {
        const parts = Object.fromEntries(
          calendar.formatToParts(new Date(instant)).map((part) => [part.type, part.value]),
        );
        return {
          date: `${parts.year}-${parts.month}-${parts.day}`,
          clock: clock.format(new Date(instant)).replace(/GMT\+0$/, "GMT"),
        };
      });
      return {
        minute,
        readings,
        label: `${date} ${time} ${homeZone}. ${readings.length ? readings.map((reading, index) => `${readings.length > 1 ? `${index === 0 ? "First" : "Second"} occurrence: ` : ""}${reading.date} ${reading.clock} ${comparisonZone}`).join(". ") : "Skipped home time. No corresponding comparison instant."}`,
      };
    });
    return { hour, halves, readings: halves[0]?.readings ?? [], label: halves[0]?.label ?? "" };
  });
}
