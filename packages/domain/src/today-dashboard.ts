import { z } from "zod";

export const todayCardLabels = {
  decisions: "Decisions",
  schedule: "Schedule",
  tasks: "Tasks & reminders",
  time: "Available time",
  mail: "Mail highlights",
  weather: "Weather",
  money: "Money",
  goals: "Goal progress",
  note: "Manager note",
  review: "Day in review",
  upcomingMoney: "Coming up",
} as const;
export type TodayCard = keyof typeof todayCardLabels;
export const todayCardSchema = z.enum(Object.keys(todayCardLabels) as [TodayCard, ...TodayCard[]]);
export const todayCards = todayCardSchema.options;
const version = { date: z.iso.date(), revision: z.number().int().nonnegative() };
export const morningTimeSchema = z
  .object({ ...version, morningHour: z.number().int().min(0).max(23) })
  .strict();
export type MorningTime = z.infer<typeof morningTimeSchema>;
export const weeklyPreferenceSchema = z
  .object({ ...version, weeklyReviewEnabled: z.boolean() })
  .strict();
export type WeeklyPreference = z.infer<typeof weeklyPreferenceSchema>;
export const todayPreferenceSchema = z
  .object({
    ...version,
    card: todayCardSchema,
    action: z.enum(["show", "hide", "always", "auto", "pin", "unpin"]),
    slot: z
      .int()
      .min(0)
      .max(todayCards.length - 1)
      .optional(),
  })
  .strict();
export const coordinatorRankingSchema = z
  .object({
    scheduleId: z.uuid(),
    rows: z
      .array(
        z
          .object({
            id: z.string().min(1).max(160),
            reason: z
              .string()
              .trim()
              .min(1)
              .max(180)
              .regex(/^[^\r\n]+$/),
          })
          .strict(),
      )
      .max(5)
      .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length),
  })
  .strict();
export type CoordinatorRanking = z.infer<typeof coordinatorRankingSchema>;
/**
 * The coordinator's one line about the day, Today's title. It says what it rests on and until when
 * it holds, so Today can drop it the moment it stops being true instead of an hour later.
 */
export const coordinatorDaySchema = z
  .object({
    scheduleId: z.uuid(),
    sentence: z
      .string()
      .trim()
      .min(1)
      .max(110)
      .regex(/^[^\r\n]+$/)
      .describe("The day in one or two short plain sentences"),
    about: z
      .array(z.string().min(1).max(160))
      .max(8)
      .describe(
        "Every glance row id the sentence mentions, and event:<recordId> for each event it names",
      ),
    until: z.iso
      .datetime({ offset: true })
      .describe("When the sentence stops being true, such as the start of the next event it names"),
  })
  .strict();
export type CoordinatorDay = z.infer<typeof coordinatorDaySchema>;
export const todayPublicationSchema = z
  .object({
    ...version,
    reason: z.enum(["morning", "plans_changed", "content_update"]),
    cards: z
      .array(todayCardSchema)
      .max(todayCards.length)
      .refine((ids) => new Set(ids).size === ids.length),
    ranking: coordinatorRankingSchema.optional(),
    day: coordinatorDaySchema.optional(),
    summaries: z.partialRecord(todayCardSchema, z.string().trim().min(1).max(800)),
  })
  .strict();
export type TodayPreference = z.infer<typeof todayPreferenceSchema>;
export type TodayPublication = z.infer<typeof todayPublicationSchema>;
export type TodayOverrides = Partial<
  Record<
    TodayCard,
    {
      pin?: number;
      always?: boolean;
      daily?: { date: string; visible: boolean };
    }
  >
>;
export type TodayComposition = Pick<
  TodayPublication,
  "cards" | "summaries" | "reason" | "ranking" | "day"
>;
export type TodayDashboard = {
  morningHour: number;
  weeklyReviewEnabled: boolean;
  published: boolean;
  revision: number;
  date: string;
  slots: (TodayCard | null)[];
  preferences: TodayOverrides;
  composition: TodayComposition;
};
export function resolveTodayDashboard(
  date: string,
  revision: number,
  preferences: TodayOverrides,
  composition: TodayComposition,
  published: boolean,
  morningHour = 8,
  weeklyReviewEnabled = true,
): TodayDashboard {
  const slots = Array<TodayCard | null>(todayCards.length).fill(null);
  const occupied = new Set<number>();
  for (const card of todayCards) {
    const pref = preferences[card];
    if (pref?.pin === undefined) continue;
    occupied.add(pref.pin);
    if (!pref.always && !(pref.daily?.date === date && !pref.daily.visible)) slots[pref.pin] = card;
  }
  for (const card of new Set([...composition.cards, ...todayCards])) {
    const pref = preferences[card];
    if (pref?.pin !== undefined || pref?.always) continue;
    if (!(pref?.daily?.date === date ? pref.daily.visible : composition.cards.includes(card)))
      continue;
    const slot = slots.findIndex((value, idx) => value === null && !occupied.has(idx));
    if (slot >= 0) slots[slot] = card;
  }
  return {
    date,
    revision,
    slots,
    preferences,
    composition,
    published,
    morningHour,
    weeklyReviewEnabled,
  };
}
export const defaultTodayComposition: TodayComposition = {
  cards: ["decisions", "schedule", "tasks", "mail", "money", "review", "upcomingMoney"],
  reason: "morning",
  summaries: {},
};

export type WeeklyCommitments = {
  due: number;
  completedByEnd: number;
  completedDuringWeek: number;
};
export type WeeklyReview = {
  /** Absent on legacy snapshots; recomputed from current access on every API read. */
  coverage?: Record<
    "tasks" | "reminders" | "goals" | "financeGoals",
    "included" | "withheld" | "not_recorded" | "unavailable"
  >;
  saved: boolean;
  periodStart: string;
  periodEnd: string;
  timezone: string;
  observedAt: string;
  tasks: WeeklyCommitments | null;
  reminders: WeeklyCommitments | null;
  goals: { id: string; title: string; progress: number }[] | null;
  financeGoals: { id: string; name: string; targetAmount: number; currentAmount: number }[] | null;
};
