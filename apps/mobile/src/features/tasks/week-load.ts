import {
  addLocalDays,
  type CalendarEvent,
  localDateRange,
  localDateToIso,
  parseLocalDate,
  type WeekPlan,
} from "@personal-os/domain";

/** One day of the week being planned: minutes already spoken for, and minutes the plan would add. */
export type WeekDay = { date: string; booked: number; added: number };

type Span = readonly [number, number];
type Timed = { startsAt: string; endsAt: string };

/** Minutes covered inside one day, counting time that two things share once. */
function covered(items: readonly Timed[], [from, to]: Span) {
  const spans = items
    .map(
      ({ startsAt, endsAt }): Span => [
        Math.max(from, Date.parse(startsAt)),
        Math.min(to, Date.parse(endsAt)),
      ],
    )
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let reached = from;
  for (const [start, end] of spans) {
    total += Math.max(0, end - Math.max(start, reached));
    reached = Math.max(reached, end);
  }
  return Math.round(total / 60_000);
}

export const weekRange = ({ weekOf, timezone }: Pick<WeekPlan, "weekOf" | "timezone">) => {
  const monday = parseLocalDate(weekOf);
  return localDateRange(monday, addLocalDays(monday, 7), timezone);
};

/**
 * How full each day is. `events` is null while the calendar can't be read, and then only the
 * plan's own times count. All-day and free events don't take up the day.
 */
export function weekLoad(
  plan: Pick<WeekPlan, "weekOf" | "timezone" | "cards" | "suggestions">,
  events: readonly CalendarEvent[] | null,
): WeekDay[] {
  const monday = parseLocalDate(plan.weekOf);
  const booked: Timed[] = [
    ...(events ?? []).filter(
      (event) => !event.allDay && event.status !== "cancelled" && event.transparency !== "free",
    ),
    ...plan.cards.filter((card) => card.status === "accepted"),
  ];
  const added = weekOffers(plan);
  return Array.from({ length: 7 }, (_, offset) => {
    const date = addLocalDays(monday, offset);
    const { from, to } = localDateRange(date, addLocalDays(date, 1), plan.timezone);
    const day: Span = [Date.parse(from), Date.parse(to)];
    return {
      date: localDateToIso(date),
      booked: covered(booked, day),
      added: covered(added, day),
    };
  });
}

/** Times the plan would still add: the questions waiting, and what it would ask next. */
export const weekOffers = ({ cards, suggestions }: Pick<WeekPlan, "cards" | "suggestions">) => [
  ...cards.filter((card) => card.status === "pending"),
  ...suggestions,
];

const things = (count: number) => (count === 1 ? "1 thing" : `${count} things`);
/** "This week" or "Next week", from the person's own today. */
export const weekName = (weekOf: string, today: string) =>
  weekOf > today ? "Next week" : "This week";

/** What the drawing says, as a sentence. */
export function weekTitle(plan: WeekPlan, today: string) {
  const name = weekName(plan.weekOf, today);
  if (plan.skipped) return `You skipped ${name.toLowerCase()}`;
  if (!plan.calendarReady) return "Your calendar needs a refresh first";
  const offers = weekOffers(plan).length;
  if (offers) return `${name} has room for ${things(offers)}`;
  return plan.cards.some((card) => card.status === "accepted")
    ? `${name} is planned`
    : `Nothing needs a time ${name.toLowerCase()}`;
}

const hours = (minutes: number) => {
  const whole = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [whole ? `${whole} ${whole === 1 ? "hour" : "hours"}` : "", rest ? `${rest} minutes` : ""]
    .filter(Boolean)
    .join(" ");
};

export const weekDayLabel = (date: string, weekday: "short" | "long" | "narrow") =>
  new Intl.DateTimeFormat("en-US", { weekday, timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
/** The drawing in words, for VoiceOver. */
export const weekWords = (days: readonly WeekDay[]) =>
  days
    .map(({ date, booked, added }) => {
      const parts = [
        booked ? `${hours(booked)} booked` : "nothing booked",
        ...(added ? [`${hours(added)} to add`] : []),
      ];
      return `${weekDayLabel(date, "long")}, ${parts.join(", ")}`;
    })
    .join(". ");

/** Where each tower stands on a canvas, sharing one scale that fits the fullest day. */
export function weekTowers(
  days: readonly WeekDay[],
  { left, step, base, room, gap, perHour }: TowerSpace,
) {
  const tallest = Math.max(...days.map(({ booked, added }) => booked + added), 1) / 60;
  const scale = Math.min(perHour, (room - gap) / tallest);
  // A short visit still shows, as a sliver.
  const height = (minutes: number) => (minutes ? Math.max(6, (minutes / 60) * scale) : 0);
  return days.map(({ date, booked, added }, index) => {
    const bookedHeight = height(booked);
    const addedHeight = height(added);
    const bookedTop = base - bookedHeight;
    return {
      date,
      x: left + step * index,
      booked: { y: bookedTop, height: bookedHeight },
      added: { y: bookedTop - (bookedHeight ? gap : 0) - addedHeight, height: addedHeight },
    };
  });
}
type TowerSpace = {
  left: number;
  step: number;
  /** The ground line. */
  base: number;
  /** The most any tower may rise. */
  room: number;
  /** Air between what is booked and what would be added. */
  gap: number;
  perHour: number;
};
