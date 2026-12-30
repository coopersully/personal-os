import type { FinanceReviewCase, FinanceTransaction } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { EntityPicker } from "../../components/forms/entity-picker";
import { Action, Actions } from "../../components/forms/form-rows";
import { Icon } from "../../components/icons";
import { spacing, useTheme } from "../../theme";
import { useCategoryIcon } from "./category-look";
import { categoryLabel, transactionCategory } from "./category-presentation";
import { useFinance, useFinanceRead, useRefreshTransactions } from "./data";
import { confirmChoice } from "./goal-confirm";
import {
  appliedTransaction,
  financeWriteFailure,
  rejectionReason,
  revisionConflict,
  revokedAccess,
} from "./mutations";
import { activeAllocations } from "./splits";
import { FinanceRow, ReadState } from "./ui";

/** Attention belongs to the editable field, and clears only on a confirmed server receipt. */
export function TransactionCategory({
  item,
  review,
}: {
  item: FinanceTransaction;
  review?: FinanceReviewCase;
}) {
  const categoryIcon = useCategoryIcon();
  const t = useTheme();
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const refresh = useRefreshTransactions();
  const [choosing, setChoosing] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const active = useRef(owner);
  useEffect(() => {
    active.current = owner;
    return () => {
      active.current = undefined;
    };
  }, [owner]);
  const categories = useFinanceRead(["categories"], (api) => api.getFinanceCategories(), choosing);
  const needsInput = !item.category || !!review;
  const suggested = item.category ?? review?.suggestedCategory?.name;
  const parts = activeAllocations(item).length;
  const split = parts > 1;
  const category = transactionCategory(item);
  const splitLabel = `Split in ${parts} parts`;
  const splitCategory = split && category && category !== "Split" ? category : undefined;
  // Approving a split under review keeps its parts; only a chosen category replaces them.
  const canApprove =
    !!review &&
    (split || !!(item.categoryId ?? review.suggestedCategory?.id)) &&
    item.direction !== "transfer" &&
    review.reason !== "possible_transfer";
  // Moving money between the person's own accounts has no category to choose.
  const canConfirmTransfer = review?.reason === "possible_transfer" && !split;
  async function save(categoryId?: string, transfer = false) {
    if (!owner || busy.current) return;
    const category = categories.data?.find((entry) => entry.id === categoryId);
    if (categoryId && !category) return;
    if (!categoryId && !(transfer ? canConfirmTransfer : canApprove)) return;
    busy.current = true;
    setPending(true);
    const toastId = actionToast(transfer ? "Saving transfer…" : "Saving category…").loading();
    try {
      let saved: FinanceTransaction | null;
      if (review) {
        const result = await api.resolveFinanceReview(review.id, {
          action: transfer ? "confirm_transfer" : categoryId ? "recategorize" : "approve",
          ...(categoryId ? { categoryId } : {}),
          ...(!transfer && review.reason === "possible_transfer" && item.direction !== "transfer"
            ? { nonTransferDirection: item.direction }
            : {}),
          expectedEditRevision: item.editRevision,
          expectedTransactionUpdatedAt: item.updatedAt,
          learnMerchant: "never",
          rationale: null,
        });
        saved = "applied" in result && result.applied ? result.transaction : null;
      } else {
        if (!category) return;
        saved = appliedTransaction<FinanceTransaction>(
          await api.updateFinanceTransaction(item.id, {
            category: category.name,
            expectedEditRevision: item.editRevision,
            expectedTransactionUpdatedAt: item.updatedAt,
          }),
        );
      }
      if (active.current !== owner) {
        dismissToast(toastId);
        return;
      }
      if (saved) {
        client.setQueryData(["finances", owner, "transaction", item.id], { data: saved });
        if (review)
          client.setQueryData<FinanceReviewCase[]>(
            ["finances", owner, "reviews", item.id],
            (rows) => rows?.filter((entry) => entry.id !== review.id),
          );
        // Even a single category write can settle a deferred review outside this screen.
        actionToast(
          transfer
            ? "Marked as a transfer"
            : split && !categoryId
              ? "Splits approved"
              : "Category updated",
        ).success({ id: toastId });
      } else actionToast("Still needs review").info({ id: toastId });
      void refresh();
    } catch (error) {
      if (active.current !== owner) return void dismissToast(toastId);
      const failure = financeWriteFailure(error);
      actionToast(transfer ? "Couldn’t save transfer" : "Couldn’t save category").error({
        id: toastId,
        description:
          failure === "unknown"
            ? "Couldn’t confirm the change. Refreshing the transaction before you try again."
            : failure === "revoked"
              ? revokedAccess
              : failure === "conflict" && revisionConflict(error)
                ? "This transaction changed since it was shown. Nothing was changed; showing the latest version."
                : failure === "gone"
                  ? review
                    ? "This review was already resolved or is no longer open. Nothing was changed."
                    : "This transaction is no longer available. Nothing was changed."
                  : // Any other refusal, including another guard's conflict such as reimbursement
                    // evidence, keeps the server's reason: a reread alone cannot resolve it.
                    `Nothing was changed.${rejectionReason(error as Error)}`,
      });
      // Whatever the cause, what is on screen may be out of date. After an unknown outcome the
      // control stays locked until the transaction is read again, so a second tap cannot send a
      // duplicate decision for a review that may already be resolved.
      const reread = refresh();
      if (failure === "unknown") await reread.catch(() => undefined);
    } finally {
      busy.current = false;
      if (active.current === owner) setPending(false);
    }
  }
  const color = needsInput ? t.warning : t.ink;
  // Split across categories and not awaiting review: the parts are the categorization.
  if (parts > 1 && !review)
    return (
      <FinanceRow
        centered
        title="Category"
        value={splitLabel}
        subtitle={splitCategory}
        icon="categoryLayers"
        accessibilityHint="Edit splits"
        onPress={
          item.pending
            ? undefined
            : () =>
                router.push({
                  pathname: "/finance-transaction-edit",
                  params: { id: item.id, field: "splits" },
                })
        }
      />
    );
  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
        <View style={{ flex: 1 }}>
          <FinanceRow
            centered
            title="Category"
            value={split ? splitLabel : (category ?? categoryLabel(suggested))}
            subtitle={splitCategory}
            icon={split ? "categoryLayers" : categoryIcon(item.category ?? "Uncategorized")}
            valueTone={needsInput ? "attention" : undefined}
            accessibilityHint={
              split
                ? "Needs your input. Approve the splits or replace them with one category."
                : needsInput
                  ? "Needs your input. Choose or approve a category."
                  : "Change category"
            }
            onPress={pending ? undefined : () => setChoosing(true)}
          />
        </View>
        {canApprove && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={split ? "Approve splits" : "Approve category"}
            disabled={pending}
            onPress={() => void save()}
            style={{
              minWidth: 44,
              minHeight: 44,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <Icon name="save" color={color} size={24} />
          </Pressable>
        )}
      </View>
      {canConfirmTransfer && (
        <Actions inset={false}>
          <Action
            label="It’s a transfer"
            disabled={pending}
            onPress={() => void save(undefined, true)}
          />
        </Actions>
      )}
      {choosing && (
        <ReadState query={categories}>
          <EntityPicker
            title="Categories"
            icon="grid"
            value={item.categoryId ?? null}
            options={(categories.data ?? []).map((entry) => ({
              label: categoryLabel(entry.name),
              icon: categoryIcon(entry.name),
              value: entry.id,
            }))}
            onChange={(value) => {
              if (!value) return;
              if (!split) return void save(value);
              // A review resolved with one category replaces every part; say so first.
              const name = categories.data?.find((entry) => entry.id === value)?.name;
              confirmChoice({
                title: `Replace ${parts} parts?`,
                message: `Choosing ${categoryLabel(name)} puts the whole transaction in that category and removes its ${parts} parts.`,
                cancel: "Keep splits",
                accept: "Replace parts",
                destructive: true,
                onAccept: () => void save(value),
              });
            }}
            onClose={() => setChoosing(false)}
          />
        </ReadState>
      )}
    </>
  );
}
