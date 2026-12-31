import { z } from "zod";
import { type AppearanceIcon, appearanceIconNames, suggestAppearanceIcon } from "../appearance.js";
import { idSchema } from "../common.js";
import {
  type NoteRecordKind,
  noteBlocksSchema,
  noteLimits,
  noteRecordKindSchema,
  noteRecordRefSchema,
  storable,
} from "./blocks.js";
import type { NotePlace } from "./places.js";
import { type NoteView, noteViewChangeSchema, noteViewSchema } from "./views.js";

export const noteColors = [
  "orange",
  "amber",
  "green",
  "teal",
  "blue",
  "purple",
  "pink",
  "gray",
] as const;
export const noteColorSchema = z.enum(noteColors);
export type NoteColor = z.infer<typeof noteColorSchema>;

export const noteFieldTypes = [
  "text",
  "number",
  "date",
  "checkbox",
  "url",
  "select",
  "multi_select",
] as const;
export const noteFieldTypeSchema = z.enum(noteFieldTypes);
export type NoteFieldType = z.infer<typeof noteFieldTypeSchema>;

const shortId = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const uniqueIds = (items: readonly { id: string }[]) =>
  new Set(items.map(({ id }) => id)).size === items.length;
export const noteFieldSchema = z.object({
  id: shortId,
  name: z.string().trim().min(1, "Name the field.").max(60).overwrite(storable),
  type: noteFieldTypeSchema,
  /** The choices of a select. A page stores a choice's id, so renaming one changes every page. */
  options: z
    .array(z.object({ id: shortId, name: z.string().trim().min(1).max(60).overwrite(storable) }))
    .max(noteLimits.options)
    .refine(uniqueIds, "Two choices have the same id.")
    .optional(),
});
export type NoteField = z.infer<typeof noteFieldSchema>;
/** Choices have stable IDs, but people choose by label. Never merge a legacy pair by name. */
export function noteChoiceKey(name: string) {
  return storable(name).trim().normalize("NFKC").toLowerCase();
}

export function noteChoiceProblem({
  options = [],
  type,
}: Partial<Pick<NoteField, "type" | "options">>) {
  // Switching a field to another type hides its options without deleting them.
  if (type && type !== "select" && type !== "multi_select") return null;
  const names = new Set<string>();
  for (const { name } of options) {
    const key = noteChoiceKey(name);
    if (!key) continue;
    if (names.has(key)) return "Give each choice a different name.";
    names.add(key);
  }
  return null;
}

export const noteFieldsSchema = z
  .array(noteFieldSchema)
  .max(noteLimits.fields)
  .refine(uniqueIds, "Two fields have the same id.")
  .superRefine((fields, ctx) => {
    fields.forEach((field, index) => {
      const message = noteChoiceProblem(field);
      if (message) ctx.addIssue({ code: "custom", message, path: [index, "options"] });
    });
  });

export const noteValueSchema = z.union([
  z.string().max(2000).overwrite(storable),
  z.number(),
  z.boolean(),
  z.array(shortId).max(noteLimits.options),
]);
export type NoteValue = z.infer<typeof noteValueSchema>;
/** A page's values by field id. A field the collection dropped keeps its value, unseen. */
export const notePropertiesSchema = z
  .record(shortId, noteValueSchema)
  .refine((values) => Object.keys(values).length <= noteLimits.fields * 4, "Too many values.");
export type NoteProperties = z.infer<typeof notePropertiesSchema>;

/** Why a value does not fit its field, or null. */
export function noteValueProblem(field: NoteField, value: NoteValue): string | null {
  const choices = new Set(field.options?.map(({ id }) => id));
  const fits = {
    text: () => typeof value === "string",
    url: () => typeof value === "string" && /^(?:https?:\/\/\S+|mailto:\S+|tel:\S+)$/i.test(value),
    date: () => typeof value === "string" && z.iso.date().safeParse(value).success,
    number: () => typeof value === "number" && Number.isFinite(value),
    checkbox: () => typeof value === "boolean",
    select: () => typeof value === "string" && choices.has(value),
    multi_select: () => Array.isArray(value) && value.every((id) => choices.has(id)),
  }[field.type];
  if (fits()) return null;
  return {
    text: `${field.name} needs words.`,
    url: `${field.name} needs a full link, such as https://example.com.`,
    date: `${field.name} needs a date like 2026-12-25.`,
    number: `${field.name} needs a number.`,
    checkbox: `${field.name} needs yes or no.`,
    select: `${field.name} needs one of its choices.`,
    multi_select: `${field.name} needs its own choices.`,
  }[field.type];
}

export const noteKindSchema = z.enum(["page", "collection"]);
export type NoteKind = z.infer<typeof noteKindSchema>;
const title = z.string().trim().max(noteLimits.title).overwrite(storable);

/** One emoji: a picture, a flag or a key, with its skin tone and what it is joined to. */
export function isEmoji(value: string) {
  const joiner = 0x200d;
  const points = [...value]
    .map((part) => part.codePointAt(0) as number)
    // Skin tones, the mark that asks for color, and the letters inside a region's flag.
    .filter((at) => at !== 0xfe0f && !(at >= 0x1f3fb && at <= 0x1f3ff) && at < 0xe0000);
  if (!points.length) return false;
  // 1️⃣, #️⃣ and *️⃣ are an ordinary character in a key.
  if (points.length === 2 && points[1] === 0x20e3)
    return /^[0-9#*]$/.test(String.fromCodePoint(points[0] as number));
  const letters = points.filter((at) => at >= 0x1f1e6 && at <= 0x1f1ff);
  if (letters.length) return letters.length === 2 && points.length === 2;
  const picture = (at: number) =>
    (at >= 0x1f000 && at <= 0x1faff) ||
    (at >= 0x2190 && at <= 0x2bff) ||
    [0xa9, 0xae, 0x203c, 0x2049, 0x2122, 0x2139, 0x3030, 0x303d, 0x3297, 0x3299].includes(at);
  return points.every((at, index) => (index % 2 ? at === joiner : picture(at)));
}
const knownIcon = (value: string): value is AppearanceIcon =>
  (appearanceIconNames as readonly string[]).includes(value);
/** One of nohmi's icons by name, or an emoji. A word that means one of them becomes it. */
export const noteIconSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .overwrite((value) => {
    const name = storable(value).trim();
    if (isEmoji(name) || knownIcon(name)) return name;
    return suggestAppearanceIcon(name) ?? name;
  })
  .refine((value) => isEmoji(value) || knownIcon(value), {
    error: `Use one emoji, or one of these names: ${appearanceIconNames.join(", ")}.`,
  });
const icon = noteIconSchema.describe(
  "One emoji, or the name of one of nohmi’s icons, such as travel, education, music or home.",
);

/** A page in a list: everything but its blocks. */
export type NoteSummary = {
  id: string;
  parentId: string | null;
  kind: NoteKind;
  title: string;
  icon: string | null;
  color: NoteColor | null;
  /** The picture across the top of the page. */
  cover: string | null;
  private: boolean;
  pinnedAt: string | null;
  /** The first words, for a list. */
  preview: string;
  properties: NoteProperties;
  childCount: number;
  /** The day this page is for, such as 2026-12-31. */
  day: string | null;
  /** Pages are started from it. It is listed under Templates only. */
  template: boolean;
  editedBy: "user" | "agent";
  trashedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** In the `folded` view, the page inside a collection that changed last. */
  newest?: { id: string; title: string; updatedAt: string } | null;
};
export type Note = NoteSummary & {
  blocks: z.infer<typeof noteBlocksSchema>;
  fields: NoteField[];
  view: NoteView;
  revision: number;
  /** The pages above this one, from the top. */
  path: { id: string; title: string; kind: NoteKind }[];
};

/** The query schema already bounds work to 200 characters. Every accepted word matters. */
export function noteSearchTerms(query = "") {
  return [...new Set(query.split(/\s+/u).filter(Boolean))];
}

export const noteListQuerySchema = z.object({
  view: z
    .enum(["recent", "folded", "all", "collections", "templates", "days", "trash"])
    .default("recent")
    .describe(
      "recent: last edited first. folded: the same, with each collection’s pages as one row for the collection. days: the pages kept for one day each, latest day first; the top level of all leaves them out.",
    ),
  q: z.string().trim().max(200).overwrite(storable).optional(),
  parentId: z.union([idSchema, z.literal("none")]).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
export type NoteListQuery = z.input<typeof noteListQuerySchema>;
export type NoteList = { pages: NoteSummary[]; nextOffset: number | null };

/** A page that speaks of another record, and where it does. */
export type NoteAbout = NoteSummary & { places: NotePlace[] };
/** One link away from a page, in both directions, and the pages that name it without linking it. */
export type NoteConnections = {
  linked: NoteAbout[];
  mentioned: NoteAbout[];
  leads: NoteSummary[];
};

export const createNoteInputSchema = z
  .object({
    /** Made by the client, so a retry finds the page it already made. */
    id: idSchema.optional(),
    parentId: idSchema.nullable().default(null),
    kind: noteKindSchema.default("page"),
    title: title.default(""),
    icon: icon.nullable().default(null),
    color: noteColorSchema.nullable().default(null),
    cover: idSchema.nullable().default(null),
    private: z.boolean().default(false),
    blocks: noteBlocksSchema.optional(),
    markdown: z
      .string()
      .max(noteLimits.pageText * 2)
      .optional(),
    html: z
      .string()
      .max(noteLimits.pageText * 4)
      .optional(),
    fields: noteFieldsSchema.default([]),
    view: noteViewSchema.optional(),
    properties: notePropertiesSchema.default({}),
    /** The person's page for this day. There is one for each day, at the top. */
    day: z.iso.date().optional(),
    /** Starts as a copy of this page, such as a template: its words, look, fields and values. */
    copyOf: idSchema
      .optional()
      .describe("Start as a copy of this page, such as a template. A title given here is kept."),
  })
  .refine(
    ({ blocks, markdown, html }) =>
      [blocks, markdown, html].filter((value) => value !== undefined).length <= 1,
    "Send blocks, Markdown or HTML, not more than one.",
  )
  .refine(
    ({ copyOf, blocks, markdown, html, day, view, kind, fields }) =>
      !copyOf ||
      ((blocks ?? markdown ?? html ?? day ?? view) === undefined &&
        kind === "page" &&
        !fields.length),
    "A copy brings its own words, kind, fields and view.",
  );
export type CreateNoteInput = z.input<typeof createNoteInputSchema>;

/** The page for one day: its id, whether it was made yet, and what it starts with if not. */
export const noteDaySchema = z.object({ day: z.iso.date() });
export type NoteDay = {
  id: string;
  day: string;
  made: boolean;
  start: { title: string; private: boolean; blocks: z.infer<typeof noteBlocksSchema> };
};

/** What Notes adds to Today: the day's page, and the pages about what is on today. */
export type NotesToday = {
  /** Null when it isn't made and the person hasn't kept a page for a day lately. */
  day: { id: string; made: boolean } | null;
  about: {
    id: string;
    title: string;
    icon: string | null;
    color: NoteColor | null;
    about: string;
  }[];
};

/** The words of a page. `baseRevision` is the page the edit started from. */
export const saveNoteInputSchema = z.object({
  baseRevision: z.int().min(1),
  title,
  blocks: noteBlocksSchema,
});
export type SaveNoteInput = z.input<typeof saveNoteInputSchema>;

/** Everything about a page but its words. */
export const updateNoteInputSchema = z
  .object({
    title: title.optional(),
    parentId: idSchema.nullable().optional(),
    icon: icon.nullable().optional(),
    color: noteColorSchema.nullable().optional(),
    cover: idSchema.nullable().optional(),
    private: z.boolean().optional(),
    pinned: z.boolean().optional(),
    kind: noteKindSchema.optional(),
    template: z.boolean().optional().describe("Keep this page as a template to start others from"),
    fields: noteFieldsSchema.optional(),
    view: noteViewChangeSchema
      .optional()
      .describe("What to change of a collection’s first view. What is left out stays as it is."),
    /** Values to set, by field id. `null` clears one; the rest stay. */
    properties: z.record(shortId, noteValueSchema.nullable()).optional(),
  })
  .refine((input) => Object.values(input).some((value) => value !== undefined), {
    message: "Provide at least one change.",
  });
export type UpdateNoteInput = z.input<typeof updateNoteInputSchema>;

/** Where new blocks go: the start, the end, or after a block. */
const place = z.union([z.literal("start"), z.literal("end"), z.object({ after: shortId })]);
export const noteEditSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add"),
    markdown: z.string().min(1).max(noteLimits.pageText),
    at: place.default("end"),
  }),
  z.object({
    action: z.literal("replace"),
    blockId: shortId,
    markdown: z.string().max(noteLimits.pageText),
  }),
  z.object({ action: z.literal("move"), blockId: shortId, at: place }),
  z.object({ action: z.literal("remove"), blockId: shortId }),
  z.object({ action: z.literal("check"), blockId: shortId, checked: z.boolean() }),
]);
export type NoteEdit = z.input<typeof noteEditSchema>;
export const editNoteInputSchema = z.object({ edits: z.array(noteEditSchema).min(1).max(100) });
export type EditNoteInput = z.input<typeof editNoteInputSchema>;

export type NoteVersion = {
  id: string;
  revision: number;
  title: string;
  preview: string;
  editedBy: "user" | "agent";
  createdAt: string;
};
export type NoteVersionPage = NoteVersion & { blocks: z.infer<typeof noteBlocksSchema> };

/** What a record block shows. Only `ok` carries anything from the record. */
export type NoteRecord =
  | {
      kind: NoteRecordKind;
      id: string;
      state: "ok";
      title: string;
      detail: string | null;
      /** A task, project, goal or event that is finished. */
      done: boolean;
      icon: string | null;
      color: string | null;
    }
  | { kind: NoteRecordKind; id: string; state: "missing" | "no_access" };

export const noteRecordsInputSchema = z.object({
  records: z.array(noteRecordRefSchema).max(noteLimits.recordsAtOnce),
});
export const noteRecordSearchSchema = z.object({
  q: z.string().trim().max(200).overwrite(storable).default(""),
  kind: noteRecordKindSchema.optional(),
});
