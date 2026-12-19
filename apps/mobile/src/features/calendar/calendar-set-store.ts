import * as storage from "./template-storage";
export const calendarSetNames = ["Everyday", "Work", "Personal", "Focus", "Weekend"] as const;
export type SavedCalendarSet = { name: string; selectedIds: string[] };
const key = (owner: string) => `calendar-sets-v1.${encodeURIComponent(owner)}`;
function decode(raw: string | null): SavedCalendarSet[] {
  if (!raw) return [];
  const data: unknown = JSON.parse(raw);
  if (!Array.isArray(data) || data.length > 5) throw new Error("Invalid saved sets");
  return data.map((item: unknown) => {
    if (!item || typeof item !== "object") throw new Error("Invalid saved set");
    const row = item as Record<string, unknown>;
    if (
      typeof row.name !== "string" ||
      !calendarSetNames.some((name) => name === row.name) ||
      !Array.isArray(row.selectedIds) ||
      row.selectedIds.length > 200 ||
      row.selectedIds.some((id: unknown) => typeof id !== "string" || !id || id.length > 128)
    )
      throw new Error("Invalid saved set");
    return { name: row.name, selectedIds: [...new Set(row.selectedIds as string[])] };
  });
}
const pending = new Map<string, Promise<void>>();
export async function readCalendarSets(owner: string) {
  await pending.get(owner);
  return decode(await storage.read(key(owner)));
}
export async function writeCalendarSets(owner: string, sets: SavedCalendarSet[]) {
  const safe = decode(JSON.stringify(sets));
  const write = (pending.get(owner) ?? Promise.resolve())
    .catch(() => {})
    .then(() => storage.write(key(owner), JSON.stringify(safe)));
  pending.set(owner, write);
  try {
    await write;
  } finally {
    if (pending.get(owner) === write) pending.delete(owner);
  }
}

/** Merge against the latest durable preference, never a possibly unloaded UI snapshot. */
export async function saveCalendarSet(owner: string, set: SavedCalendarSet) {
  const [safe] = decode(JSON.stringify([set]));
  if (!safe) throw new Error("Invalid saved set");
  let merged: SavedCalendarSet[] = [];
  const write = (pending.get(owner) ?? Promise.resolve())
    .catch(() => {})
    .then(async () => {
      const latest = decode(await storage.read(key(owner)));
      merged = [...latest.filter((row) => row.name !== safe.name), safe].slice(-5);
      await storage.write(key(owner), JSON.stringify(merged));
    });
  pending.set(owner, write);
  try {
    await write;
    return merged;
  } finally {
    if (pending.get(owner) === write) pending.delete(owner);
  }
}
