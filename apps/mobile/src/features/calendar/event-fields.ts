/** Local reminder offsets; empty input explicitly clears the list. */
export function parseEventReminderMinutes(input: string): number[] | null {
  if (!input.trim()) return [];
  const parts = input.split(",").map((part) => part.trim());
  if (parts.length > 10 || parts.some((part) => !/^\d+$/.test(part) || Number(part) > 40_320))
    return null;
  return [...new Set(parts.map(Number))];
}
