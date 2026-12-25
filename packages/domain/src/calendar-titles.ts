/*
 * What an event's own name says about the time it holds. Calendar's day checks use this so that
 * "Lunch" is the lunch it says it is, and "Work" is the hours around the day's meetings, not one
 * long meeting. A name only ever quiets a warning; it never adds one.
 */

export type CalendarMeal = "breakfast" | "lunch" | "dinner";

const mealNames: readonly { pattern: RegExp; meals: readonly CalendarMeal[] }[] = [
  { pattern: /\bbreakfasts?\b/i, meals: ["breakfast"] },
  { pattern: /\bbrunch(?:es)?\b/i, meals: ["breakfast", "lunch"] },
  { pattern: /\b(?:lunch(?:es|eon|time|break)?|midday meal)\b/i, meals: ["lunch"] },
  { pattern: /\b(?:dinners?|dinnertime|supper)\b/i, meals: ["dinner"] },
];

/** The meals an event's name says it is: "Lunch with Sam" is lunch, "Brunch" is two. */
export function calendarMealsNamed(title: string): CalendarMeal[] {
  return [
    ...new Set(mealNames.flatMap(({ pattern, meals }) => (pattern.test(title) ? meals : []))),
  ];
}

const workHoursName =
  /^(?:(?:at |my )?work(?:ing)?(?: ?(?:day|hours|block|time|shift|from home))?|(?:in |at )?(?:the )?office(?: day)?|wfh|shift|on shift)$/i;

/**
 * Whether an event only marks the hours someone works, such as a daily "Work" from 9:30 to 5:30.
 * The whole name has to say so: "Work on the deck" is a commitment like any other.
 */
export function marksWorkHours(title: string): boolean {
  return workHoursName.test(title.trim().replace(/\s+/g, " "));
}

/**
 * Whether an event's notes say Notion Calendar made it as a copy of an event on another calendar.
 * Google keeps the line as HTML, with the name inside a link.
 */
export function isNotionCalendarCopy(notes: string | null | undefined): boolean {
  return /event blocked with notion calendar/i.test((notes ?? "").replace(/<[^>]*>/g, ""));
}
