import { addLocalDays, localDateAt, localDateToIso, parseLocalDate } from "@personal-os/domain";
import { draftSpan, type EventDraft, wallTimeChoices, withStart } from "./event-draft";

const namedZones: Record<string, string> = {
  london: "Europe/London",
  "new york": "America/New_York",
  tokyo: "Asia/Tokyo",
};
export function quickEntryAmbiguity(text: string) {
  const place = /\s+in\s+(.+)$/i.exec(text.trim())?.[1]?.trim();
  return place && Object.hasOwn(namedZones, place.toLowerCase()) ? place : null;
}

export type PlaceMeaning = "place" | "clock" | "both";
const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** Deliberately bounded grammar; unresolved place/clock meaning is never guessed. */
export function quickEntry(
  text: string,
  now: Date,
  accountZone: string,
  meaning?: PlaceMeaning,
  selectedDate?: string,
): Partial<EventDraft> | null {
  const match =
    /^(.*?)\s+(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*[–-]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?:\s+in\s+(.+))?\s*$/i.exec(
      text.trim(),
    );
  if (!match?.[1]?.trim()) return null;
  const place = match[9]?.trim() ?? "";
  const mappedZone = Object.hasOwn(namedZones, place.toLowerCase())
    ? namedZones[place.toLowerCase()]
    : undefined;
  if (mappedZone && !meaning) return null;
  let explicitZone: string | undefined;
  if (place.includes("/")) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: place });
      explicitZone = place;
    } catch {
      return null;
    }
  }
  const minute = (hour: string, minutes: string | undefined, period: string) => {
    const h = Number(hour),
      m = Number(minutes ?? 0);
    return h >= 1 && h <= 12 && m >= 0 && m < 60
      ? (h % 12) * 60 + (period.toLowerCase() === "pm" ? 720 : 0) + m
      : NaN;
  };
  const start = minute(match[3] ?? "", match[4], match[5] ?? match[8] ?? "");
  const end = minute(match[6] ?? "", match[7], match[8] ?? "");
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  const zone = explicitZone ?? (mappedZone && meaning !== "place" ? mappedZone : accountZone);
  if (
    selectedDate &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDate) ||
      localDateToIso(addLocalDays(parseLocalDate(selectedDate), 0)) !== selectedDate)
  )
    return null;
  const today = selectedDate ? parseLocalDate(selectedDate) : localDateAt(now, zone);
  const weekday = new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay();
  let delta = (weekdays.indexOf((match[2] ?? "").toLowerCase()) - weekday + 7) % 7;
  if (localDateToIso(today) === localDateToIso(localDateAt(now, zone)) && delta === 0) {
    const clock = `${String(Math.floor(start / 60)).padStart(2, "0")}:${String(start % 60).padStart(2, "0")}`;
    const candidates = wallTimeChoices(localDateToIso(today), clock, zone);
    if (candidates.length && candidates.every((instant) => Date.parse(instant) <= now.getTime()))
      delta = 7;
  }
  const date = localDateToIso(addLocalDays(today, delta));
  const time = (value: number) =>
    `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
  return {
    title: match[1].trim(),
    allDay: false,
    timeZone: zone,
    startDate: date,
    endDate: date,
    startTime: time(start),
    endTime: time(end),
    location: explicitZone || meaning === "clock" ? "" : place,
  };
}

export type SafeEventTemplate = {
  calendarId: string;
  durationMinutes: number;
  reminderMinutes: number[];
};
export function safeTemplate(draft: EventDraft, zone: string): SafeEventTemplate | null {
  const span = !draft.allDay && draftSpan(draft, "local", zone);
  if (!span) return null;
  return {
    calendarId: draft.calendarId,
    durationMinutes: (Date.parse(span.endsAt) - Date.parse(span.startsAt)) / 60_000,
    reminderMinutes: [...(draft.reminderMinutes ?? [])],
  };
}

export function comparison(span: { startsAt: string; endsAt: string }, zone: string) {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    dateStyle: "full",
    timeStyle: "short",
  });
  return `${zone}: ${formatter.format(new Date(span.startsAt))} – ${formatter.format(new Date(span.endsAt))}`;
}

export function reminderOffsets(text: string): number[] | null {
  if (!text.trim()) return [];
  const parts = text.split(",");
  if (parts.length > 10 || parts.some((part) => !part.trim() || !/^\d+$/.test(part.trim())))
    return null;
  const values = parts.map((part) => Number(part.trim()));
  return values.every((value) => Number.isInteger(value) && value >= 0 && value <= 40320)
    ? values
    : null;
}
export function applySafeTemplate(
  draft: EventDraft,
  template: SafeEventTemplate,
  zone: string,
): EventDraft | null {
  if (draft.allDay || !draftSpan(draft, "local", zone)) return null;
  return {
    ...withStart(
      { ...draft, automaticDurationMinutes: template.durationMinutes },
      { startTime: draft.startTime },
      zone,
    ),
    calendarId: template.calendarId,
    reminderMinutes: [...template.reminderMinutes],
  };
}
