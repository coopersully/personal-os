import { z } from "zod";
import { storable } from "./blocks.js";
import type { NoteField, NoteFieldType } from "./pages.js";

const shortId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);

export const noteFilterOps = [
  "any",
  "none",
  "contains",
  "over",
  "under",
  "before",
  "after",
  "in",
  "yes",
  "no",
  "empty",
  "filled",
] as const;
export type NoteFilterOp = (typeof noteFilterOps)[number];
export const noteFilterSpans = ["past", "today", "week", "month", "year", "ahead"] as const;
export type NoteFilterSpan = (typeof noteFilterSpans)[number];

/** What each kind of field can be asked, in the order the menu lists it. */
export const noteFilterOpsFor: Record<NoteFieldType, readonly NoteFilterOp[]> = {
  text: ["contains", "filled", "empty"],
  url: ["contains", "filled", "empty"],
  number: ["over", "under", "filled", "empty"],
  date: ["in", "before", "after", "filled", "empty"],
  checkbox: ["yes", "no"],
  select: ["any", "none", "filled", "empty"],
  multi_select: ["any", "none", "filled", "empty"],
};

const day = z.iso.date();
const valueFor: Partial<Record<NoteFilterOp, z.ZodType>> = {
  any: z.array(shortId).min(1),
  none: z.array(shortId).min(1),
  contains: z.string().trim().min(1),
  over: z.number(),
  under: z.number(),
  before: day,
  after: day,
  in: z.enum(noteFilterSpans),
};
export const noteFilterSchema = z
  .object({
    field: shortId.describe("A field id, or title, created or edited"),
    op: z
      .enum(noteFilterOps)
      .describe(
        "any and none take a list of choice ids; contains takes words; over and under take a number; before and after take a date; in takes past, today, week, month, year or ahead; the rest take no value",
      ),
    value: z
      .union([z.string().max(200).overwrite(storable), z.number(), z.array(shortId).max(100)])
      .optional(),
  })
  .refine(({ op, value }) => (valueFor[op] ?? z.undefined()).safeParse(value).success, {
    message: "This filter needs another kind of value.",
    path: ["value"],
  });
export type NoteFilter = z.infer<typeof noteFilterSchema>;

export const noteLayouts = ["list", "table", "board", "shelf", "calendar"] as const;
export type NoteLayout = (typeof noteLayouts)[number];
const asked = {
  layout: z.enum(noteLayouts),
  /** The select field a board's columns come from. */
  groupBy: shortId.nullable(),
  /** The date a calendar puts a page on: a date field, or `created` or `edited`. */
  dateBy: shortId.nullable(),
  /** A field id, or `title`, `created` or `edited`. */
  sortBy: shortId,
  descending: z.boolean(),
  /** A page has to pass all of them. */
  filters: z.array(noteFilterSchema).max(10),
};
const shape = {
  layout: asked.layout.default("list"),
  groupBy: asked.groupBy.default(null),
  dateBy: asked.dateBy.default(null),
  sortBy: asked.sortBy.default("edited"),
  descending: asked.descending.default(true),
  filters: asked.filters.default([]),
};
const name = z.string().trim().min(1, "Name the view.").max(40).overwrite(storable);
export const noteTabSchema = z.object({ ...shape, id: shortId, name });
export type NoteTab = z.infer<typeof noteTabSchema>;
const tabs = z
  .array(noteTabSchema)
  .max(12)
  .refine(
    (all) =>
      new Set(all.map(({ id }) => id)).size === all.length && all.every(({ id }) => id !== mainTab),
    "Two views have the same id.",
  )
  .optional()
  .describe("The other saved views. Leave it out to keep the ones there are.");
export const noteViewSchema = z.object({
  ...shape,
  /** What the first view is called. Without one it is called by its layout. */
  name: name.optional(),
  tabs,
});
export type NoteView = z.infer<typeof noteViewSchema>;
/** A change to the first view, or to the list of the others. What is left out stays as it is. */
export const noteViewChangeSchema = z
  .object(asked)
  .partial()
  .extend({
    name: name.nullable().optional().describe("What the first view is called. null clears it."),
    tabs,
  });
export type NoteViewChange = z.input<typeof noteViewChangeSchema>;
/** The view after a change. One a newer release kept, that can't be read here, starts as a list. */
export function changeNoteView(
  view: Partial<NoteView> | null,
  { name: called, ...change }: NoteViewChange = {},
): NoteView {
  const { name: before, ...rest } = view ?? {};
  const now = called === undefined ? before : called;
  const next = noteViewSchema.safeParse({ ...rest, ...change, ...(now && { name: now }) });
  return next.success ? next.data : noteViewSchema.parse(change);
}
/** What draws the pages, whichever view it is kept in. */
export type NoteLook = Omit<NoteView, "tabs" | "name">;
/** The first view has no id of its own. */
export const mainTab = "main";

/** What a page can be asked beside its fields. */
export const noteOwnFields = [
  { id: "title", name: "Name", type: "text" },
  { id: "created", name: "Created", type: "date" },
  { id: "edited", name: "Last edited", type: "date" },
] as const satisfies readonly NoteField[];
