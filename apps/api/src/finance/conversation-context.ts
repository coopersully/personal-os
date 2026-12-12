import {
  type Database,
  financeAccounts,
  financeBudgetStartPreviews,
  financeBudgetVersions,
  financeContextualQuestions,
  financeReviewBatchCorrections,
  financeReviewBatchRuns,
  financeReviewCases,
  financeTransactions,
} from "@personal-os/database";
import {
  type FinanceConversationSendInput,
  financeConversationRecordReferenceSchema,
  type WorkspaceChatRecordRef,
} from "@personal-os/domain";
import { and, eq } from "drizzle-orm";
import { AppError } from "../errors.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export async function validateFinanceChannelLinks(
  tx: Transaction,
  userId: string,
  refs: WorkspaceChatRecordRef[],
) {
  const parsed = financeConversationRecordReferenceSchema.array().safeParse(refs);
  if (!parsed.success) throw new AppError("invalid_request", "Invalid Finance record link.");
  await validateFinanceContext(tx, userId, { caseId: null, recordRefs: parsed.data });
}

export async function validateFinanceContext(
  tx: Transaction,
  userId: string,
  input: Pick<FinanceConversationSendInput, "recordRefs" | "caseId">,
) {
  if (input.caseId) {
    const [owned] = await tx
      .select({ id: financeReviewCases.id })
      .from(financeReviewCases)
      .where(and(eq(financeReviewCases.userId, userId), eq(financeReviewCases.id, input.caseId)))
      .for("share");
    if (!owned) throw new AppError("not_found", "The Finance case was not found.");
  }
  for (const ref of input.recordRefs) {
    if (ref.kind === "budget_plan") {
      const [version] = await tx
        .select({ id: financeBudgetVersions.id })
        .from(financeBudgetVersions)
        .where(
          and(
            eq(financeBudgetVersions.userId, userId),
            eq(financeBudgetVersions.planId, ref.id),
            eq(financeBudgetVersions.id, ref.budgetVersionId),
          ),
        )
        .for("share");
      if (!version)
        throw new AppError("not_found", "A referenced Finance budget version was not found.");
      continue;
    }
    const table =
      ref.kind === "transaction"
        ? financeTransactions
        : ref.kind === "account"
          ? financeAccounts
          : ref.kind === "review_case"
            ? financeReviewCases
            : ref.kind === "review_batch"
              ? financeReviewBatchRuns
              : ref.kind === "budget_start_preview"
                ? financeBudgetStartPreviews
                : ref.kind === "review_batch_undo"
                  ? financeReviewBatchCorrections
                  : financeContextualQuestions;
    const [owned] = await tx
      .select({ id: table.id })
      .from(table)
      .where(and(eq(table.userId, userId), eq(table.id, ref.id)))
      .for("share");
    if (!owned) throw new AppError("not_found", "A referenced Finance record was not found.");
  }
}
