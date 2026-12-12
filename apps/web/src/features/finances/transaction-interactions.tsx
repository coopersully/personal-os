import type { FinanceCategory, FinanceTransaction } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactElement, useRef, useState } from "react";
import { api } from "@/api";
import { ActionButton } from "@/components/action-button";
import { FeedbackForm } from "@/components/feedback-form";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Field, FieldLabel } from "@/components/settings-field";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useFeedbackMutation } from "@/lib/use-feedback-mutation";
import { useTransactionConflict } from "./transaction-conflict";

export function TransactionContextMenu({
  transaction,
  children,
  onSplit,
  onContext,
  onCategorize,
}: {
  transaction: FinanceTransaction;
  children: ReactElement;
  onSplit: () => void;
  onContext: () => void;
  onCategorize: () => void;
}) {
  const opening = useRef(false);
  const select = (action: () => void) => {
    opening.current = true;
    action();
  };
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent
        onCloseAutoFocus={(event) => {
          if (opening.current) event.preventDefault();
          opening.current = false;
        }}
      >
        <ContextMenuItem onSelect={() => select(onSplit)}>Split purchase</ContextMenuItem>
        <ContextMenuItem onSelect={() => select(onContext)}>
          {transaction.notes ? "Edit context" : "Add context"}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => select(onCategorize)}>
          {transaction.category || transaction.categoryId ? "Recategorize" : "Categorize"}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

export function TransactionContextEditor({
  transaction: initial,
  categories = [],
  onClose,
}: {
  transaction: FinanceTransaction;
  categories?: FinanceCategory[];
  onClose: () => void;
}) {
  const [transaction, setTransaction] = useState(initial);
  const [notes, setNotes] = useState(transaction.notes ?? "");
  const client = useQueryClient();
  const save = useFeedbackMutation({
    feedback: {
      action: "save transaction context",
      pending: "Saving context…",
      success: "Context updated",
      form: true,
    },
    mutationFn: async () => {
      const result = await api.updateFinanceTransaction(transaction.id, {
        notes: notes.trim() || null,
        expectedEditRevision: transaction.editRevision,
        expectedTransactionUpdatedAt: transaction.updatedAt,
      });
      if ("status" in result && result.status !== "applied")
        throw new Error(
          result.status === "pending_review"
            ? "This change is awaiting review."
            : "This change needs more information.",
        );
      return result;
    },
    onSuccess: async () => {
      await client.invalidateQueries({
        predicate: (query) => String(query.queryKey[0]).startsWith("finance-"),
      });
      onClose();
    },
  });
  const { blocked, comparison } = useTransactionConflict(
    transaction,
    save,
    categories,
    notes.trim() || "Remove note",
    (latest, keepDraft) => {
      setTransaction(latest);
      if (!keepDraft) setNotes(latest.notes ?? "");
    },
  );
  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && onClose()}>
      <ResponsiveDialogContent data-finance-dialog data-finance-size="default">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>
            {transaction.notes ? "Edit context" : "Add context"}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Save a note to explain this transaction.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <FeedbackForm
          feedback={save.feedback}
          onSubmit={(event) => {
            event.preventDefault();
            if (!blocked && !save.isPending) save.mutate();
          }}
        >
          <ResponsiveDialogBody>
            <Field>
              <FieldLabel htmlFor="transaction-context-notes">
                Context for {transaction.merchant}
              </FieldLabel>
              <Textarea
                id="transaction-context-notes"
                name="notes"
                maxLength={4000}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </Field>
            {comparison}
          </ResponsiveDialogBody>
          <ResponsiveDialogFooter>
            <ActionButton type="button" variant="ghost" onClick={onClose}>
              Cancel
            </ActionButton>
            <ActionButton type="submit" disabled={blocked || save.isPending}>
              Save context
            </ActionButton>
          </ResponsiveDialogFooter>
        </FeedbackForm>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

/**
 * Corrects the date of a manually entered transaction. A synced date is provider
 * evidence, so a synced transaction gets no input at all.
 */
export function TransactionDateEditor({
  transaction: initial,
  categories = [],
  onReviewed,
  manual,
  onSaved,
}: {
  transaction: FinanceTransaction;
  categories?: FinanceCategory[];
  onReviewed?: (record: FinanceTransaction) => void;
  manual: boolean;
  /** The transaction this was opened with is stale once its date is saved. */
  onSaved?: () => void;
}) {
  const [transaction, setTransaction] = useState(initial);
  const [date, setDate] = useState(transaction.date);
  const client = useQueryClient();
  // A date change is guarded by the observed revision, but an unknown outcome is never retried.
  const save = useFeedbackMutation({
    feedback: {
      action: "save the transaction date",
      pending: "Saving date…",
      success: "Date updated",
      form: true,
    },
    mutationFn: async () => {
      const result = await api.updateFinanceTransaction(transaction.id, {
        date,
        expectedEditRevision: transaction.editRevision,
        expectedTransactionUpdatedAt: transaction.updatedAt,
      });
      if ("status" in result && result.status !== "applied")
        throw new Error(
          result.status === "pending_review"
            ? "This change is awaiting review."
            : "This change needs more information.",
        );
      return result;
    },
    onSuccess: async () => {
      await client.invalidateQueries({
        predicate: (query) => String(query.queryKey[0]).startsWith("finance-"),
      });
      onSaved?.();
    },
  });
  const { blocked, comparison } = useTransactionConflict(
    transaction,
    save,
    categories,
    date,
    (latest, keepDraft) => {
      setTransaction(latest);
      onReviewed?.(latest);
      if (!keepDraft) setDate(latest.date);
    },
  );
  if (!manual) return null;
  return (
    <FeedbackForm
      feedback={save.feedback}
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (date && date !== transaction.date && !blocked && !save.isPending) save.mutate();
      }}
    >
      <Field>
        <FieldLabel htmlFor="transaction-date">Date</FieldLabel>
        <Input
          id="transaction-date"
          name="date"
          type="date"
          required
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
      </Field>
      <ActionButton
        type="submit"
        variant="outline"
        disabled={blocked || save.isPending || !date || date === transaction.date}
      >
        Save date
      </ActionButton>
      {comparison}
    </FeedbackForm>
  );
}
