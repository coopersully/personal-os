import { type FinanceDecision, readFinanceDecisions } from "@personal-os/api-client/decisions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { useWorkspaceHeader } from "../../components/header-page";
import { useShownInterval } from "../../navigation/shown";
import { useTheme } from "../../theme";
import {
  type DecisionResult,
  type DecisionSide,
  DecisionStack,
  type StackDecision,
} from "../decisions/decision-stack";
import { BatchRows, decideFinanceCard } from "../decisions/finance-cards";
import { FinanceChoiceEditor } from "../decisions/finance-choice-editor";
import { categoryLabel } from "./category-presentation";
import { useFinance } from "./data";
import { monthName, wholeMoney } from "./money-pictures";
import { formatLocalDate, formatMoney } from "./presentation";
import { SheetPage } from "./sheet";
import { type ShopRules, saveShopRules } from "./shop-rules";
import { shopNames } from "./shops";
import { ReadState } from "./ui";

export type ShopQuestion = { shop: string; reviews: FinanceDecision[] };

/**
 * One question for each shop and category. A charge with the person's own note, or one still
 * pending, stands alone.
 */
export function shopQuestions(rows: readonly FinanceDecision[]): ShopQuestion[] {
  const names = shopNames(rows.map((row) => row.transaction.merchant));
  const questions = new Map<string, ShopQuestion>();
  for (const row of rows) {
    const { transaction: tx, proposal } = row;
    const shop = names.get(tx.merchant) ?? tx.merchant;
    const key = JSON.stringify(
      row.note || tx.pending !== false
        ? [row.id]
        : [shop, tx.direction, tx.currencyCode, proposal.categoryId],
    );
    const question = questions.get(key);
    if (question) question.reviews.push(row);
    else questions.set(key, { shop, reviews: [row] });
  }
  // The answer that settles the most comes first.
  return [...questions.values()].sort((a, b) => b.reviews.length - a.reviews.length);
}

const counted = (count: number, one: string) => `${count} ${one}${count === 1 ? "" : "s"}`;

/** What the question is about: "$96 since November", or one charge with its day. */
export function shopEvidence(reviews: readonly FinanceDecision[]) {
  const amounts = reviews.map((row) => Math.round(row.transaction.amount * 100));
  const total = amounts.reduce((sum, cents) => sum + cents, 0) / 100;
  const currency = reviews[0]?.transaction.currencyCode;
  const dates = reviews.map((row) => row.transaction.date).sort();
  const first = dates[0] ?? "";
  return reviews.length === 1
    ? `${formatMoney(total, currency)} on ${formatLocalDate(first)}.`
    : `${wholeMoney(total, currency ?? "USD")} since ${
        first.slice(0, 4) === dates.at(-1)?.slice(0, 4)
          ? monthName(first)
          : `${monthName(first)} ${first.slice(0, 4)}`
      }.`;
}

type ShopCard = StackDecision & {
  shop: string;
  reviews: FinanceDecision[];
  included: FinanceDecision[];
  category: string;
};

/** Old category guesses as a few questions, one for each shop, that also settle what comes next. */
export function TidyUp({ onBack }: { onBack: () => void }) {
  const { api, owner, currentSession: current } = useFinance();
  const client = useQueryClient();
  const t = useTheme();
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(() => new Set());
  const [charges, setCharges] = useState<string | null>(null);
  const [justThese, setJustThese] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const toggled = (set: ReadonlySet<string>, id: string) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  };
  const read = {
    enabled: !!owner,
    refetchInterval: useShownInterval(15_000),
    meta: { scopedReadFeedback: true },
  };
  const waiting = useQuery({
    ...read,
    queryKey: ["decisions", owner, "finances"],
    queryFn: () => readFinanceDecisions(api),
  });
  const deferrals = useQuery({
    ...read,
    queryKey: ["decisions", owner, "deferred"],
    queryFn: () => api.listDecisionDeferrals(),
  });
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["decisions", owner] }),
      client.invalidateQueries({ queryKey: ["today", owner] }),
      client.invalidateQueries({ queryKey: ["finances", owner] }),
    ]);
  };

  const later = new Set(
    deferrals.data?.deferred
      .filter((item) => item.workspace === "finances")
      .map((item) => `${item.id}:${item.revision}`),
  );
  const questions = shopQuestions(
    (waiting.data ?? []).filter((row) => !later.has(`${row.id}:${row.revision}`)),
  );
  const cards = questions.map(({ shop, reviews }): ShopCard => {
    const key = JSON.stringify([
      owner,
      ...reviews.map((row) => [row.id, row.revision, row.transaction.revision]),
    ]);
    const kept = reviews.filter((row) => !excluded.has(row.id));
    const included = kept.length ? kept : reviews;
    const category = categoryLabel(reviews[0]?.category);
    const always = included.length === reviews.length && !justThese.has(key);
    const open = charges === key;
    const only = reviews.length === 1 ? reviews[0] : undefined;
    return {
      key,
      workspace: "finances",
      about: `${shop} · ${counted(reviews.length, "charge")}`,
      question: always
        ? `Always ${category}?`
        : `Use ${category} for ${included.length === 1 ? "this one" : `these ${included.length}`}?`,
      detail: shopEvidence(included),
      reason:
        reviews[0]?.proposal.type === "classify_transaction"
          ? reviews[0].proposal.meaning
          : undefined,
      body: open ? (
        only ? (
          <View style={{ gap: 4 }}>
            {only.note && <Text style={{ color: t.secondary }}>Your note · {only.note}</Text>}
            <FinanceChoiceEditor review={only} refresh={refresh} />
          </View>
        ) : (
          <BatchRows
            reviews={reviews}
            included={included}
            onToggle={(id) => setExcluded((set) => toggled(set, id))}
          />
        )
      ) : undefined,
      yesLabel: included.length > 1 ? `Yes, all ${included.length}` : "Yes",
      noLabel: "No",
      shop,
      reviews,
      included,
      category: always ? (reviews[0]?.category ?? "") : "",
    };
  });

  async function decide(card: ShopCard, side: DecisionSide): Promise<DecisionResult> {
    const result = await decideFinanceCard(card, side, { api, current, refresh });
    if (result.outcome !== "applied") return result;
    const filed = counted(card.included.length, "charge");
    if (side === "no") return { ...result, title: `${filed} left as they were` };
    if (!card.category) return { ...result, title: `${filed} filed` };
    let rules: ShopRules | null = null;
    try {
      rules = await saveShopRules(
        api,
        card.included.map((row) => row.transaction.merchant),
        card.category,
      );
    } catch {
      // The charges are filed either way; only the promise about the next one is dropped.
    }
    if (!current()) return { outcome: "abandoned" };
    const { undo } = result;
    const saved = rules;
    return {
      outcome: "applied",
      title: saved
        ? `${filed} filed. The next one will be too.`
        : `${filed} filed. I’ll ask again about the next one.`,
      undo:
        undo &&
        (async () => {
          const outcome = await undo().catch(() => "failed" as const);
          if (!saved) return outcome;
          // Undo means the shop isn't remembered either, whatever became of its charges.
          const forgotten = await saved.undo().then(
            () => true,
            () => false,
          );
          // The other outcomes say nothing was undone, which is no longer true.
          return forgotten && outcome === "undone" ? outcome : "failed";
        }),
    };
  }

  const top = cards[0];
  async function defer() {
    const date = deferrals.data?.date;
    if (!top || !date || busy) return;
    setBusy(true);
    const id = actionToast("Scheduling reminder…").loading();
    try {
      for (const { id, revision } of top.included)
        await api.deferWorkspaceDecision({ workspace: "finances", id, revision, date });
      actionToast("Hidden until tomorrow").success({ id });
    } catch {
      actionToast("Couldn’t confirm the reminder. Refresh and try again.").error({ id });
    } finally {
      setBusy(false);
      void refresh();
    }
  }
  useWorkspaceHeader({
    menu: [
      ...(top
        ? [
            {
              id: "once",
              label: justThese.has(top.key) ? "Remember my answer" : "Don’t remember my answer",
              icon: "history" as const,
              onPress: () => setJustThese((set) => toggled(set, top.key)),
            },
            {
              id: "tomorrow",
              label: "Remind me tomorrow",
              icon: "clock" as const,
              disabled: busy || !deferrals.data?.date,
              onPress: () => void defer(),
            },
          ]
        : []),
      {
        id: "reviews",
        label: "Reviews and approvals",
        icon: "check",
        onPress: () =>
          router.navigate({ pathname: "/finances/assistant", params: { view: "For you" } }),
      },
    ],
    detail: { title: "Tidy up", onBack },
  });

  const count = questions.reduce((sum, item) => sum + item.reviews.length, 0);
  const shops = new Set(questions.map((item) => item.shop)).size;
  const ready = waiting.isSuccess && deferrals.isSuccess;
  return (
    <SheetPage>
      <ReadState query={waiting.isError ? waiting : deferrals.isError ? deferrals : waiting}>
        {ready && (
          <View style={{ gap: 6 }}>
            <Text
              accessibilityRole="header"
              style={{
                color: t.ink,
                fontSize: 33,
                lineHeight: 37,
                fontWeight: "700",
                letterSpacing: -0.9,
              }}
            >
              {count ? `${counted(count, "charge")}, ${counted(shops, "shop")}` : "All tidy"}
            </Text>
            <Text style={{ color: t.secondary, fontSize: 16, lineHeight: 22 }}>
              {count
                ? "Answer once per shop. I’ll do the rest and remember."
                : "Every charge I know about has a category."}
            </Text>
          </View>
        )}
      </ReadState>
      {/* Kept while empty, so the last answer's Undo still works. */}
      <View style={ready && cards.length ? { gap: 4 } : { display: "none" }}>
        <DecisionStack decisions={cards} decide={decide} current={current} />
        {top && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: charges === top.key }}
            onPress={() => setCharges(charges === top.key ? null : top.key)}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: t.secondary, fontSize: 15, textAlign: "center" }}>
              {charges === top.key
                ? "Hide the details"
                : top.reviews.length > 1
                  ? "See the charges"
                  : "Choose another category"}
            </Text>
          </Pressable>
        )}
      </View>
    </SheetPage>
  );
}
