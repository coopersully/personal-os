import type { Calendar } from "@personal-os/domain";
import type { Tile } from "../../components/color-tile";
import type { IconName } from "../../components/icons";
import { useLooks } from "../appearance/data";
import { calendarSourceLabel, fallbackEventColor } from "./logic";
import { calendarIcon, solidColor } from "./phone-parts";

/** The chosen calendar's name, with its account when another calendar shares the name. */
export function calendarChoice(
  options: readonly { value: string; label: string; detail?: string }[],
  id: string | null,
) {
  const option = options.find(({ value }) => value === id);
  return option ? [option.label, option.detail].filter(Boolean).join(" · ") : "None";
}

/** Calendars as a menu lists them: each with its own icon and color, and its account if two match. */
export function useCalendarOptions(calendars: readonly Calendar[]) {
  const looks = useLooks();
  return calendars.map(
    (calendar): { value: string; label: string; icon: IconName; tile: Tile; detail?: string } => {
      const look = looks("calendar", calendar.id);
      const twin = calendars.some(({ id, name }) => id !== calendar.id && name === calendar.name);
      return {
        value: calendar.id,
        label: calendar.name,
        icon: calendarIcon(calendar, look),
        tile: solidColor(calendar.color ?? look.color ?? fallbackEventColor),
        ...(twin && { detail: calendarSourceLabel(calendar) }),
      };
    },
  );
}
