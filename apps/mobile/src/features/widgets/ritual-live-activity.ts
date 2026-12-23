/** One step still to do. A `check` finishes from the Lock Screen; the others open the app. */
export type RitualLiveActivityStep = {
  id: string;
  name: string;
  kind: "check" | "answer" | "decide" | "show";
};

/**
 * The due ritual, as the iPhone ritual card knows it. `endsAt` is when it stops being due
 * (ISO 8601), after which the Live Activity goes quiet until it is ended. `phase` picks the
 * morning or evening sky. `next` is every unfinished step in order, and `after` is what the day
 * still needs once the ritual is done: a count, never a title.
 */
export type RitualLiveActivity = {
  ritualId: string;
  title: string;
  phase: "morning" | "evening";
  total: number;
  done: number;
  next: RitualLiveActivityStep[];
  after: string | null;
  endsAt: string | null;
};

/** Live Activities exist only on iPhone; elsewhere these do nothing. */
export async function syncRitualLiveActivity(_ritual: RitualLiveActivity | null): Promise<null> {
  return null;
}
export async function redrawRitualLiveActivity(): Promise<boolean> {
  return true;
}
export async function clearRitualLiveActivity(): Promise<void> {}
