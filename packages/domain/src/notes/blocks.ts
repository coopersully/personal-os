import { z } from "zod";
import { idSchema } from "../common.js";

/** Limits that keep one page quick to save, merge and draw on a phone. */
export const noteLimits = {
  title: 300,
  blocks: 2000,
  blockText: 20_000,
  cellText: 2000,
  pageText: 400_000,
  indent: 8,
  tableRows: 200,
  tableColumns: 12,
  fields: 50,
  options: 100,
  recordsAtOnce: 500,
  imageText: 500,
} as const;

/** A record another workspace owns, or another page. A page points at it and never copies it. */
export const noteRecordKindSchema = z.enum([
  "page",
  "task",
  "project",
  "goal",
  "event",
  "mail",
  "account",
]);
export type NoteRecordKind = z.infer<typeof noteRecordKindSchema>;
export const noteRecordRefSchema = z.object({ kind: noteRecordKindSchema, id: idSchema });
export type NoteRecordRef = z.infer<typeof noteRecordRefSchema>;

export const noteRecordKindLabels: Record<NoteRecordKind, string> = {
  page: "Page",
  task: "Task",
  project: "Project",
  goal: "Goal",
  event: "Event",
  mail: "Email",
  account: "Account",
};

const base = {
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
  indent: z.int().min(0).max(noteLimits.indent).default(0),
};
/** What PostgreSQL can't store: a zero byte, and half of an emoji cut in two. */
export const storable = (text: string) =>
  text.replaceAll("\0", "").replace(/[\uD800-\uDFFF]/gu, "");
/** Inline Markdown. */
const text = z
  .string()
  .max(noteLimits.blockText, "One block holds up to 20,000 characters. Split it in two.")
  .overwrite(storable);

export const noteBlockSchema = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("text"), text }),
  z.object({
    ...base,
    type: z.literal("heading"),
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    text,
  }),
  z.object({ ...base, type: z.literal("bullet"), text }),
  z.object({ ...base, type: z.literal("number"), text }),
  z.object({ ...base, type: z.literal("todo"), text, checked: z.boolean().default(false) }),
  z.object({ ...base, type: z.literal("toggle"), text }),
  z.object({ ...base, type: z.literal("quote"), text }),
  z.object({ ...base, type: z.literal("divider") }),
  z.object({
    ...base,
    type: z.literal("code"),
    language: z
      .string()
      .regex(/^[A-Za-z0-9+#._-]{0,30}$/)
      .default(""),
    text,
  }),
  z.object({
    ...base,
    type: z.literal("table"),
    /** The first row is the header. */
    rows: z
      .array(
        z
          .array(
            z
              .string()
              .max(noteLimits.cellText, "One cell holds up to 2,000 characters.")
              .overwrite(storable),
          )
          .min(1)
          .max(noteLimits.tableColumns, "A table has up to 12 columns."),
      )
      .min(1)
      .max(noteLimits.tableRows, "A table has up to 200 rows."),
  }),
  z.object({
    ...base,
    type: z.literal("record"),
    record: noteRecordRefSchema,
    /** For a collection, the view whose pages stand here. Without it the collection is one row. */
    show: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,40}$/)
      .optional(),
  }),
  z.object({
    ...base,
    type: z.literal("image"),
    file: idSchema,
    /** Its size in pixels, so the page keeps its place while the picture loads. */
    width: z.int().min(1).max(20_000),
    height: z.int().min(1).max(20_000),
    /** What it shows, in plain words. It stands under the picture. */
    caption: z
      .string()
      .max(noteLimits.imageText, "A caption holds up to 500 characters.")
      .overwrite((words) => storable(words).replace(/\s+/g, " "))
      .default(""),
  }),
]);
export type NoteBlock = z.infer<typeof noteBlockSchema>;
export type NoteBlockType = NoteBlock["type"];
/** A block that holds inline Markdown the person types. */
export type NoteTextBlock = Extract<NoteBlock, { text: string }>;
/** A block before it has an id. */
type WithoutId<T> = T extends NoteBlock ? Omit<T, "id"> : never;
export type NoteBlockDraft = WithoutId<NoteBlock>;

export const hasBlockText = (block: NoteBlock): block is NoteTextBlock => "text" in block;

/** Lists, to-dos and toggles hold the deeper blocks after them. Nothing else does. */
export const holdsBlocks = (block: Pick<NoteBlock, "type">) =>
  block.type === "bullet" ||
  block.type === "number" ||
  block.type === "todo" ||
  block.type === "toggle";

const letters = "abcdefghijklmnopqrstuvwxyz0123456789";
/** Unique within a page, which is all a block id has to be. */
export function newBlockId(): string {
  let id = "";
  for (let index = 0; index < 12; index += 1)
    id += letters[Math.floor(Math.random() * letters.length)];
  return id;
}

/**
 * Puts blocks in the one shape every reader relies on: each id used once, and no block deeper than
 * the block that could hold it.
 */
export function normalizeBlocks(blocks: readonly NoteBlock[]): NoteBlock[] {
  const ids = new Set<string>();
  const holders: number[] = [];
  return blocks.map((block) => {
    while (holders.length && (holders.at(-1) as number) >= block.indent) holders.pop();
    const indent = holders.length ? (holders.at(-1) as number) + 1 : 0;
    let { id } = block;
    while (ids.has(id)) id = newBlockId();
    ids.add(id);
    if (holdsBlocks(block)) holders.push(indent);
    return indent === block.indent && id === block.id ? block : { ...block, id, indent };
  });
}

/** Whether two pages hold the same blocks. Stored JSON keeps its own key order, so keys are sorted. */
export function sameBlocks(a: readonly NoteBlock[], b: readonly NoteBlock[]): boolean {
  const ordered = (blocks: readonly NoteBlock[]) =>
    JSON.stringify(blocks, (_key, value: unknown) =>
      value && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1)))
        : value,
    );
  return a === b || (a.length === b.length && ordered(a) === ordered(b));
}

/** Where the blocks held by the one at `index` end. */
export function blockEnd(blocks: readonly NoteBlock[], index: number): number {
  const holder = blocks[index];
  let end = index + 1;
  if (!holder || !holdsBlocks(holder)) return end;
  while (end < blocks.length && (blocks[end] as NoteBlock).indent > holder.indent) end += 1;
  return end;
}

const blockWords = (block: NoteBlock) =>
  hasBlockText(block)
    ? block.text
    : block.type === "table"
      ? block.rows.flat().join(" ")
      : block.type === "image"
        ? block.caption
        : "";

/** Every word on the page, for search and for the size limit. */
export const noteText = (blocks: readonly NoteBlock[]) =>
  blocks.map(blockWords).filter(Boolean).join("\n");

export const noteBlocksSchema = z
  .array(noteBlockSchema)
  .max(noteLimits.blocks, `A page holds up to ${noteLimits.blocks} blocks.`)
  .refine(
    (blocks) =>
      blocks.reduce((sum, block) => sum + blockWords(block).length, 0) <= noteLimits.pageText,
    {
      message: "This page is too long. Move part of it to another page.",
    },
  )
  .transform(normalizeBlocks);

const uuid = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}";
const recordUrl = `nohmi:(${noteRecordKindSchema.options.join("|")})/(${uuid})`;
const recordLink = new RegExp(`\\]\\(${recordUrl}\\)`, "g");
const wholeRecordUrl = new RegExp(`^${recordUrl}$`);

export const noteRecordHref = ({ kind, id }: NoteRecordRef) => `nohmi:${kind}/${id}`;
export function parseNoteRecordHref(href: string): NoteRecordRef | null {
  const match = wholeRecordUrl.exec(href);
  return match
    ? { kind: match[1] as NoteRecordKind, id: (match[2] as string).toLowerCase() }
    : null;
}

type NoteImage = Pick<Extract<NoteBlock, { type: "image" }>, "file" | "width" | "height">;
const imageHref = new RegExp(`^nohmi:file/(${uuid})#(\\d{1,5})x(\\d{1,5})$`);
export const noteImageHref = ({ file, width, height }: NoteImage) =>
  `nohmi:file/${file}#${width}x${height}`;
export function parseNoteImageHref(href: string): NoteImage | null {
  const [, file, width, height] = imageHref.exec(href) ?? [];
  const size = [Number(width), Number(height)] as const;
  if (!file || size.some((side) => side < 1 || side > 20_000)) return null;
  return { file: file.toLowerCase(), width: size[0], height: size[1] };
}

/** Every record a page points at, once each: its record blocks, and links inside its words. */
export function noteRecords(blocks: readonly NoteBlock[]): NoteRecordRef[] {
  const found = new Map<string, NoteRecordRef>();
  const add = (ref: NoteRecordRef) => found.set(noteRecordHref(ref), ref);
  for (const block of blocks) {
    if (block.type === "record") add(block.record);
    else if (block.type !== "code" && block.type !== "image")
      for (const match of blockWords(block).matchAll(recordLink))
        add({ kind: match[1] as NoteRecordKind, id: (match[2] as string).toLowerCase() });
  }
  return [...found.values()];
}
