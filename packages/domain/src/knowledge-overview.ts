import { z } from "zod";
import { idSchema, isoDateTimeSchema } from "./common.js";
import { type KnowledgeRecord, knowledgeRecordSchema } from "./knowledge.js";
import { isPersonSubject } from "./knowledge-core.js";

/** What a memory is about. `you` holds everything the others don't. */
export const knowledgeClusters = [
  "people",
  "places",
  "routines",
  "money",
  "work",
  "health",
  "you",
] as const;
export type KnowledgeCluster = (typeof knowledgeClusters)[number];

/** Tags that file a memory under a cluster. The first cluster with a match wins. */
const clusterTags: readonly (readonly [KnowledgeCluster, ReadonlySet<string>])[] = (
  [
    ["health", "health medical medicine medication doctor therapy fitness sleep diet allergy"],
    ["money", "money finance budget bill debt income saving spending subscription bank tax rent"],
    ["people", "people person family friend partner relationship contact roommate birthday"],
    ["places", "place location home address travel trip city neighborhood restaurant venue"],
    ["routines", "routine habit schedule ritual morning evening recurring"],
    ["work", "work job career company client project office meeting business school"],
  ] as const
).map(([cluster, tags]) => [cluster, new Set(tags.split(" "))]);

/** Tags are stored as typed, so `bills` and `family-friends` match `bill`, `family` and `friend`. */
function tagWords(tags: readonly string[]) {
  return tags.flatMap((tag) => tag.split("-")).flatMap((word) => [word, word.replace(/s$/, "")]);
}

/** Files a memory by its tags, then its kind, then the workspace it belongs to. */
export function knowledgeCluster({
  tags,
  scope,
  content,
}: Pick<KnowledgeRecord, "tags" | "scope" | "content">): KnowledgeCluster {
  const words = tagWords(tags);
  const tagged = clusterTags.find(([, names]) => words.some((word) => names.has(word)));
  if (tagged) return tagged[0];
  if (content.kind === "relationship") return "people";
  if (content.kind === "routine") return "routines";
  return scope.workspace === "finances" ? "money" : "you";
}

const sentenceWords = 4;
const spaced = (value: string) => value.replace(/_/g, " ").trim();

/**
 * A memory as one readable line. `titleOf` names the memories a relationship joins, which it
 * stores only as IDs.
 */
export function knowledgeStatement(
  content: KnowledgeRecord["content"],
  titleOf: (id: string) => string | undefined = () => undefined,
): string {
  // The person needs no name in their own memory, and nobody needs naming twice.
  const about = (subject: string, text: string) =>
    isPersonSubject(subject) || text.toLowerCase().startsWith(`${subject.toLowerCase()} `)
      ? text
      : `${subject}: ${text}`;
  const line = () => {
    switch (content.kind) {
      case "fact":
      case "preference": {
        const { subject, value } = content.value;
        const name = spaced(
          content.kind === "fact" ? content.value.predicate : content.value.key,
        ).replace(/…$/, "");
        const text = String(value.value);
        if (value.type === "string" && text.trim().split(/\s+/).length >= sentenceWords)
          return about(subject, text);
        if (value.type === "boolean") return about(subject, value.value ? name : `${name}: no`);
        return about(subject, `${name}: ${text}`);
      }
      case "relationship": {
        const { subjectId, objectId, relationship } = content.value;
        const ends = [titleOf(subjectId), titleOf(objectId)];
        return ends.every(Boolean)
          ? `${ends[0]} · ${spaced(relationship)} · ${ends[1]}`
          : spaced(relationship);
      }
      case "goal":
        return "A goal you set in Tasks";
      case "constraint":
        return about(
          content.value.subject,
          `${content.value.condition}: ${content.value.boundary}`,
        );
      case "routine":
        return about(content.value.subject, content.value.recurrence);
      case "decision":
        return about(content.value.subject, content.value.option);
      case "entity_meaning":
        return content.value.meaning;
      case "inference":
        return about(content.value.subject, content.value.proposition);
    }
  };
  const text = line().replace(/\s+/g, " ").trim();
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

/** The newest memories an overview lists; its counts always cover all of them. */
export const knowledgeOverviewMaxMemories = 500;
export const knowledgeOverviewMaxQuestions = 20;
export const knowledgeOverviewStatementMaxChars = 240;

export const knowledgeOverviewMemorySchema = z.strictObject({
  id: idSchema,
  cluster: z.enum(knowledgeClusters),
  statement: z.string(),
  origin: knowledgeRecordSchema.shape.origin,
  /** The person said it or confirmed it. */
  ownerHeld: z.boolean(),
  sensitive: z.boolean(),
  core: z.boolean(),
  /** How often an agent reported using it, over its lifetime. */
  uses: z.int().nonnegative(),
  createdAt: isoDateTimeSchema,
});
export type KnowledgeOverviewMemory = z.infer<typeof knowledgeOverviewMemorySchema>;

/** The person's whole memory at a glance. Only they can read it. */
export const knowledgeOverviewSchema = z.strictObject({
  /** Active memory only: not archived, replaced, expired, proposed or in Trash. */
  total: z.int().nonnegative(),
  /** Added in the last seven days. */
  newThisWeek: z.int().nonnegative(),
  sensitive: z.int().nonnegative(),
  clusters: z.array(z.strictObject({ id: z.enum(knowledgeClusters), count: z.int().positive() })),
  memories: z.array(knowledgeOverviewMemorySchema).max(knowledgeOverviewMaxMemories),
  /**
   * What only the person can settle: an agent's proposed change to a memory they hold (`target`
   * is that memory), or a guess they have not confirmed.
   */
  questions: z
    .array(
      z.strictObject({
        record: knowledgeRecordSchema,
        target: knowledgeRecordSchema.nullable(),
        statement: z.string(),
        targetStatement: z.string().nullable(),
      }),
    )
    .max(knowledgeOverviewMaxQuestions),
  questionCount: z.int().nonnegative(),
});
export type KnowledgeOverview = z.infer<typeof knowledgeOverviewSchema>;
export type KnowledgeQuestion = KnowledgeOverview["questions"][number];
