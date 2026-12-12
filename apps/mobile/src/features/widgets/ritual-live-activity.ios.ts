import { requireOptionalNativeModule } from "expo";
import type { RitualLiveActivity } from "./ritual-live-activity";

export type { RitualLiveActivity } from "./ritual-live-activity";

type RitualActivityModule = {
  isSupported(): boolean;
  sync(
    input: {
      ritualId: string;
      title: string;
      phase: string;
      stepCount: number;
      endsAt: string | null;
    } | null,
  ): Promise<string | null>;
};

/**
 * Shows the due ritual as a Live Activity ("Morning check-in · ready · 3 steps"), or ends it with null:
 * call it when a ritual becomes due, when its steps change, and with null when it is done,
 * skipped or no longer due. One activity at a time; a different ritual replaces it. Tapping it
 * opens `personal-os://today?ritual=due`. The iPhone ritual card owns when to call this, and
 * passes a ritual only when its `liveActivity` setting is on.
 *
 * Resolves to the activity's ID, or null when nothing is showing: unsupported OS, Live Activities
 * turned off, a build without the module, or an ended activity. It never throws; a Live Activity
 * is an extra, and the ritual card stays the source of truth.
 */
export async function syncRitualLiveActivity(
  ritual: RitualLiveActivity | null,
): Promise<string | null> {
  const native = requireOptionalNativeModule<RitualActivityModule>("RitualActivity");
  if (!native) return null;
  try {
    if (ritual === null) return await native.sync(null);
    if (!native.isSupported()) return null;
    const stepCount = Number.isFinite(ritual.stepCount)
      ? Math.max(0, Math.trunc(ritual.stepCount))
      : 0;
    const title = ritual.title.trim();
    if (!ritual.ritualId || !title || (ritual.phase !== "morning" && ritual.phase !== "evening"))
      return null;
    return await native.sync({
      ritualId: ritual.ritualId,
      title,
      phase: ritual.phase,
      stepCount,
      endsAt: ritual.endsAt,
    });
  } catch {
    return null;
  }
}
