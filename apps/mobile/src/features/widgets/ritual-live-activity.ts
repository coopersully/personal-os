/**
 * The due morning or evening ritual, as the iPhone ritual card knows it. `endsAt` is when it stops
 * being due (ISO 8601), after which the Live Activity goes quiet until it is ended.
 */
export type RitualLiveActivity = {
  ritualId: string;
  kind: "morning" | "evening";
  stepCount: number;
  endsAt: string | null;
};

/** Live Activities exist only on iPhone; elsewhere this does nothing. */
export async function syncRitualLiveActivity(_ritual: RitualLiveActivity | null): Promise<null> {
  return null;
}
