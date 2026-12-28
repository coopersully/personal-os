import type { FinanceCategory, FinanceTransaction } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { categoryLabel } from "./category-presentation";
import { useFinance } from "./data";
import {
  confirmedRejection,
  describeTally,
  financeWriteFailure,
  rejectionReason,
  revisionConflict,
  revokedAccess,
  tallyCategorizations,
} from "./mutations";

/** The server accepts at most this many decisions in one categorization. */
export const selectionLimit = 100;

const count = (total: number) => `${total} ${total === 1 ? "transaction" : "transactions"}`;

/**
 * Applies one category to the displayed records, each guarded by the revision that was on
 * screen. Every submission ends in `onSettled`, because even a lost response may have changed
 * records: the caller reloads before anything can be selected again.
 */
export function useBulkCategorize(onSettled: () => void) {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);

  async function apply(category: FinanceCategory, records: readonly FinanceTransaction[]) {
    if (!owner || busy.current || !records.length || records.length > selectionLimit) return;
    busy.current = true;
    setPending(true);
    const id = actionToast(`Categorizing ${count(records.length)}…`).loading();
    const name = categoryLabel(category.name);
    try {
      const response = await api.applyFinanceCategorizations({
        decisions: records.map((item) => ({
          transactionId: item.id,
          expectedEditRevision: item.editRevision,
          expectedTransactionUpdatedAt: item.updatedAt,
          categoryId: category.id,
          confidence: 1,
          learnMerchant: "never" as const,
          rationale: "Categorized by the user in Transactions.",
        })),
      });
      if (active.current !== owner) return void dismissToast(id);
      if (!Array.isArray(response) && response.status !== "applied") {
        actionToast(
          response.status === "needs_input"
            ? "More input is needed. No categories were changed."
            : "Submitted for review. No categories were changed.",
        ).info({ id });
        return;
      }
      const tally = tallyCategorizations(
        records.map((item) => item.id),
        Array.isArray(response) ? response : response.result,
      );
      if (tally.applied === records.length)
        actionToast(`${count(tally.applied)} categorized as ${name}`).success({ id });
      else {
        const message = `${tally.applied} of ${records.length} categorized as ${name}: ${describeTally(tally)}.`;
        // Sent to review is an outcome, not a fault; anything else needs a second look.
        if (tally.changed || tally.failed || tally.unconfirmed) actionToast(message).error({ id });
        else actionToast(message).info({ id });
      }
    } catch (error) {
      if (active.current !== owner) return void dismissToast(id);
      const failure = financeWriteFailure(error);
      actionToast(
        failure === "revoked"
          ? revokedAccess
          : failure === "conflict" && revisionConflict(error)
            ? "Some of these transactions changed since they were shown. Nothing was changed; check the reloaded transactions."
            : confirmedRejection(error)
              ? `Couldn’t categorize these transactions. Nothing was changed.${failure === "conflict" ? rejectionReason(error) : ""}`
              : "Couldn’t confirm the categories were saved. Check the reloaded transactions before trying again.",
      ).error({ id });
    } finally {
      busy.current = false;
      if (active.current === owner) {
        setPending(false);
        // The caller rereads Finances. Their reviews also wait in the decisions and Today's count.
        for (const root of ["decisions", "today"])
          void client.invalidateQueries({ queryKey: [root, owner] });
        onSettled();
      }
    }
  }
  return { pending, apply };
}
