import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "../common.js";
import type { NoteField } from "./pages.js";
import { noteValueSchema } from "./pages.js";

/**
 * What the Notes agent may do to a page overnight. It names, links and fills in on its own, each
 * with Undo, and asks before it moves or combines pages. It never writes or changes the words.
 */
const words = (most: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(most)
    .refine((text) => !/\p{Cc}/u.test(text), "Use one line.");
const reason = words(160).describe("Why, in one short sentence for the person.");
export const noteUpkeepChangeSchema = z.discriminatedUnion("kind", [
  z
    .object({ kind: z.literal("title"), pageId: idSchema, title: words(120) })
    .strict()
    .describe("Names a page that has no title."),
  z
    .object({ kind: z.literal("link"), pageId: idSchema, toPageId: idSchema })
    .strict()
    .describe("Links the first place where pageId writes the title of toPageId."),
  z
    .object({
      kind: z.literal("fill"),
      pageId: idSchema,
      fieldId: z.string().min(1).max(64),
      value: noteValueSchema,
    })
    .strict()
    .describe("Fills in one empty field of a page in a collection, from what the page says."),
  z
    .object({
      kind: z.literal("group"),
      pageIds: z.array(idSchema).min(2).max(20),
      title: words(120).optional().describe("The new page they go in."),
      intoId: idSchema.optional().describe("A page there already is, instead of a new one."),
      reason,
    })
    .strict()
    .refine(({ title, intoId }) => !title !== !intoId, "Give a title or intoId, not both.")
    .refine(
      ({ pageIds, intoId = "" }) => new Set([...pageIds, intoId]).size === pageIds.length + 1,
      "Name each page once.",
    )
    .describe("Asks whether pages that belong together may go in one page."),
  z
    .object({
      kind: z.literal("merge"),
      keepId: idSchema,
      fromId: idSchema,
      reason,
    })
    .strict()
    .refine(({ keepId, fromId }) => keepId !== fromId, "Name two pages.")
    .describe("Asks whether two pages about the same thing may become one. Both keep every word."),
]);
export type NoteUpkeepChange = z.infer<typeof noteUpkeepChangeSchema>;
export type NoteUpkeepKind = NoteUpkeepChange["kind"];
/** `waiting` asks the person. `kept` is a no, and is never asked again. */
export type NoteUpkeepState = "done" | "undone" | "waiting" | "kept";
/** Questions a person gets at most in a day. */
export const noteUpkeepQuestionsPerDay = 3;

export type NoteUpkeepItem = {
  id: string;
  kind: NoteUpkeepKind;
  state: NoteUpkeepState;
  /** The pages it is about, by their names today. */
  pages: { id: string; title: string }[];
  /** What it did or asks, such as `Named it “Lisbon plan”`. */
  text: string;
  reason: string | null;
  at: string;
};
export type NoteUpkeep = { questions: NoteUpkeepItem[]; done: NoteUpkeepItem[] };
export type NoteUpkeepResult = {
  /** `skipped` changed nothing; `why` says what stood in the way. */
  state: "done" | "waiting" | "skipped";
  why?: string;
  item?: NoteUpkeepItem;
};

export const noteUpkeepAnswerSchema = z.object({ yes: z.boolean() }).strict();
export const noteUpkeepWorkQuerySchema = z.object({ since: isoDateTimeSchema.optional() });
/** What there is to look at tonight. */
export type NoteUpkeepWork = {
  /** Pages without a title, and how each begins. */
  untitled: { id: string; begins: string }[];
  /** Pages that write the title of another one without linking it. */
  mentions: { pageId: string; title: string; toPageId: string; toTitle: string }[];
  /** Pages in a collection with fields left empty. */
  empty: { pageId: string; title: string; collection: string; fields: NoteField[] }[];
  /** Pages written since then, to see what belongs together. */
  changed: { id: string; title: string; parentId: string | null; begins: string }[];
  questionsLeft: number;
};
