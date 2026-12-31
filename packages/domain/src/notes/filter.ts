import { addDays, localDateToIso, parseLocalDate, startOfLocalWeek } from "../time.js";
import { type NoteField, type NoteSummary, type NoteValue, noteValueProblem } from "./pages.js";
import { type NoteFilter, type NoteFilterSpan, noteFilterOpsFor, noteOwnFields } from "./views.js";

export type NoteClock = {
  today: string;
  /** The day a moment falls on where the person is. */
  dayOf: (instant: string) => string;
};
/** A page's value, for a field of its own too. */
export function noteFieldValue(
  page: Pick<NoteSummary, "title" | "createdAt" | "updatedAt" | "properties">,
  field: string,
  { dayOf }: Pick<NoteClock, "dayOf">,
): NoteValue | undefined {
  if (field === "title") return page.title || undefined;
  if (field === "created") return dayOf(page.createdAt);
  if (field === "edited") return dayOf(page.updatedAt);
  return page.properties[field];
}

function within(value: string, span: NoteFilterSpan, today: string) {
  if (span === "past") return value < today;
  if (span === "ahead") return value >= today;
  if (span === "today") return value === today;
  if (span === "week") {
    const from = localDateToIso(startOfLocalWeek(parseLocalDate(today)));
    return value >= from && value < addDays(from, 7);
  }
  const same = span === "year" ? 4 : 7;
  return value.slice(0, same) === today.slice(0, same);
}

/** Whether a filter can still be asked: its field exists and is of a kind that knows the question. */
export function noteFilterField(filter: NoteFilter, fields: readonly NoteField[]) {
  const field: NoteField | undefined = [...noteOwnFields, ...fields].find(
    ({ id }) => id === filter.field,
  );
  if (!field || !noteFilterOpsFor[field.type].includes(filter.op)) return null;
  if (filter.op !== "any" && filter.op !== "none") return field;
  // Choices that were removed are no longer asked for.
  const known = (filter.value as string[]).some((id) =>
    field.options?.some((option) => option.id === id),
  );
  return known ? field : null;
}

/** A value the field can still hold. A choice that was removed, or words in a date, is none. */
function fitting(field: NoteField, value: NoteValue | undefined): NoteValue | undefined {
  if (value === undefined || value === "") return undefined;
  if (field.type === "select" || field.type === "multi_select") {
    const known = (Array.isArray(value) ? value : [value]).filter((id) =>
      field.options?.some((option) => option.id === id),
    );
    return known.length ? (known as string[]) : undefined;
  }
  return noteValueProblem(field, value) ? undefined : value;
}

/** The pages that pass every filter. One whose field is gone lets everything through. */
export function filterNotePages<Page extends NoteSummary>(
  pages: readonly Page[],
  filters: readonly NoteFilter[],
  fields: readonly NoteField[],
  clock: NoteClock,
): Page[] {
  const live = filters.flatMap((filter) => {
    const field = noteFilterField(filter, fields);
    return field ? [{ ...filter, field }] : [];
  });
  return pages.filter((page) =>
    live.every(({ field, op, value: wanted }) => {
      const kept = noteFieldValue(page, field.id, clock);
      const value = noteOwnFields.some(({ id }) => id === field.id) ? kept : fitting(field, kept);
      const missing = value === undefined;
      const chosen = () => (value as string[]).some((id) => (wanted as string[]).includes(id));
      switch (op) {
        case "empty":
          return missing;
        case "filled":
          return !missing;
        case "yes":
          return value === true;
        case "no":
          return value !== true;
        case "none":
          return missing || !chosen();
        case "any":
          return !missing && chosen();
        case "contains":
          return String(value ?? "")
            .toLowerCase()
            .includes(String(wanted).toLowerCase());
        case "over":
          return typeof value === "number" && value > (wanted as number);
        case "under":
          return typeof value === "number" && value < (wanted as number);
        case "before":
          return !missing && String(value) < String(wanted);
        case "after":
          return !missing && String(value) > String(wanted);
        default:
          return !missing && within(String(value), wanted as NoteFilterSpan, clock.today);
      }
    }),
  );
}
