import { messageTime } from "./message-time";

export type ChatEntry = {
  mine: boolean;
  /** When it was written. A message without a time never starts a new one. */
  at?: string | null | undefined;
  /** The run that answered, when the channel says. Another run starts another group. */
  run?: string | null | undefined;
};

const pause = 3_600_000;

/**
 * How a transcript is grouped. Messages from one side that follow each other are one group, which
 * is named once. A time shows only above the first message and after a pause of an hour or more.
 */
export function chatLayout(entries: readonly ChatEntry[], timeZone: string, now = new Date()) {
  const times = entries.map(({ at }) => {
    const value = at ? Date.parse(at) : Number.NaN;
    return Number.isNaN(value) ? null : value;
  });
  const marks = entries.map(({ at }, index) => {
    const time = times[index] ?? null;
    if (!at || time === null) return null;
    const before = index ? (times[index - 1] ?? null) : null;
    if (index && (before === null || time - before < pause)) return null;
    return messageTime(at, timeZone, now);
  });
  const starts = entries.map((entry, index) => {
    const before = entries[index - 1];
    return (
      !before ||
      marks[index] !== null ||
      before.mine !== entry.mine ||
      (before.run ?? null) !== (entry.run ?? null)
    );
  });
  return entries.map((_, index) => ({
    /** The time to show above it. */
    time: marks[index] ?? null,
    first: starts[index] ?? true,
    last: starts[index + 1] ?? true,
  }));
}

/** Whether nothing has been said for a while, so a fresh question is the likely next step. */
export function chatIsQuiet(entries: readonly ChatEntry[], now = Date.now()) {
  const latest = entries.at(-1);
  if (!latest) return true;
  const at = latest.at ? Date.parse(latest.at) : Number.NaN;
  return !latest.mine && now - at >= pause;
}
