import type { Computer, ComputerDay, ComputerQuestion, ComputerRoom } from "@personal-os/domain";
import { byteWords, localDateAt, localDateToIso } from "@personal-os/domain";
import { type PicturePalette, picturePalette } from "../../components/picture-palette";

const day = 86_400_000;
const daysTo = (value: string) => Date.parse(`${value}T00:00:00Z`) / day;

export type ComputerTone = "okay" | "tight" | "fog";
/** The sky behind a computer: night when it is fine, amber when it is filling up, gray when off. */
export const computerPalettes: Record<ComputerTone, PicturePalette> = {
  okay: picturePalette.night,
  tight: { top: "#2a1c08", bottom: "#5a3a0c", ink: "#ffffff", dark: true },
  fog: { top: "#22242a", bottom: "#474a54", ink: "#ffffff", dark: true },
};
export const storageFill = { okay: "#4fbf87", tight: "#f0a63a" };

export const computerTone = ({ on, room }: Pick<Computer, "on" | "room">): ComputerTone =>
  !on ? "fog" : room?.low ? "tight" : "okay";
export const storageShare = (room: ComputerRoom | null) =>
  room ? Math.min(1, Math.max(0, room.usedBytes / room.totalBytes)) : 0;

/** The day it is in the person's time zone, as the server writes days, wherever this device is. */
export const localDay = (now: Date, timeZone?: string) =>
  localDateToIso(localDateAt(now, timeZone ?? deviceTimeZone()));
const deviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** "December 19", for a number that is no longer fresh. */
export const longDay = (value: string) =>
  new Date(value).toLocaleDateString("en-US", { month: "long", day: "numeric" });

/** Where each computer stands on the line, and how big. The drawing holds four. */
export function computerPlaces(count: number, width: number, largest: number) {
  const shown = Math.min(count, 4);
  const room = width / Math.max(shown, 1);
  return {
    shown,
    scale: Math.min(largest, (room - 14) / 124),
    x: Array.from({ length: shown }, (_, index) => room * (index + 0.5)),
    /** How many letters fit under each one. */
    letters: Math.max(6, Math.floor(room / 7.6)),
  };
}
export const shorten = (text: string, letters: number) =>
  text.length <= letters ? text : `${text.slice(0, letters - 1).trimEnd()}…`;

export type StorageHill = {
  /** The outline from left to right: storage in use, one step for each reading. */
  outline: string;
  now: number;
  capY: number;
  dotY: number;
  /** Where the same pace goes next, when it is filling up. */
  ahead: { x: number; y: number } | null;
  sinceDays: number;
  sinceLabel: string;
};
/**
 * Thirty days of storage in use against a full disk. Each step is a real reading, so a day without
 * one stays level. Under three days there is no hill to draw.
 */
export function storageHill(
  days: readonly ComputerDay[],
  room: ComputerRoom,
  today: string,
  { width, height }: { width: number; height: number },
): StorageHill | null {
  const at = daysTo(today);
  const past = days
    .filter((entry) => at - daysTo(entry.day) >= 0 && at - daysTo(entry.day) < 30)
    .slice()
    .sort((a, b) => (a.day < b.day ? -1 : 1));
  const [first] = past;
  if (!first || past.length < 3) return null;
  const sinceDays = at - daysTo(first.day);
  const now = Math.round(width * 0.77);
  const oneDay = now / Math.max(sinceDays, 1);
  const y = (bytes: number) =>
    Math.round((height - 62 - Math.min(1, bytes / room.totalBytes) * (height - 100)) * 10) / 10;
  const x = (value: string) => Math.round((now - (at - daysTo(value)) * oneDay) * 10) / 10;
  const dotY = y(room.usedBytes);
  const outline = [
    `M0 ${y(first.usedBytes)}`,
    ...past.slice(1).map((entry) => `H${x(entry.day)}V${y(entry.usedBytes)}`),
    `H${now}V${dotY}`,
  ].join("");
  let ahead: StorageHill["ahead"] = null;
  if (room.fullOn) {
    const left = Math.max(0.5, daysTo(room.fullOn) - at);
    const shown = Math.min(left, (width - now) / oneDay);
    ahead = {
      x: now + shown * oneDay,
      y: y(room.usedBytes + (room.freeBytes * shown) / left),
    };
  }
  return {
    outline,
    now,
    capY: y(room.totalBytes),
    dotY,
    ahead,
    sinceDays,
    sinceLabel: `${sinceDays >= 29 ? 30 : sinceDays} days ago`,
  };
}

/** Memory is counted the way its maker sells it: 16 GB, not 17. */
const memoryWords = (bytes: number) => String(Math.round(bytes / 1024 ** 3));

/** "12 days", "5 hours" or "a few minutes". */
export function uptimeWords(seconds: number) {
  const counted = (value: number, one: string) => `${value} ${one}${value === 1 ? "" : "s"}`;
  if (seconds >= 86_400) return counted(Math.floor(seconds / 86_400), "day");
  if (seconds >= 3_600) return counted(Math.floor(seconds / 3_600), "hour");
  return "Under an hour";
}

/** Vitals as words. A number shows only where it helps. */
export function computerVitals({ reading }: Pick<Computer, "reading">) {
  if (!reading) return null;
  const { processorPercent: busy, memory, heat, battery } = reading;
  return {
    processor: busy === null ? null : busy < 25 ? "Quiet" : busy < 75 ? "Working" : "Busy",
    memory: memory && `${memoryWords(memory.usedBytes)} of ${memoryWords(memory.totalBytes)} GB`,
    memoryNote: memory?.tight ? "Nearly full, so it may be slow" : undefined,
    heat: heat && { normal: "Normal", warm: "Warm", hot: "Hot" }[heat],
    battery: battery && `${Math.round(battery.percent)}%`,
    batteryNote: battery
      ? [
          battery.onPower ? "On power" : "On battery",
          battery.healthPercent !== null &&
            battery.healthPercent < 80 &&
            `holds ${Math.round(battery.healthPercent)}% of what it did when new`,
        ]
          .filter(Boolean)
          .join(", ")
      : undefined,
    uptime: uptimeWords(reading.uptimeSeconds),
  };
}

export const updatesWords = (updates: readonly string[] | null) =>
  updates === null ? null : updates.length ? `${updates.length} waiting` : "Up to date";

/** The line under a computer's name in the list. */
export function computerLine(computer: Computer, ago: (value: string) => string) {
  const { on, lastSeenAt, reading } = computer;
  if (!lastSeenAt || !reading) return "Waiting to hear from it";
  if (!on) return `Last heard from ${longDay(lastSeenAt)}`;
  if (reading.nohmi) return `Runs nohmi. Checked ${ago(lastSeenAt)}`;
  if (reading.battery)
    return `Awake, ${reading.battery.onPower ? "on power" : `${Math.round(reading.battery.percent)}% battery`}`;
  return `On. Checked ${ago(lastSeenAt)}`;
}

/** What the drawing says under each name. */
export const computerRoomLine = ({ on, room }: Pick<Computer, "on" | "room">) =>
  !on ? "Off" : room ? `${byteWords(room.freeBytes)} free` : "";

/** What an answer did, for the one line that follows it. */
export function answerWords(question: ComputerQuestion, side: "yes" | "no") {
  const { computerName: name, kind } = question;
  if (side === "no")
    // These are never asked again, so "not now" would be wrong.
    return {
      clear: "Kept",
      restart: "Okay, not now",
      restart_nohmi: "Okay, not now",
      wake: "Okay, not now",
      room: "Okay, not now",
      update: "Skipped this update",
      copy: "Okay, no copy",
      quiet: `Kept ${name}`,
    }[kind];
  return {
    clear: `Clearing on ${name}`,
    restart: `Restarting ${name}`,
    restart_nohmi: "Restarting nohmi",
    wake: `Waking ${name}`,
    room: "Added to your tasks",
    update: "Added to your tasks",
    copy: "Added to your tasks",
    quiet: `${name} removed`,
  }[kind];
}
