import {
  answerFinanceDecision,
  type FinanceDecision,
  groupFinanceDecisions,
  undoFinanceDecision,
} from "@personal-os/api-client/decisions";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { UndoOutcome } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { radius, spacing, useTheme } from "../../theme";
import { categoryIcon, categoryLabel } from "../finances/category-presentation";
import type { useFinance } from "../finances/data";
import { formatLocalDate, formatMoney } from "../finances/presentation";
import { ThingPicture } from "./decision-pictures";
import type { DecisionResult, DecisionSide, StackDecision } from "./decision-stack";
import { FinanceChoiceEditor } from "./finance-choice-editor";

type Api = ReturnType<typeof useFinance>["api"];
/** `included` is exactly what one answer applies to; anything unchecked stays waiting. */
export type FinanceCard = StackDecision & {
  reviews: FinanceDecision[];
  included: FinanceDecision[];
};

/** Every record the answer would change, each of which can be left out. */
export function BatchRows({
  reviews,
  included,
  onToggle,
}: {
  reviews: FinanceDecision[];
  included: FinanceDecision[];
  onToggle: (id: string) => void;
}) {
  const t = useTheme();
  return (
    <View>
      {reviews.map((review) => {
        const tx = review.transaction;
        const checked = included.includes(review);
        const last = checked && included.length === 1;
        return (
          <Pressable
            key={review.id}
            accessibilityRole="checkbox"
            accessibilityLabel={`Include ${tx.date}, ${formatMoney(tx.amount, tx.currencyCode)}`}
            accessibilityState={{ checked, disabled: last }}
            disabled={last}
            onPress={() => onToggle(review.id)}
            style={{
              minHeight: 44,
              flexDirection: "row",
              alignItems: "center",
              gap: spacing.sm,
            }}
          >
            <View
              style={{
                width: 20,
                height: 20,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: radius.control,
                borderWidth: 1.5,
                borderColor: checked ? t.finances : t.secondary,
                backgroundColor: checked ? t.finances : "transparent",
              }}
            >
              {checked && <Icon name="save" color={t.white} size={12} />}
            </View>
            <Text style={{ flex: 1, color: checked ? t.ink : t.secondary }}>{tx.date}</Text>
            <Text style={{ color: checked ? t.ink : t.secondary }}>
              {formatMoney(tx.amount, tx.currencyCode)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Finance's category choices as stack cards, with one card for records one answer can settle. */
export function useFinanceCards({
  owner,
  reviews,
  refresh,
}: {
  owner: string | undefined;
  reviews: readonly FinanceDecision[];
  refresh: () => Promise<void>;
}): FinanceCard[] {
  const t = useTheme();
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set());
  const toggle = (id: string) =>
    setExcluded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return groupFinanceDecisions(reviews).map((group): FinanceCard => {
    const review = group[0] as FinanceDecision;
    const tx = review.transaction;
    const kept = group.filter((row) => !excluded.has(row.id));
    // Records left out of an answered batch come back together as a fresh question.
    const included = kept.length ? kept : group;
    const total = included.reduce((sum, row) => sum + Math.round(row.transaction.amount * 100), 0);
    const batch = group.length > 1;
    return {
      key: JSON.stringify([
        owner,
        ...group.map((row) => ["finances", row.id, row.revision, row.transaction.revision]),
      ]),
      workspace: "finances",
      question: batch
        ? `File ${included.length} ${included.length === 1 ? "charge" : "charges"} under ${categoryLabel(review.category)}?`
        : `File this under ${categoryLabel(review.category)}?`,
      detail: `${tx.merchant} · ${formatMoney(total / 100, tx.currencyCode)}`,
      reason: review.proposal.type === "classify_transaction" ? review.proposal.meaning : undefined,
      picture: (
        <ThingPicture
          icon={categoryIcon(review.category)}
          workspace="finances"
          title={tx.merchant}
          sub={batch ? tx.accountName : `${tx.accountName} · ${formatLocalDate(tx.date)}`}
          value={formatMoney(total / 100, tx.currencyCode)}
        />
      ),
      more: batch ? "See the charges" : "Choose another category",
      body: (
        <View style={{ gap: 4 }}>
          <Text style={{ color: t.secondary }}>
            {batch ? tx.accountName : `${tx.accountName} · ${tx.date}`}
          </Text>
          {batch ? (
            <BatchRows reviews={group} included={included} onToggle={toggle} />
          ) : (
            <>
              {review.note && <Text style={{ color: t.secondary }}>Your note · {review.note}</Text>}
              <FinanceChoiceEditor review={review} refresh={refresh} />
            </>
          )}
        </View>
      ),
      yesLabel: included.length > 1 ? `File all ${included.length}` : "File it",
      noLabel: "Leave as is",
      reviews: group,
      included,
    };
  });
}

/**
 * Answers every included record on its own revision, one at a time. Records that changed or
 * couldn't be confirmed stay in the stack, and Undo is offered only when all of them can be undone.
 */
export async function decideFinanceCard(
  { included }: Pick<FinanceCard, "included">,
  side: DecisionSide,
  { api, current, refresh }: { api: Api; current: () => boolean; refresh: () => Promise<void> },
): Promise<DecisionResult> {
  const saved: { id: string; undoRevision?: string }[] = [];
  let missed: "stale" | "unconfirmed" | undefined;
  for (const review of included) {
    const { outcome, undoRevision } = await answerFinanceDecision(
      api,
      review,
      side === "yes" ? "accept" : "decline",
    );
    if (!current()) return { outcome: "abandoned" };
    if (outcome === "applied")
      saved.push({ id: review.id, ...(undoRevision ? { undoRevision } : {}) });
    else missed ??= outcome;
  }
  if (missed) {
    // What is left of it comes back as a question of its own.
    await refresh();
    if (!current()) return { outcome: "abandoned" };
    return saved.length
      ? { outcome: "partial", title: `${saved.length} of ${included.length} saved` }
      : { outcome: missed };
  }
  void refresh();
  const undoable = saved.flatMap(({ id, undoRevision }) =>
    undoRevision ? [{ id, undoRevision }] : [],
  );
  const many = included.length > 1;
  return {
    outcome: "applied",
    title:
      side === "yes"
        ? many
          ? `${included.length} charges filed under ${categoryLabel(included[0]?.category)}`
          : `Filed under ${categoryLabel(included[0]?.category)}`
        : many
          ? `${included.length} charges left as they were`
          : "Left as it was",
    undo:
      undoable.length === included.length
        ? async () => {
            const outcomes: UndoOutcome[] = [];
            for (const { id, undoRevision } of undoable)
              outcomes.push(await undoFinanceDecision(api, id, undoRevision));
            if (current()) await refresh();
            const missed = outcomes.find((outcome) => outcome !== "undone");
            // "Changed" and "refused" both say that nothing was undone, which a mix cannot claim.
            return missed && outcomes.includes("undone") ? "failed" : (missed ?? "undone");
          }
        : undefined,
  };
}
