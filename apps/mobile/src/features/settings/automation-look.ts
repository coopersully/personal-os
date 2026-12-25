import {
  type AutomationAccess,
  type AutomationAccessLevel,
  type CustomAutomation,
  type CustomAutomationIcon,
  type CustomAutomationWorkspace,
  customAutomationWorkspaces,
} from "@personal-os/domain";
import type { Href } from "expo-router";
import type { IconName } from "../../components/icons";
import { agentNames, isLate, runBroke, surfaceNames } from "./agent-activity";
import { cadenceLine, ordinal } from "./agent-cadence";
import { useSettingsResource } from "./data";

/** The person's own automations, with what each one did last. */
export const useAutomations = (enabled = true) =>
  useSettingsResource("automations", (api) => api.listCustomAutomations(), enabled);

const listed = (names: string[]) => new Intl.ListFormat("en-US").format(names);

export const automationPath = (id: string) => `/settings/agents/automation?id=${id}` as Href;

export const automationGlyphs: Record<CustomAutomationIcon, IconName> = {
  bolt: "bolt",
  calendar: "calendar",
  cart: "categoryGroceryCart",
  gift: "categoryGift",
  mail: "mail",
  note: "note",
  people: "people",
  receipt: "receipt",
  star: "star",
  tasks: "tasks",
  today: "today",
  wallet: "wallet",
};

export const needsLine = ({ surface, needs }: CustomAutomation) =>
  `${surfaceNames[surface]} needs permission for ${listed(needs.map((key) => agentNames[key]))}`;

/** One line under its name: what needs the person first, then what it did. */
export function automationLine(automation: CustomAutomation, now: Date) {
  const { state, lastRun, waitingSince, connected, needs, surface } = automation;
  const app = surfaceNames[surface];
  if (state === "setup") return `Waiting for ${app}`;
  if (state === "paused") return "Paused";
  if (!connected) return `${app} isn’t connected`;
  if (needs.length) return needsLine(automation);
  if (waitingSince) return `Waiting for ${app} to change it`;
  if (lastRun && runBroke(lastRun, now)) return "The last run didn’t finish";
  if (lastRun && !lastRun.finishedAt) return "Running now";
  if (isLate(automation, now)) return "Hasn’t run on time";
  return lastRun?.summary ?? cadenceLine(automation.trigger);
}

export const accessNames: Record<AutomationAccessLevel, string> = {
  off: "Off",
  read: "Read only",
  write: "Can make changes",
};
export const noAccess: AutomationAccess = {
  tasks: "off",
  calendar: "off",
  mail: "off",
  finances: "off",
};
/** "Reads Tasks, changes Calendar", or that it uses nothing of nohmi's. */
export function accessLine(access: AutomationAccess) {
  const of = (level: AutomationAccessLevel) =>
    customAutomationWorkspaces.filter((key) => access[key] === level).map((key) => agentNames[key]);
  const [reads, changes] = [of("read"), of("write")];
  const line = [
    ...(reads.length ? [`reads ${listed(reads)}`] : []),
    ...(changes.length ? [`changes ${listed(changes)}`] : []),
  ].join(", ");
  return line ? `${line[0]?.toUpperCase()}${line.slice(1)}` : "Nothing in nohmi";
}

type Trigger = CustomAutomation["trigger"];
/** The schedule in the parts the person picks. `custom` is one these parts can't say. */
export type When = { repeat: string; time: string; monthDay: number };
const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const hours = Array.from({ length: 24 }, (_, hour) => `${String(hour).padStart(2, "0")}:35`);

export function whenOf(trigger: Trigger): When {
  const [time = "09:00"] = trigger.localTimes;
  const days = trigger.weekdays;
  const when = { time, monthDay: trigger.monthDay ?? 1 };
  if (trigger.localTimes.length === 24 && !days && !trigger.monthDay)
    return { ...when, time: "09:00", repeat: "hour" };
  if (trigger.localTimes.length > 1) return { ...when, repeat: "custom" };
  if (trigger.monthDay) return { ...when, repeat: "month" };
  if (!days || days.length === 7) return { ...when, repeat: "day" };
  if (days.join() === "1,2,3,4,5") return { ...when, repeat: "weekdays" };
  return { ...when, repeat: days.length === 1 ? `day-${days[0]}` : "custom" };
}
export function triggerOf({ repeat, time, monthDay }: When, timeZone: string): Trigger {
  const base = { type: "scheduled" as const, localTimes: [time], timeZone };
  if (repeat === "hour") return { ...base, localTimes: hours };
  if (repeat === "month") return { ...base, monthDay };
  if (repeat === "weekdays") return { ...base, weekdays: [1, 2, 3, 4, 5] };
  if (repeat.startsWith("day-")) return { ...base, weekdays: [Number(repeat.slice(4))] };
  return base;
}
/** The schedule the person's own words already name, such as "every Friday". */
export function whenIn(request: string): Partial<When> {
  const text = request.toLowerCase();
  if (/\b(every|each) hour\b|\bhourly\b/.test(text)) return { repeat: "hour" };
  if (/\b(every|each) (weekday|work ?day)\b|\bon weekdays\b/.test(text))
    return { repeat: "weekdays" };
  const days = weekdayNames.flatMap((name, day) =>
    text.includes(name.toLowerCase()) ? [day] : [],
  );
  // Two days are more than the picker can say, so the person's agent asks about them.
  if (days.length === 1 && /\b(every|each) \w+day\b|\bon \w+days\b/.test(text))
    return { repeat: `day-${days[0]}` };
  if (/\b(every|each) month\b|\bmonthly\b/.test(text)) return { repeat: "month" };
  return {};
}
const workspaceWords: Record<CustomAutomationWorkspace, RegExp> = {
  tasks: /\b(tasks?|to-?dos?|to do list|habits?)\b/i,
  calendar: /\b(calendar|events?|meetings?|appointments?)\b/i,
  mail: /\b(e-?mails?|mail|inbox|newsletters?)\b/i,
  finances: /\b(finances?|spending|spent|budget|bills?|transactions?)\b/i,
};
/** Read only for the workspaces their words name. Making changes is always the person's pick. */
export const accessIn = (request: string): Partial<AutomationAccess> =>
  Object.fromEntries(
    customAutomationWorkspaces.flatMap((key) =>
      workspaceWords[key].test(request) ? [[key, "read"]] : [],
    ),
  );
export const repeatOptions = [
  { value: "hour", label: "Every hour" },
  { value: "day", label: "Every day" },
  { value: "weekdays", label: "Every weekday" },
  ...[1, 2, 3, 4, 5, 6, 0].map((day) => ({
    value: `day-${day}`,
    label: `Every ${weekdayNames[day]}`,
  })),
  { value: "month", label: "Every month" },
];
export const monthDayOptions = Array.from({ length: 28 }, (_, index) => ({
  value: String(index + 1),
  label: `The ${ordinal(index + 1)}`,
}));

/** Ideas that fill in the box, so the person can change the words before anything is made. */
export const starters: readonly {
  title: string;
  icon: CustomAutomationIcon;
  request: string;
  when: Partial<When>;
  access: Partial<Record<CustomAutomationWorkspace, AutomationAccessLevel>>;
}[] = [
  {
    title: "Make a grocery list on Sundays",
    icon: "cart",
    request:
      "Look at my week in Calendar, plan simple dinners for the nights I’m home, and add what I need to buy to a Groceries list in Tasks.",
    when: { repeat: "day-0", time: "10:00" },
    access: { calendar: "read", tasks: "write" },
  },
  {
    title: "Remind me before birthdays",
    icon: "gift",
    request:
      "Find birthdays in the next two weeks in Calendar and add a task for each one, due three days before, so I can get a gift or a card.",
    when: { repeat: "day-1", time: "08:00" },
    access: { calendar: "read", tasks: "write" },
  },
  {
    title: "Sum up my month in money",
    icon: "receipt",
    request:
      "Sum up last month in Finances: what came in, what went out, and the three things I spent the most on compared with the month before. Keep it to five lines.",
    when: { repeat: "month", time: "09:00", monthDay: 1 },
    access: { finances: "read" },
  },
];
