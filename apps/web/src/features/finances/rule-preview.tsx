import type { FinanceTransaction } from "@personal-os/domain";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api.js";

export function useRulePreview(
  enabled: boolean,
  transaction: FinanceTransaction | null | undefined,
  category: string | undefined,
) {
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
  const data = enabled && preview.isSuccess && !preview.isFetching ? preview.data : undefined;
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
  return { summary, revision: data?.revision, required: enabled && !data };
}
