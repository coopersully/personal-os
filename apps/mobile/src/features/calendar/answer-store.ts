import type { HomeRule } from "./away";
import type { PairAnswer, PairAnswers } from "./same-event";
import * as storage from "./template-storage";

/**
 * The person's answers to Calendar's own questions, kept on this device: which events are the
 * same, which offers they turned down, and what they hid while away.
 */
export type CalendarAnswers = {
  pairs: PairAnswers;
  /** Clash offers answered No. */
  declined: readonly string[];
  /** The answer for one trip; it ends when the phone leaves that time zone. */
  away: { zone: string; hide: HomeRule | null } | null;
};
export const noAnswers: CalendarAnswers = { pairs: {}, declined: [], away: null };

const key = (owner: string) => `calendar-answers-v1.${encodeURIComponent(owner)}`;
/** Secure storage is for small values, so the oldest answers make room. */
const kept = { pairs: 60, declined: 10 };

const texts = (value: unknown, limit: number) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string").slice(-limit)
    : [];

function homeRule(value: unknown): HomeRule | null {
  const { home, since, until } = (value ?? {}) as Record<string, unknown>;
  return typeof home === "string" && typeof since === "string"
    ? { home, since, until: typeof until === "string" ? until : null }
    : null;
}

function decode(raw: string | null): CalendarAnswers {
  if (!raw) return noAnswers;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const away = data.away as { zone?: unknown; hide?: unknown } | null;
    return {
      pairs: Object.fromEntries(
        Object.entries((data.pairs ?? {}) as Record<string, unknown>)
          .filter((entry): entry is [string, PairAnswer] =>
            ["same", "different"].includes(entry[1] as string),
          )
          .slice(-kept.pairs),
      ),
      declined: texts(data.declined, kept.declined),
      away:
        // Without `hide` it is an older answer that can't be followed, so the question comes back.
        typeof away?.zone === "string" && away.hide !== undefined
          ? { zone: away.zone, hide: homeRule(away.hide) }
          : null,
    };
  } catch {
    // An unreadable value only means being asked again.
    return noAnswers;
  }
}

export async function readAnswers(owner: string) {
  return decode(await storage.read(key(owner)));
}

/** Keeps the answers as they will be read back, with the oldest dropped. */
export async function writeAnswers(owner: string, answers: CalendarAnswers) {
  const safe = decode(JSON.stringify(answers));
  await storage.write(key(owner), JSON.stringify(safe));
  return safe;
}
