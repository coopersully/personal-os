import type { FinanceCategory, FinanceTransaction } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { CurrencyInput } from "@/components/currency-input";
import { TrashIcon } from "@/components/icons";
import {
  ResponsiveDialog as Dialog,
  ResponsiveDialogContent as DialogContent,
  ResponsiveDialogDescription as DialogDescription,
  ResponsiveDialogFooter as DialogFooter,
  ResponsiveDialogHeader as DialogHeader,
  ResponsiveDialogTitle as DialogTitle,
  ResponsiveDialogBody,
} from "@/components/responsive-dialog";
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/settings-field";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { api } from "../../api.js";
import { MutationFeedback } from "../../components/mutation-feedback.js";
import { useFeedbackMutation } from "../../lib/use-feedback-mutation.js";
import { formatAccountMoney } from "./format.js";
import { useRulePreview } from "./rule-preview.js";
import { splitDescription, useTransactionConflict } from "./transaction-conflict.js";

type Row = {
  amount: string;
  categoryId: string;
  id: string;
  rationale: string;
  treatment: "personal" | "reimbursable";
};

export function TransactionBreakdownDialog({
  categories,
  onOpenChange,
  open,
  transaction,
}: {
  categories: FinanceCategory[];
  onOpenChange: (open: boolean) => void;
  open: boolean;
  transaction: FinanceTransaction | null;
}) {
  if (!open || !transaction) return null;
  return (
    <BreakdownEditor
      key={transaction.id}
      categories={categories}
      initial={transaction}
      onOpenChange={onOpenChange}
    />
  );
}

function initialRows(transaction: FinanceTransaction, categories: FinanceCategory[]): Row[] {
  const firstCategory = transaction.categoryId ?? categories[0]?.id ?? "";
  const saved = (transaction.allocations ?? [])
    .filter((allocation) => allocation.state === "active")
    .sort((left, right) => left.allocationOrder - right.allocationOrder);
  return saved.length
    ? saved.map((allocation) => ({
        amount: allocation.amount.toFixed(2),
        categoryId: allocation.categoryId,
        id: allocation.id,
        rationale: allocation.rationale?.trim()
          ? allocation.rationale
          : "User-entered transaction breakdown.",
        treatment: allocation.treatment,
      }))
    : [
        {
          amount: transaction.amount.toFixed(2),
          categoryId: firstCategory,
          id: crypto.randomUUID(),
          rationale: "User-entered transaction breakdown.",
          treatment: "personal",
        },
        {
          amount: "",
          categoryId: firstCategory,
          id: crypto.randomUUID(),
          rationale: "User-entered transaction breakdown.",
          treatment: "reimbursable",
        },
      ];
}

function BreakdownEditor({
  categories,
  initial,
  onOpenChange,
}: {
  categories: FinanceCategory[];
  initial: FinanceTransaction;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [transaction, setTransaction] = useState(initial);
  const [rows, setRows] = useState(() => initialRows(initial, categories));
  const [futureRule, setFutureRule] = useState(false);
  const expectedCents = Math.round(transaction.amount * 100);
  const allocatedCents = rows.reduce(
    (sum, row) => sum + Math.round((Number(row.amount) || 0) * 100),
    0,
  );
  const remainingCents = expectedCents - allocatedCents;
  const activeRows = rows.filter((row) => Number(row.amount) > 0);
  const duplicate =
    new Set(activeRows.map((row) => `${row.categoryId}:${row.treatment}`)).size !==
    activeRows.length;
  const valid =
    rows.every(
      (row) =>
        row.amount === "" ||
        (/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(row.amount) &&
          Number.isFinite(Number(row.amount))),
    ) &&
    !transaction.pending &&
    remainingCents === 0 &&
    activeRows.length > 0 &&
    activeRows.every((row) => row.categoryId) &&
    !duplicate;
  const rulePreview = useRulePreview(
    futureRule && activeRows.length === 1,
    transaction,
    categories.find((item) => item.id === activeRows[0]?.categoryId)?.name,
  );
  const mutation = useFeedbackMutation({
    feedback: {
      action: "save this transaction breakdown",
      pending: "Saving breakdown…",
      form: true,
    },
    mutationFn: async () => {
      return api.setFinanceTransactionBreakdown(transaction.id, {
        allocations: activeRows.map((row) => ({
          amount: Number(row.amount),
          categoryId: row.categoryId,
          rationale: row.rationale,
          treatment: row.treatment,
        })),
        expectedEditRevision: transaction.editRevision,
        expectedTransactionUpdatedAt: transaction.updatedAt,
        futureRule:
          futureRule && activeRows.length === 1
            ? {
                categoryId: activeRows[0]?.categoryId ?? "",
                rulePreviewRevision: rulePreview.revision,
                rationale:
                  "Use this category for future single-category purchases from this merchant.",
              }
            : null,
        rationale: "User-entered transaction breakdown.",
      });
    },
    onError: rulePreview.onConflict,
    resultFeedback: (outcome) => {
      if ("status" in outcome && outcome.status !== "applied")
        return {
          resolved: false,
          message:
            outcome.status === "pending_review"
              ? "Submitted for review. The splits have not been applied."
              : "More information is needed before applying the splits.",
        };
      return { resolved: true, message: "Breakdown saved" };
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["finance-transaction", transaction.id] }),
        queryClient.invalidateQueries({ queryKey: ["finance-transactions"] }),
        queryClient.invalidateQueries({ queryKey: ["finance-reimbursements"] }),
        queryClient.invalidateQueries({ queryKey: ["finance-status"] }),
      ]);
      onOpenChange(false);
    },
  });
  const remaining = useMemo(
    () => formatAccountMoney(Math.abs(remainingCents) / 100, transaction.currencyCode),
    [remainingCents, transaction.currencyCode],
  );
  const { blocked, comparison } = useTransactionConflict(
    transaction,
    mutation,
    categories,
    activeRows
      .map((row) => splitDescription({ ...row, amount: Number(row.amount) }, categories))
      .join("\n"),
    (latest, keepDraft) => {
      setTransaction(latest);
      if (!keepDraft) {
        setRows(initialRows(latest, categories));
        setFutureRule(false);
      }
    },
  );
  return (
    <Dialog onOpenChange={onOpenChange} open>
      <DialogContent data-finance-dialog data-finance-size="wide">
        <DialogHeader>
          <DialogTitle>Split {transaction.merchant}</DialogTitle>
          <DialogDescription>
            Assign every cent once. Mark only the portion someone should repay as reimbursable.
          </DialogDescription>
        </DialogHeader>
        <ResponsiveDialogBody>
          <div className="grid min-w-0 gap-4">
            {rows.map((row, index) => (
              <FieldSet className="min-w-0 rounded-lg bg-card p-4" key={row.id}>
                <div className="flex items-center justify-between gap-2">
                  <FieldLegend className="mb-0">Allocation {index + 1}</FieldLegend>
                  <Button
                    aria-label={`Remove allocation ${index + 1}`}
                    disabled={rows.length === 1}
                    onClick={() =>
                      setRows((current) => current.filter((_, itemIndex) => itemIndex !== index))
                    }
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                  >
                    <TrashIcon />
                  </Button>
                </div>
                <FieldGroup className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field className="min-w-0">
                    <FieldLabel htmlFor={`breakdown-category-${index}`}>Category</FieldLabel>
                    <NativeSelect
                      id={`breakdown-category-${index}`}
                      onChange={(event) =>
                        setRows((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, categoryId: event.target.value }
                              : item,
                          ),
                        )
                      }
                      value={row.categoryId}
                    >
                      {categories.map((category) => (
                        <NativeSelectOption key={category.id} value={category.id}>
                          {category.name}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field className="min-w-0">
                    <FieldLabel htmlFor={`breakdown-amount-${index}`}>Amount</FieldLabel>
                    <CurrencyInput
                      id={`breakdown-amount-${index}`}
                      currencyCode={transaction.currencyCode}
                      inputMode="decimal"
                      onValueChange={(value) =>
                        setRows((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index ? { ...item, amount: value } : item,
                          ),
                        )
                      }
                      value={row.amount}
                    />
                  </Field>
                  <Field className="min-w-0">
                    <FieldLabel htmlFor={`breakdown-treatment-${index}`}>Treatment</FieldLabel>
                    <NativeSelect
                      id={`breakdown-treatment-${index}`}
                      onChange={(event) =>
                        setRows((current) =>
                          current.map((item, itemIndex) =>
                            itemIndex === index
                              ? { ...item, treatment: event.target.value as Row["treatment"] }
                              : item,
                          ),
                        )
                      }
                      value={row.treatment}
                    >
                      <NativeSelectOption value="personal">Mine</NativeSelectOption>
                      <NativeSelectOption value="reimbursable">Reimbursable</NativeSelectOption>
                    </NativeSelect>
                  </Field>
                </FieldGroup>
              </FieldSet>
            ))}
            <Button
              onClick={() =>
                setRows((current) => [
                  ...current,
                  {
                    amount: "",
                    categoryId: categories[0]?.id ?? "",
                    id: crypto.randomUUID(),
                    rationale: "User-entered transaction breakdown.",
                    treatment: "personal",
                  },
                ])
              }
              size="sm"
              type="button"
              variant="outline"
            >
              Add split
            </Button>
            <Alert variant={remainingCents === 0 && !duplicate ? "default" : "destructive"}>
              <AlertTitle>
                {remainingCents === 0
                  ? "Every cent assigned"
                  : remainingCents > 0
                    ? `${remaining} left to assign`
                    : `${remaining} over-assigned`}
              </AlertTitle>
              <AlertDescription>
                {duplicate
                  ? "Combine rows that use the same category and treatment."
                  : activeRows.some((row) => row.treatment === "reimbursable")
                    ? "Reimbursable portions stay out of personal spending and remain visible until matched."
                    : "The personal total will update immediately after this saves."}
              </AlertDescription>
            </Alert>
            <label
              className="flex items-center justify-between gap-4 rounded-md border p-3 text-sm"
              htmlFor="finance-breakdown-future-rule"
            >
              <span>
                <strong className="block">Use for future purchases</strong>
                <span className="text-muted-foreground">
                  Available only for a single-category breakdown. Off by default.
                </span>
              </span>
              <Switch
                checked={futureRule}
                disabled={activeRows.length !== 1}
                id="finance-breakdown-future-rule"
                onCheckedChange={setFutureRule}
              />
            </label>
            {rulePreview.summary}
            {comparison}
            {mutation.error ? <MutationFeedback feedback={mutation.feedback} /> : null}
          </div>
        </ResponsiveDialogBody>
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)} type="button" variant="outline">
            Cancel
          </Button>
          <Button
            disabled={blocked || !valid || mutation.isPending || rulePreview.required}
            onClick={() => mutation.mutate()}
          >
            {mutation.isPending ? "Saving…" : "Save breakdown"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
