import { z } from "zod";
import { idSchema } from "../common.js";
import {
  type NoteRecordKind,
  noteBlocksSchema,
  noteLimits,
  noteRecordKindSchema,
  noteRecordRefSchema,
  storable,
} from "./blocks.js";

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

export const noteViewSchema = z.object({
  layout: z.enum(["list", "table", "board"]).default("list"),
  /** The select field a board's columns come from. */
  groupBy: shortId.nullable().default(null),
  /** A field id, or `title`, `created` or `edited`. */
  sortBy: shortId.default("edited"),
  descending: z.boolean().default(true),
});
export type NoteView = z.infer<typeof noteViewSchema>;

export const noteKindSchema = z.enum(["page", "collection"]);
export type NoteKind = z.infer<typeof noteKindSchema>;
const title = z.string().trim().max(noteLimits.title).overwrite(storable);
const icon = z.string().trim().min(1).max(16).overwrite(storable);

/** A page in a list: everything but its blocks. */
export type NoteSummary = {
  id: string;
  parentId: string | null;
  kind: NoteKind;
  title: string;
  icon: string | null;
  color: NoteColor | null;
  private: boolean;
  pinnedAt: string | null;
  /** The first words, for a list. */
  preview: string;
  properties: NoteProperties;
  childCount: number;
  editedBy: "user" | "agent";
  trashedAt: string | null;
  createdAt: string;
  updatedAt: string;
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
  view: z.enum(["recent", "all", "collections", "trash"]).default("recent"),
  q: z.string().trim().max(200).overwrite(storable).optional(),
  parentId: z.union([idSchema, z.literal("none")]).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
export type NoteListQuery = z.input<typeof noteListQuerySchema>;
export type NoteList = { pages: NoteSummary[]; nextOffset: number | null };

export const createNoteInputSchema = z
  .object({
    /** Made by the client, so a retry finds the page it already made. */
    id: idSchema.optional(),
    parentId: idSchema.nullable().default(null),
    kind: noteKindSchema.default("page"),
    title: title.default(""),
    icon: icon.nullable().default(null),
    color: noteColorSchema.nullable().default(null),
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
  })
  .refine(
    ({ blocks, markdown, html }) =>
      [blocks, markdown, html].filter((value) => value !== undefined).length <= 1,
    "Send blocks, Markdown or HTML, not more than one.",
  );
export type CreateNoteInput = z.input<typeof createNoteInputSchema>;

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
    private: z.boolean().optional(),
    pinned: z.boolean().optional(),
    kind: noteKindSchema.optional(),
    fields: noteFieldsSchema.optional(),
    view: noteViewSchema.optional(),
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
