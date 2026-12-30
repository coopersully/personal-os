import {
  type Database,
  mailRules,
  mailStewardshipQuestions,
  workspaceMaintenanceRuns,
} from "@personal-os/database";
import type { AgentAccessWorkItem } from "@personal-os/domain";
import { and, eq, lte, sql } from "drizzle-orm";
import { readProjectionRows } from "../finance/search-projection-bounds.js";
import type { ProjectionInput, SourceReaders } from "../review-projections/contract.js";
import {
  humanize,
  projectAttention,
  projectReconnect,
  workPreview,
} from "../review-projections/helpers.js";

export function createMailReviewReaders(
  db: Database,
  limit?: number,
): Pick<SourceReaders, "mailRules" | "mailQuestions" | "mailRuns"> {
  return {
    mailRules: async ({ snapshotAt, userId }) =>
      readProjectionRows(
        db
          .select()
          .from(mailRules)
          .where(
            and(
              eq(mailRules.userId, userId),
              eq(mailRules.enabled, false),
              sql`${mailRules.declinedVersion} IS DISTINCT FROM ${mailRules.version}`,
              lte(mailRules.updatedAt, snapshotAt),
            ),
          ),
        limit,
      ),
    mailQuestions: async ({ snapshotAt, userId }) =>
      readProjectionRows(
        db
          .select()
          .from(mailStewardshipQuestions)
          .where(
            and(
              eq(mailStewardshipQuestions.userId, userId),
              eq(mailStewardshipQuestions.status, "open"),
              lte(mailStewardshipQuestions.updatedAt, snapshotAt),
            ),
          ),
        limit,
      ),
    mailRuns: async ({ snapshotAt, userId }) =>
      readProjectionRows(
        db
          .select()
          .from(workspaceMaintenanceRuns)
          .where(
            and(
              eq(workspaceMaintenanceRuns.userId, userId),
              eq(workspaceMaintenanceRuns.domain, "mail"),
              lte(workspaceMaintenanceRuns.updatedAt, snapshotAt),
            ),
          ),
        limit,
      ),
  };
}

/** The one work item that stands for every open filing question. */
export const mailQuestionStackId = "mail-questions:open";

export function projectMailWork({
  results,
  includePreview,
  stackMailQuestions = false,
}: ProjectionInput): AgentAccessWorkItem[] {
  const items = projectAttention("mail", "Mail", "/mail", { results, includePreview });
  const representedRun = (results.mailRuns ?? []).toSorted(
    (left, right) => right.updatedAt.getTime() - left.updatedAt.getTime(),
  )[0];
  const representedOpenQuestions = (results.mailQuestions ?? []).filter(
    (question) =>
      representedRun && question.updatedAt.getTime() <= representedRun.updatedAt.getTime(),
  );
  // Filing questions arrive together (an import can raise dozens), so they are one item that opens
  // them as a stack, down to the last one. Everything else, and a filing question that takes a typed answer, is still asked on its own.
  const filing = stackMailQuestions
    ? (results.mailQuestions ?? []).filter(
        (question) => question.kind === "needs_disposition" && question.options.length > 0,
      )
    : [];
  const stacked = new Set(filing.map((question) => question.id));
  if (
    representedRun?.status === "blocked" ||
    (representedRun?.status === "completed_with_questions" &&
      representedOpenQuestions.some((question) => !stacked.has(question.id)))
  ) {
    const blocked = representedRun.status === "blocked";
    items.push({
      action: { label: "Review Mail", to: "/mail/review" },
      actionAt: null,
      domain: "mail",
      id: `mail-run:${representedRun.id}`,
      kind: "review",
      priority: blocked ? "blocked" : "person_review",
      source: null,
      summary: blocked
        ? "A Mail maintenance turn is blocked and needs signed-in review."
        : "A Mail maintenance turn settled with questions that need signed-in judgment.",
      ...(includePreview
        ? {
            preview: workPreview([
              ["What stopped", blocked ? representedRun.lastSafeError?.message : null],
              [
                "Needs your input",
                [...new Set(representedOpenQuestions.map((question) => question.reason))].join(
                  "; ",
                ),
              ],
            ]),
          }
        : {}),
      title: blocked ? "Mail maintenance is blocked" : "Mail needs your input",
      updatedAt: representedRun.updatedAt.toISOString(),
    });
  }
  if (stacked.size > 0) {
    items.push({
      action: {
        label: stacked.size === 1 ? "Sort conversation" : "Sort conversations",
        to: "/mail?view=questions",
      },
      actionAt: null,
      domain: "mail",
      id: mailQuestionStackId,
      kind: "review",
      priority: "person_review",
      source: null,
      summary:
        stacked.size === 1
          ? "A conversation needs a place. nohmi suggests one."
          : `${stacked.size} conversations need a place. nohmi suggests one for each, and you can accept them together.`,
      title: `Sort ${stacked.size} Mail conversation${stacked.size === 1 ? "" : "s"}`,
      updatedAt: new Date(
        Math.max(...filing.map((question) => question.updatedAt.getTime())),
      ).toISOString(),
    });
  }
  // A later run can cover another thread or a bounded window. Its timestamp
  // cannot prove that an unresolved question was included or answered.
  for (const question of results.mailQuestions ?? []) {
    if (stacked.has(question.id)) continue;
    items.push({
      action: { label: "Answer in Mail", to: `/mail/review?question=${question.id}` },
      actionAt: null,
      domain: "mail",
      id: `mail-question:${question.id}`,
      kind: "review",
      priority: "person_review",
      source: null,
      // An agent needs the records behind the question. A person needs only the question.
      summary: includePreview
        ? question.reason
        : `${question.reason} Question type: ${question.kind}. Account ${question.accountId}; thread ${question.threadId}. Open since ${question.createdAt.toISOString()}.`,
      ...(includePreview
        ? {
            preview: workPreview([
              ["Question", question.reason],
              ["Choices", question.options.map((option) => option.label).join(" · ")],
            ]),
          }
        : {}),
      title: "Answer a question about Mail",
      updatedAt: question.updatedAt.toISOString(),
    });
  }
  for (const rule of results.mailRules ?? []) {
    items.push({
      action: {
        label: "Review rule",
        to: `/settings?section=mail&reviewRule=${rule.id}`,
      },
      actionAt: null,
      domain: "mail",
      id: `mail-rule:${rule.id}`,
      kind: "review",
      priority: "person_review",
      source: null,
      ...(includePreview
        ? {
            preview: workPreview([
              [
                "When",
                rule.condition
                  ? `${rule.condition.field === "any" ? "Message" : humanize(rule.condition.field)} ${rule.condition.operator.replaceAll("_", " ")} “${rule.condition.value}”`
                  : null,
              ],
              [
                "Proposed action",
                rule.actions
                  ?.map(
                    (action) =>
                      `${humanize(action.type)}${action.afterDays ? ` after ${action.afterDays} days` : " immediately"}`,
                  )
                  .join("; "),
              ],
            ]),
          }
        : {}),
      summary: rule.description || "Review the current bounded sample before activation.",
      title: `Review ${rule.name}`,
      updatedAt: rule.updatedAt.toISOString(),
    });
  }

  for (const account of results.accounts ?? []) {
    if (account.mailEnabled) items.push(...projectReconnect("mail", "Mail", account));
  }
  return items;
}
