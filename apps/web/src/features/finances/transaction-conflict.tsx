import { ApiClientError } from "@personal-os/api-client";
import type { FinanceCategory, FinanceTransaction } from "@personal-os/domain";
import { skipToken, useQuery } from "@tanstack/react-query";
import { api } from "@/api";
import { QueryFeedback } from "@/components/async-state";
import { RecoveryRequest } from "@/components/recovery-request";
import { Button } from "@/components/ui/button";
import { Item, ItemContent, ItemGroup, ItemTitle } from "@/components/ui/item";
import { financeTransactionCategoryLabel } from "./transaction-category";

export function splitDescription(
  part: { amount: number; categoryId: string; treatment: string },
  categories: FinanceCategory[],
) {
  const category = categories.find((item) => item.id === part.categoryId)?.name;
  return [
    category ?? "Category unavailable",
    part.amount.toFixed(2),
    part.treatment === "personal" ? "Mine" : "Reimbursable",
  ].join(" · ");
}

/** Reread independently of paginated lists and any in-flight detail request. The
 * revision belongs to the displayed comparison until a person chooses it. */
export function useTransactionConflict(
  transaction: FinanceTransaction | undefined,
  mutation: {
    error: unknown;
    feedback: { toastId?: string | undefined } | null;
    reset: () => void;
  },
  categories: FinanceCategory[],
  draft: string,
  review: (latest: FinanceTransaction, keepDraft: boolean) => void,
) {
  const conflict = mutation.error instanceof ApiClientError && mutation.error.status === 409;
  const toastId = mutation.feedback?.toastId;
  const query = useQuery({
    queryKey: ["finance-transaction-comparison", transaction?.id, toastId],
    enabled: conflict && !!transaction,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: !transaction
      ? skipToken
      : async () => {
          const result = await api.getFinanceTransaction(transaction.id);
          const latest = result.data;
          if (
            result.outcome === "failed" ||
            latest?.id !== transaction.id ||
            !latest.editRevision ||
            !latest.updatedAt
          )
            throw new Error("Transaction revision unavailable.");
          return latest;
        },
  });
  if (!transaction || !conflict) return { blocked: false, comparison: null };
  if (!query.isSuccess || query.isFetching)
    return {
      blocked: true,
      comparison: (
        <>
          <QueryFeedback query={query} title="Couldn’t load the latest transaction." toastOnly />
          <Button
            type="button"
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            Reload transaction
          </Button>
        </>
      ),
    };
  const latest = query.data;
  // Reimbursement and rule guards can also return 409 without a different record.
  if (
    latest.editRevision === transaction.editRevision &&
    latest.updatedAt === transaction.updatedAt
  )
    return { blocked: false, comparison: null };
  const parts = (latest.allocations ?? [])
    .filter((part) => part.state === "active")
    .sort((left, right) => left.allocationOrder - right.allocationOrder);
  const choose = (keepDraft: boolean) => {
    review(latest, keepDraft);
    mutation.reset();
  };
  return {
    blocked: true,
    comparison: (
      <RecoveryRequest
        open
        toastId={toastId}
        title="Review transaction changes"
        description="Keep your draft to edit it before saving again, or discard it and use the saved values."
        actions={
          <>
            <Button type="button" variant="secondary" onClick={() => choose(true)}>
              Keep my edits on this version
            </Button>
            <Button type="button" onClick={() => choose(false)}>
              Use saved values
            </Button>
          </>
        }
      >
        <ItemGroup>
          <Item variant="muted">
            <ItemContent className="wrap-anywhere">
              <ItemTitle>Latest saved transaction</ItemTitle>
              <p>
                {latest.merchant} · {latest.date} · {latest.amount.toFixed(2)} {latest.currencyCode}
              </p>
              {parts.length ? (
                parts.map((part) => <p key={part.id}>{splitDescription(part, categories)}</p>)
              ) : (
                <p>{financeTransactionCategoryLabel(latest, categories, "ready")}</p>
              )}
              <p className="whitespace-pre-wrap">Saved note · {latest.notes || "None"}</p>
            </ItemContent>
          </Item>
          <Item variant="muted">
            <ItemContent>
              <ItemTitle>Your draft</ItemTitle>
              <p className="whitespace-pre-wrap wrap-anywhere">{draft}</p>
            </ItemContent>
          </Item>
        </ItemGroup>
      </RecoveryRequest>
    ),
  };
}
