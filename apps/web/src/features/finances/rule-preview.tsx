import { ApiClientError } from "@personal-os/api-client";
import type { FinanceTransaction } from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api.js";

export function useRulePreview(
  enabled: boolean,
  transaction: FinanceTransaction | null | undefined,
  category: string | undefined,
) {
  const client = useQueryClient();
  const merchant = transaction?.rawMerchant ?? transaction?.merchant;
  const preview = useQuery({
    queryKey: ["finance-rule-preview", transaction?.id, merchant, category],
    enabled: enabled && !!merchant && !!category,
    queryFn: () =>
      api.previewFinanceRule({
        operation: "create",
        merchant: merchant ?? "",
        category: category ?? "",
      }),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  // A new match or a changed merchant rule can invalidate the preview even when
  // the transaction revision is identical. Keep Save pending through the reread.
  const onConflict = (error: unknown) => {
    if (transaction && enabled && error instanceof ApiClientError && error.status === 409)
      return client.invalidateQueries({ queryKey: ["finance-rule-preview", transaction.id] });
  };
  const data =
    enabled && preview.isSuccess && preview.fetchStatus === "idle" && preview.data?.revision
      ? preview.data
      : undefined;
  const summary = !enabled ? null : data ? (
    <div className="space-y-1 text-sm">
      <p>
        {data.prior
          ? `Replace ${data.prior.category} with ${data.category}`
          : `Use ${data.category}`}{" "}
        for future purchases matching “{data.merchant}”.
      </p>
      <p>
        {data.matches} past matches · {data.conflicts} different categories. Past purchases stay
        unchanged.
      </p>
      <p>{data.undo}</p>
    </div>
  ) : preview.isError ? (
    <p>Turn off the rule to save just this purchase.</p>
  ) : null;
  return { onConflict, summary, revision: data?.revision, required: enabled && !data };
}
