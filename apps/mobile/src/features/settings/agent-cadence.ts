import type { AgentCadence, AgentOverviewAgent } from "@personal-os/domain";

type Trigger = AgentOverviewAgent["trigger"];
const clock = (time: string) => {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString("en-US", {
    hour: "numeric",
    ...(minute ? { minute: "2-digit" } : {}),
  });
};
const list = (values: readonly string[]) => new Intl.ListFormat("en-US").format(values);
/** "day", "weekday", "Friday" or "Monday and Thursday", after "Every". */
function dayWords(weekdays: readonly number[] | undefined) {
  if (!weekdays || new Set(weekdays).size === 7) return "day";
  const days = [...new Set(weekdays)].sort((a, b) => a - b);
  if (days.join() === "1,2,3,4,5") return "weekday";
  // January 2, 2000 was a Sunday.
  return list(
    days.map((day) => new Date(2000, 0, 2 + day).toLocaleDateString("en-US", { weekday: "long" })),
  );
}

const ordinals = new Intl.PluralRules("en-US", { type: "ordinal" });
const endings: Partial<Record<Intl.LDMLPluralRule, string>> = { one: "st", two: "nd", few: "rd" };
export const ordinal = (day: number) => `${day}${endings[ordinals.select(day)] ?? "th"}`;

/** "Every hour", "Every Friday at 5 PM", or how often its app says it runs. */
export function cadenceLine(trigger: Trigger) {
  if (!trigger) return "On its own schedule";
  if (trigger.type === "event") return "When something happens";
  if (trigger.type === "scheduled") {
    const times = list(trigger.localTimes.map(clock));
    if (trigger.monthDay) return `Every month on the ${ordinal(trigger.monthDay)} at ${times}`;
    const days = dayWords(trigger.weekdays);
    if (trigger.localTimes.length >= 24)
      return days === "day" ? "Every hour" : `Every hour, every ${days}`;
    return `Every ${days} at ${times}`;
  }
  const minutes = trigger.recurrence.everyMinutes;
  if (minutes === 60) return "Every hour";
  if (minutes === 1440) return "Every day";
  return minutes % 60 ? `Every ${minutes} minutes` : `Every ${minutes / 60} hours`;
}

export const cadenceNames: Record<AgentCadence, string> = {
  hourly: "Every hour",
  three_daily: "Three times a day",
  daily: "Once a day",
};
/** Which of nohmi's choices a schedule is, so changing it starts from what is on now. */
export function cadenceOf(trigger: Trigger): AgentCadence {
  const runs =
    trigger?.type === "scheduled"
      ? trigger.localTimes.length
      : trigger?.type === "recurring"
        ? 1440 / trigger.recurrence.everyMinutes
        : 24;
  return runs <= 1 ? "daily" : runs <= 4 ? "three_daily" : "hourly";
}
