import { requireOptionalNativeModule } from "expo";
import type { RitualLiveActivity } from "./ritual-live-activity";
import { showRitualStepsOnLockScreen } from "./today-widget-settings";

export type { RitualLiveActivity } from "./ritual-live-activity";

type RitualActivityModule = {
  isSupported(): boolean;
  sync(input: RitualLiveActivity | null): Promise<string | null>;
};

/** ActivityKit refuses more than 4 KB: the next steps are enough, and the count covers the rest. */
const nextLimit = 8;
const nameLimit = 60;
const short = (name: string) => {
  const letters = Array.from(name.trim());
  return letters.length > nameLimit ? `${letters.slice(0, nameLimit - 1).join("")}…` : name.trim();
};
const count = (value: number) => (Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0);

let latest: RitualLiveActivity | null | undefined;

/**
 * Shows the due ritual as a Live Activity (the current step, what is left and a check button), or
 * ends it with null: call it when a ritual becomes due, when its steps change, and with null when
 * it is done, skipped or no longer due. One activity at a time; a different ritual replaces it.
 * Tapping it opens `personal-os://today?ritual=due`. The iPhone ritual card owns when to call
 * this, and passes a ritual only when its `liveActivity` setting is on. Step names leave the app
 * only while the person shows them on the Lock Screen.
 *
 * Resolves to the activity's ID, or null when nothing is showing: unsupported OS, Live Activities
 * turned off, a build without the module, or an ended activity. It never throws; a Live Activity
 * is an extra, and the ritual card stays the source of truth.
 */
export async function syncRitualLiveActivity(
  ritual: RitualLiveActivity | null,
): Promise<string | null> {
  latest = ritual;
  const native = requireOptionalNativeModule<RitualActivityModule>("RitualActivity");
  if (!native) return null;
  try {
    if (ritual === null) return await native.sync(null);
    if (!native.isSupported()) return null;
    const title = ritual.title.trim();
    if (!ritual.ritualId || !title || (ritual.phase !== "morning" && ritual.phase !== "evening"))
      return null;
    const total = count(ritual.total);
    return await native.sync({
      ritualId: ritual.ritualId,
      title,
      phase: ritual.phase,
      total,
      done: Math.min(count(ritual.done), total),
      next: showRitualStepsOnLockScreen()
        ? ritual.next.slice(0, nextLimit).map((step) => ({ ...step, name: short(step.name) }))
        : [],
      after: ritual.after,
      endsAt: ritual.endsAt,
    });
  } catch {
    return null;
  }
}

/** Applies a changed Lock Screen setting to the activity already showing. */
export async function redrawRitualLiveActivity(): Promise<string | null> {
  return latest ? syncRitualLiveActivity(latest) : null;
}
