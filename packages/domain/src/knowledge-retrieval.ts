import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";
import {
  knowledgeContentSchema,
  knowledgeOriginSchema,
  knowledgePurposeSchema,
  knowledgeRecordSchema,
  knowledgeWorkspaceSchema,
} from "./knowledge.js";
import { knowledgeMemoryUnavailableSchema } from "./knowledge-core.js";
import { knowledgeTagsInputSchema } from "./knowledge-tags.js";

export const knowledgeRetrievalMaxRecords = 50;
export const knowledgeContextMaxBytes = 32_768;
/** A maintenance workflow's memory section, as UTF-8 bytes of its JSON. */
export const knowledgeWorkflowMemoryMaxBytes = 16_384;
const cursor = z.string().min(1).max(2_048);
const epoch = z.int().nonnegative();
const entityRefs = z
  .array(idSchema.transform((id) => id.toLowerCase()))
  .max(20)
  .refine((ids) => new Set(ids).size === ids.length, {
    message: "Entity references must be unique.",
  });
const timeWindow = z
  .object({ from: isoDateTimeSchema, to: isoDateTimeSchema })
  .strict()
  .refine(({ from, to }) => Date.parse(from) < Date.parse(to), {
    path: ["to"],
    message: "The time window must end after it begins.",
  });

/** Query fields without cross-field checks, for adapters that reshape them. */
export const knowledgeQueryObjectSchema = z
  .object({
    /** Ranks records saved for this purpose first; it never hides a record. */
    purpose: knowledgePurposeSchema.optional(),
    workspace: knowledgeWorkspaceSchema.optional(),
    entityRefs: entityRefs.optional(),
    timeWindow: timeWindow.optional(),
    text: z
      .string()
      .max(500)
      .trim()
      .min(1)
      .refine((value) => !value.includes("\u0000") && !/[\uD800-\uDFFF]/u.test(value))
      .optional(),
    /** `trashed` is an owner-only view of the Trash, not a record status. */
    status: z.enum([...knowledgeRecordSchema.shape.status.options, "trashed"]).optional(),
    kind: z
      .enum(knowledgeContentSchema.options.map((schema) => schema.shape.kind.value))
      .optional(),
    origin: knowledgeOriginSchema.optional(),
    /** Tags (aliases resolve to their canonical tag). Exact tag matches rank above text. */
    tags: knowledgeTagsInputSchema.optional(),
    /** How `tags` combine; omitted means `any`. */
    tagMatch: z.enum(["any", "all"]).optional(),
    hasConflict: z.boolean().optional(),
    reviewView: z.enum(["accepted", "needs_review"]).optional(),
    limit: z.int().min(1).max(knowledgeRetrievalMaxRecords).optional(),
    cursor: cursor.optional(),
  })
  .strict();
function tagMatchNeedsTags({
  tags,
  tagMatch,
}: {
  tags?: string[] | undefined;
  tagMatch?: string | undefined;
}) {
  return tagMatch === undefined || tags !== undefined;
}
const tagMatchMessage = { path: ["tagMatch"], message: "tagMatch requires tags." };
export const knowledgeQuerySchema = knowledgeQueryObjectSchema.refine(
  tagMatchNeedsTags,
  tagMatchMessage,
);
export type KnowledgeQuery = z.infer<typeof knowledgeQuerySchema>;
/** Agents never see Trash, so their query surface omits the owner-only `trashed` view. */
export const knowledgeAgentQuerySchema = knowledgeQueryObjectSchema
  .extend({ status: knowledgeRecordSchema.shape.status.optional() })
  .refine(tagMatchNeedsTags, tagMatchMessage);

export const knowledgeHistoryInputSchema = z
  .object({
    recordId: idSchema.transform((id) => id.toLowerCase()),
    purpose: knowledgePurposeSchema.optional(),
    cursor: cursor.optional(),
  })
  .strict();
export type KnowledgeHistoryInput = z.infer<typeof knowledgeHistoryInputSchema>;
export const knowledgeExportInputSchema = z.object({ cursor: cursor.optional() }).strict();
export type KnowledgeExportInput = z.infer<typeof knowledgeExportInputSchema>;

export const knowledgePageSchema = z
  .object({
    schemaVersion: z.literal(1),
    items: z.array(knowledgeRecordSchema).max(knowledgeRetrievalMaxRecords),
    nextCursor: cursor.nullable(),
    epoch,
    state: z.enum(["available", "partial", "unavailable"]),
  })
  .strict();
export type KnowledgePage = z.infer<typeof knowledgePageSchema>;

/** A bounded review of memories visible to the caller. Read full evidence by record ID. */
export const knowledgeDreamInputSchema = z.strictObject({
  limit: z.int().min(1).max(20).optional(),
  cursor: cursor.optional(),
});
export type KnowledgeDreamInput = z.infer<typeof knowledgeDreamInputSchema>;
export const knowledgeDreamReasons = [
  "conflict",
  "validity_ended",
  "review_due",
  "tentative",
  "session_core",
  "routine_review",
] as const;
export const knowledgeUsageSummarySchema = z.strictObject({
  surfaced30d: z.int().nonnegative(),
  applied30d: z.int().nonnegative(),
  appliedLifetime: z.int().nonnegative(),
  staleApplied30d: z.int().nonnegative(),
  corrected30d: z.int().nonnegative(),
  lastAppliedAt: isoDateTimeSchema.nullable(),
  purposes30d: z.array(knowledgePurposeSchema),
});
export type KnowledgeUsageSummary = z.infer<typeof knowledgeUsageSummarySchema>;
export const knowledgeDreamPageSchema = knowledgePageSchema.omit({ items: true }).extend({
  items: z
    .array(
      knowledgeRecordSchema
        .pick({
          id: true,
          revision: true,
          status: true,
          origin: true,
          ownerHeld: true,
          core: true,
          reviewAt: true,
          validUntil: true,
          lastConfirmedAt: true,
        })
        .extend({
          usage: knowledgeUsageSummarySchema,
          reason: z.enum(knowledgeDreamReasons),
          title: z.string().max(240),
          excerpt: z.string().max(480),
        }),
    )
    .max(20),
});

export const knowledgeRecordReferenceSchema = z
  .object({ recordId: idSchema, revision: z.int().positive() })
  .strict();
export type KnowledgeRecordReference = z.infer<typeof knowledgeRecordReferenceSchema>;
export const usedMemoriesSchema = z
  .array(knowledgeRecordReferenceSchema)
  .min(1)
  .max(20)
  .refine(
    (refs) => new Set(refs.map((ref) => ref.recordId.toLowerCase())).size === refs.length,
    "Reference each memory once per outcome.",
  );
export const recordMemoryUseSchema = z.strictObject({
  outcomeId: z.uuid().transform((id) => id.toLowerCase()),
  purpose: knowledgePurposeSchema,
  usedMemories: usedMemoriesSchema,
});
export type RecordMemoryUseInput = z.infer<typeof recordMemoryUseSchema>;
export const memoryUseReceiptSchema = z.strictObject({
  outcomeId: z.uuid(),
  recorded: z.int().min(1).max(20),
});
export const knowledgeContextReasonSchema = z.enum([
  "stated",
  "inferred",
  "tentative",
  "conflicts",
]);
export type KnowledgeContextReason = z.infer<typeof knowledgeContextReasonSchema>;

const section = z.array(knowledgeRecordSchema).max(knowledgeRetrievalMaxRecords);
export const knowledgeContextPackSchema = z
  .object({
    schemaVersion: z.literal(1),
    stated: section,
    inferred: section,
    tentative: section,
    conflicts: section,
    missingInputs: z.array(z.enum(["no_current_memory", "source_unavailable"])).max(2),
    truncated: z.boolean(),
    nextCursor: cursor.nullable(),
    nextFetchRefs: z.array(knowledgeRecordReferenceSchema).max(1),
    epoch,
  })
  .strict()
  .refine(
    ({ stated, inferred, tentative, conflicts }) =>
      stated.length + inferred.length + tentative.length + conflicts.length <=
      knowledgeRetrievalMaxRecords,
    "A context pack cannot exceed 50 records.",
  )
  .refine(
    (pack) => new TextEncoder().encode(JSON.stringify(pack)).byteLength <= knowledgeContextMaxBytes,
    "A context pack cannot exceed 32 KiB.",
  );
export type KnowledgeContextPack = z.infer<typeof knowledgeContextPackSchema>;
/**
 * The memory a maintenance start loads for its workspace: a context pack without sensitive
 * records, capped at 16 KiB. It is not a page; agents search for anything left out.
 */
export const knowledgeWorkflowMemorySchema = knowledgeContextPackSchema.refine(
  (pack) =>
    new TextEncoder().encode(JSON.stringify(pack)).byteLength <= knowledgeWorkflowMemoryMaxBytes,
  "A workflow memory section cannot exceed 16 KiB.",
);
/**
 * A workflow response's memory field: the section, an `unavailable` marker when it could not be
 * built, or null when the caller lacks `knowledge:read`.
 */
export const knowledgeWorkflowMemoryResultSchema = z
  .union([knowledgeWorkflowMemorySchema, knowledgeMemoryUnavailableSchema])
  .nullable();
export type KnowledgeWorkflowMemoryResult = z.infer<typeof knowledgeWorkflowMemoryResultSchema>;
