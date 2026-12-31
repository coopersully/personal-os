import {
  formatDateOnly,
  type NoteField,
  type NoteFieldType,
  type NoteSummary,
  type NoteValue,
  type NoteView,
  newBlockId,
  noteChoiceKey,
  noteChoiceProblem,
} from "@personal-os/domain";
import type { IconName } from "../../components/icons";

export const fieldTypes: Record<NoteFieldType, { label: string; icon: IconName }> = {
  text: { label: "Words", icon: "text" },
  number: { label: "Number", icon: "numberList" },
  date: { label: "Date", icon: "calendar" },
  checkbox: { label: "Yes or no", icon: "check" },
  url: { label: "Link", icon: "link" },
  select: { label: "One choice", icon: "views" },
  multi_select: { label: "Several choices", icon: "categoryTags" },
};
export const newFieldId = newBlockId;

/** Give legacy name collisions distinct, stable choices until the person renames them. */
export function labeledChoices(field: Pick<NoteField, "options">) {
  const options = field.options ?? [];
  if (!noteChoiceProblem(field)) return options;
  const counts = new Map<string, number>();
  for (const option of options) {
    const key = noteChoiceKey(option.name);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const used = new Set(counts.keys());
  const next = new Map<string, number>();
  return options.map((option) => {
    const key = noteChoiceKey(option.name);
    if (counts.get(key) === 1) return option;
    let index = next.get(key) ?? 1;
    let name = "";
    do {
      name = `${option.name} (${index++})`;
    } while (used.has(noteChoiceKey(name)));
    next.set(key, index);
    used.add(noteChoiceKey(name));
    return { ...option, name };
  });
}

/** A value as it is read in a list. */
export function valueWords(field: NoteField, value: NoteValue | undefined): string {
  if (value === undefined || value === "") return "";
  const options = labeledChoices(field);
  const nameOf = (id: string) => options.find((option) => option.id === id)?.name;
  switch (field.type) {
    case "checkbox":
      return value === true ? "Yes" : "No";
    case "number":
      return typeof value === "number" ? value.toLocaleString("en-US") : "";
    case "date":
      return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? formatDateOnly(value, { month: "short", day: "numeric", year: "numeric" })
        : "";
    case "url":
      return typeof value === "string" ? value.replace(/^https?:\/\/(?:www\.)?/, "") : "";
    case "select":
      return typeof value === "string" ? (nameOf(value) ?? "") : "";
    case "multi_select":
      return Array.isArray(value) ? value.flatMap((id) => nameOf(id) ?? []).join(", ") : "";
    default:
      return String(value);
  }
}

/** The rows of a collection in the order its view asks for. A page without a value goes last. */
export function sortPages(
  pages: readonly NoteSummary[],
  view: NoteView,
  fields: readonly NoteField[],
): NoteSummary[] {
  const field = fields.find(({ id }) => id === view.sortBy);
  const key = (page: NoteSummary): string | number | null => {
    if (view.sortBy === "title") return page.title.toLocaleLowerCase("en-US") || null;
    if (view.sortBy === "created") return page.createdAt;
    if (!field) return page.updatedAt;
    const value = page.properties[field.id];
    if (value === undefined) return null;
    if (typeof value === "number") return value;
    if (typeof value === "boolean") return value ? 1 : 0;
    // Choices follow the order they are listed in.
    if (field.type === "select") {
      const at = field.options?.findIndex(({ id }) => id === value) ?? -1;
      return at < 0 ? null : at;
    }
    // Dates keep their own form, which sorts by time; words ignore capitals.
    const words = valueWords(field, value).toLocaleLowerCase("en-US");
    return words && (field.type === "date" ? String(value) : words);
  };
  const by = view.descending ? -1 : 1;
  return [...pages].sort((one, two) => {
    const a = key(one);
    const b = key(two);
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return (a < b ? -1 : 1) * by;
  });
}

export type BoardColumn = { id: string | null; name: string; pages: NoteSummary[] };
/** The columns of a board: one for each choice, and one for pages without any. */
export function boardColumns(pages: readonly NoteSummary[], field: NoteField): BoardColumn[] {
  const columns: BoardColumn[] = labeledChoices(field).map(({ id, name }) => ({
    id,
    name,
    pages: pages.filter((page) => page.properties[field.id] === id),
  }));
  const known = new Set(columns.map(({ id }) => id));
  const rest = pages.filter((page) => !known.has(String(page.properties[field.id] ?? "")));
  return rest.length || !columns.length
    ? [...columns, { id: null, name: `No ${field.name.toLowerCase()}`, pages: rest }]
    : columns;
}

/** What a page says about itself in a list: its values, short. */
export const factsOf = (page: NoteSummary, fields: readonly NoteField[]) =>
  fields
    .map((field) =>
      field.type === "checkbox"
        ? page.properties[field.id] === true
          ? field.name
          : ""
        : valueWords(field, page.properties[field.id]),
    )
    .filter(Boolean);
