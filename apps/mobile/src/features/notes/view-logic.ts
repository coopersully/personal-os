import {
  mainTab,
  type NoteField,
  type NoteFilter,
  type NoteFilterOp,
  type NoteFilterSpan,
  type NoteLayout,
  type NoteLook,
  type NoteSummary,
  type NoteTab,
  type NoteView,
  newBlockId,
  noteFieldValue,
  noteFilterField,
  noteOwnFields,
} from "@personal-os/domain";
import type { IconName } from "../../components/icons";
import { dayAfter } from "./days";
import { labeledChoices, valueWords } from "./field-logic";

export const layouts: Record<NoteLayout, { label: string; icon: IconName }> = {
  list: { label: "List", icon: "bulletList" },
  table: { label: "Table", icon: "grid" },
  board: { label: "Board", icon: "board" },
  shelf: { label: "Shelf", icon: "categoryLayers" },
  calendar: { label: "Calendar", icon: "calendar" },
};
const plain: NoteLook = {
  layout: "list",
  groupBy: null,
  dateBy: null,
  sortBy: "edited",
  descending: true,
  filters: [],
};

/** Every saved view of a collection, the first one first. One kept by an older app is filled in. */
export function tabsOf(view: Partial<NoteView> | undefined): NoteTab[] {
  const { tabs = [], name, ...look } = view ?? {};
  const first = { ...plain, ...look };
  return [
    { ...first, id: mainTab, name: name ?? layouts[first.layout].label },
    ...tabs.map((tab) => ({ ...plain, ...tab })),
  ];
}
const viewFrom = ([first, ...tabs]: readonly NoteTab[], view: Partial<NoteView> | undefined) => {
  const { id, name, ...look } = first as NoteTab;
  // The first view goes by its layout until someone names it.
  const named = view?.name !== undefined || name !== layouts[look.layout].label;
  return { ...look, ...(named && { name }), tabs } satisfies NoteView;
};
export function changeTab(
  view: Partial<NoteView> | undefined,
  id: string,
  change: Partial<NoteTab>,
): NoteView {
  const tabs = tabsOf(view);
  const at = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === id),
  );
  const before = tabs[at] as NoteTab;
  const auto = before.name === layouts[before.layout].label;
  const name = change.name ?? (auto ? layouts[change.layout ?? before.layout].label : before.name);
  const next = tabs.map((tab, n) => (n === at ? { ...tab, ...change, name } : tab));
  return viewFrom(next, at ? view : { ...view, ...(change.name && { name }) });
}
export const newTab = (layout: NoteLayout): NoteTab => ({
  ...plain,
  layout,
  id: newBlockId(),
  name: layouts[layout].label,
});
export const addTab = (view: Partial<NoteView> | undefined, tab: NoteTab): NoteView =>
  viewFrom([...tabsOf(view).filter(({ id }) => id !== tab.id), tab], view);
/** The next view takes the place of the first one when that is removed. */
export const removeTab = (view: Partial<NoteView> | undefined, id: string): NoteView => {
  const rest = tabsOf(view).filter((tab) => tab.id !== id);
  // It may have been the last one by now, on another device.
  if (!rest.length) return viewFrom(tabsOf(view), view);
  const { name: _, ...unnamed } = view ?? {};
  return viewFrom(rest, id === mainTab ? unnamed : view);
};
/** Puts a removed view back where it was. `heir` is the view that became the first one meanwhile. */
export const returnTab = (
  view: Partial<NoteView> | undefined,
  tab: NoteTab,
  at: number,
  heir: string,
): NoteView => {
  const now = tabsOf(view);
  if (tab.id !== mainTab) {
    const rest = now.filter(({ id }) => id !== tab.id);
    return viewFrom([...rest.slice(0, at), tab, ...rest.slice(at)], view);
  }
  if (now.some(({ id }) => id === heir)) return viewFrom(now, view);
  const { name: _, ...unnamed } = view ?? {};
  const [first, ...rest] = now;
  return viewFrom([tab, { ...(first as NoteTab), id: heir }, ...rest], unnamed);
};

const spans: Record<NoteFilterSpan, string> = {
  today: "today",
  week: "this week",
  month: "this month",
  year: "this year",
  past: "in the past",
  ahead: "today or later",
};
export const spanWords = Object.entries(spans) as [NoteFilterSpan, string][];
export const opWords: Record<NoteFilterOp, string> = {
  any: "is",
  none: "is not",
  contains: "has",
  over: "is over",
  under: "is under",
  before: "is before",
  after: "is after",
  in: "is",
  yes: "is on",
  no: "is off",
  empty: "is empty",
  filled: "is filled in",
};
/** A filter as it reads on its chip, such as “Status is not Finished”. */
export function filterWords(filter: NoteFilter, fields: readonly NoteField[]) {
  const field = noteFilterField(filter, fields);
  if (!field) return "";
  const { op, value } = filter;
  const said =
    op === "any" || op === "none"
      ? labeledChoices(field)
          .filter(({ id }) => (value as string[]).includes(id))
          .map(({ name }) => name)
          .join(" or ")
      : op === "in"
        ? spans[value as NoteFilterSpan]
        : op === "before" || op === "after"
          ? valueWords({ ...field, type: "date" }, value)
          : typeof value === "number"
            ? value.toLocaleString("en-US")
            : (value ?? "");
  return [field.name, opWords[op], said].filter(Boolean).join(" ");
}
/** What a filter asks as soon as its field is chosen. Null waits for what is typed. */
export function firstFilter(field: NoteField): NoteFilter | null {
  const of = (op: NoteFilterOp, value?: NoteFilter["value"]) => ({
    field: field.id,
    op,
    ...(value !== undefined && { value }),
  });
  if (field.type === "checkbox") return of("yes");
  if (field.type === "date") return of("in", "month");
  if (field.type === "select" || field.type === "multi_select") {
    const [first] = field.options ?? [];
    return first ? of("any", [first.id]) : of("filled");
  }
  return null;
}

/** Every date a calendar can go by. */
export const dateFields = (fields: readonly NoteField[]): NoteField[] => [
  ...fields.filter(({ type }) => type === "date"),
  ...noteOwnFields.filter(({ type }) => type === "date"),
];
/** The days a month shows, in whole weeks from Sunday. */
export function monthDays(month: string): string[] {
  const first = `${month}-01`;
  const weekday = new Date(`${first}T12:00:00Z`).getUTCDay();
  const start = dayAfter(first, -weekday);
  const weeks = dayAfter(start, 35).startsWith(month) ? 6 : 5;
  return Array.from({ length: weeks * 7 }, (_, at) => dayAfter(start, at));
}
export const monthAfter = (month: string, by: 1 | -1) =>
  dayAfter(by > 0 ? `${month}-28` : `${month}-01`, by > 0 ? 7 : -1).slice(0, 7);
export function byDay(
  pages: readonly NoteSummary[],
  field: string,
  dayOf: (instant: string) => string,
) {
  const days = new Map<string, NoteSummary[]>();
  for (const page of pages) {
    const day = noteFieldValue(page, field, { dayOf });
    if (typeof day !== "string") continue;
    days.set(day, [...(days.get(day) ?? []), page]);
  }
  return days;
}
/** Whether a page's title or its values hold every word typed. */
export function holdsWords(page: NoteSummary, fields: readonly NoteField[], typed: string) {
  const words = [page.title, ...fields.map((field) => valueWords(field, page.properties[field.id]))]
    .join(" ")
    .toLowerCase();
  return typed
    .toLowerCase()
    .split(/\s+/)
    .every((word) => words.includes(word));
}
