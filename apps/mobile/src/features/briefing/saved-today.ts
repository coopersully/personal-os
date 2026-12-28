import type { Calendar, CalendarToday, TodayGlance } from "@personal-os/domain";

/** What Today last showed, so the app can open on a full page and read it again behind it. */
export type SavedToday = {
  glance: TodayGlance;
  /** When the glance was read, in milliseconds. */
  savedAt: number;
  calendar?: { today: CalendarToday; calendars: Calendar[] } | undefined;
};

/** Only the iPhone app keeps a copy. A browser may be shared, so there the page always loads. */
export function readSavedToday(_owner: string | undefined): SavedToday | null {
  return null;
}
export function saveToday(_owner: string, _part: Partial<SavedToday>) {}
export function forgetToday() {}
