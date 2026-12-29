import {
  calendarSchema,
  calendarTimeZoneSchema,
  calendarTodaySchema,
  isLocalToday,
  todayGlanceSchema,
} from "@personal-os/domain";
import { File, Paths } from "expo-file-system";
import type { SavedToday } from "./saved-today";

/**
 * One account's last Today, in the app's cache folder: iOS leaves it out of backups and may clear
 * it. It is only used on the day it was read, and it goes when the person signs out.
 */
const file = () => new File(Paths.cache, "today.json");

type Copy = SavedToday & { owner: string };
/** Undefined until the file has been looked at in this run of the app. */
let copy: Copy | null | undefined;
let writeFailed = false;

// A stored zone can become unreadable on this device. Check it before formatting the day.
const savedGlance = todayGlanceSchema.extend({ timeZone: calendarTimeZoneSchema });
const savedCalendar = calendarTodaySchema.extend({ timeZone: calendarTimeZoneSchema });

/** A copy another version of the app wrote is used only as far as it still fits. */
function parse(text: string): Copy | null {
  const value = JSON.parse(text);
  const glance = savedGlance.safeParse(value?.glance);
  if (!glance.success || typeof value.owner !== "string" || typeof value.savedAt !== "number")
    return null;
  const today = savedCalendar.safeParse(value.calendar?.today);
  const calendars = calendarSchema.array().safeParse(value.calendar?.calendars);
  return {
    owner: value.owner,
    savedAt: value.savedAt,
    glance: glance.data,
    ...(today.success && calendars.success
      ? { calendar: { today: today.data, calendars: calendars.data } }
      : {}),
  };
}

function load() {
  if (copy !== undefined) return copy;
  copy = null;
  try {
    const saved = file();
    if (saved.exists) copy = parse(saved.textSync());
  } catch {
    // Without a usable copy the page starts from its placeholder.
  }
  return copy;
}

export function readSavedToday(owner: string | undefined): SavedToday | null {
  const saved = load();
  if (!saved || saved.owner !== owner) return null;
  const { generatedAt, timeZone } = saved.glance;
  return isLocalToday(generatedAt, new Date(), timeZone) ? saved : null;
}

export function saveToday(owner: string, part: Partial<SavedToday>) {
  const before = load();
  const next = { ...(before?.owner === owner ? before : {}), ...part, owner };
  // The calendar alone can't open the page.
  if (!next.glance || !next.savedAt) return;
  // The opening query hands the restored copy straight back before its refresh finishes.
  if (
    !writeFailed &&
    before?.owner === owner &&
    before.glance === next.glance &&
    before.savedAt === next.savedAt &&
    before.calendar === next.calendar
  )
    return;
  copy = next as Copy;
  try {
    file().write(JSON.stringify(copy));
    writeFailed = false;
  } catch {
    // Keep the in-memory answer and allow the next save to retry it.
    writeFailed = true;
  }
}

export function forgetToday() {
  copy = null;
  writeFailed = false;
  try {
    const saved = file();
    if (saved.exists) saved.delete();
  } catch {
    // Nothing in it is used without its owner signed in.
  }
}
