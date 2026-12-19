import type { SafeEventTemplate } from "./quick-entry";
import * as storage from "./template-storage";

const key = (owner: string) => `calendar-template-v1.${encodeURIComponent(owner)}`;
export function decodeTemplate(raw: string | null): SafeEventTemplate | null {
  if (!raw) return null;
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.calendarId !== "string" ||
    !record.calendarId ||
    record.calendarId.length > 128 ||
    typeof record.durationMinutes !== "number" ||
    !Number.isInteger(record.durationMinutes) ||
    record.durationMinutes <= 0 ||
    record.durationMinutes > 1440 ||
    !Array.isArray(record.reminderMinutes) ||
    record.reminderMinutes.length > 10 ||
    record.reminderMinutes.some(
      (minute: unknown) =>
        typeof minute !== "number" || !Number.isInteger(minute) || minute < 0 || minute > 40320,
    )
  )
    return null;
  return {
    calendarId: record.calendarId,
    durationMinutes: record.durationMinutes,
    reminderMinutes: [...record.reminderMinutes],
  };
}
export async function readTemplate(owner: string) {
  return decodeTemplate(await storage.read(key(owner)));
}
export async function writeTemplate(owner: string, template: SafeEventTemplate) {
  const safe = decodeTemplate(
    JSON.stringify({
      calendarId: template.calendarId,
      durationMinutes: template.durationMinutes,
      reminderMinutes: template.reminderMinutes,
    }),
  );
  if (!safe) throw new Error("Invalid template");
  await storage.write(key(owner), JSON.stringify(safe));
}
