import type { FinanceBudgetAllocation } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { type Href, router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { FootButton, FootButtons, footSpace } from "../../components/forms/foot-buttons";
import { picturePalette } from "../../components/picture-palette";
import { PictureScreen } from "../../components/picture-screen";
import { leaveTo } from "../../navigation/leave-to";
import { useTheme } from "../../theme";
import { BudgetBarFace } from "./budget-plan-phone";
import { barScale, budgetRows } from "./budget-rows";
import { categoryIcon } from "./category-presentation";
import { DiscloseLine } from "./create-page";
import { useFinance, useFinanceRead } from "./data";
import { wholeMoney } from "./money-pictures";
import { planPicture } from "./plan-summary";
import { financeLabel, formatMoney } from "./presentation";
import { PushedPage } from "./pushed-page";
import {
  IconTile,
  moneyTone,
  namedIcon,
  SheetNote,
  SheetRow,
  SheetRows,
  SheetSection,
} from "./sheet";
import { ReadState } from "./ui";

export function useMountedReference() {
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  return active;
}

export async function refreshReferenceData(
  active: { current: boolean },
  reads: Array<() => Promise<{ isError: boolean }>>,
) {
  const feedback = actionToast("Refreshing Finance details…").loading();
  try {
    const results = await Promise.all(reads.map((read) => read()));
    if (results.some((result) => result.isError)) throw new Error("Refresh failed");
    if (active.current) actionToast("Finance details refreshed").success({ id: feedback });
    else dismissToast(feedback);
  } catch {
    if (active.current) actionToast("Could not refresh Finance details.").error({ id: feedback });
    else dismissToast(feedback);
  }
}

/** One version of the budget with what its lines are for, and the approval of exactly that one. */
export function useBudgetReview(id: string, versionId: string) {
  const { api, owner } = useFinance();
  const client = useQueryClient();
  const query = useFinanceRead(["chat-budget-plan", id], (api) => api.getFinanceBudget(id));
  const currentPlan = query.data?.data;
  const plan = currentPlan?.id === versionId ? currentPlan : null;
  const readiness = query.data?.approvalReadiness;
  const categories = useFinanceRead(
    ["categories"],
    (api) => api.getFinanceCategories(),
    !!plan?.allocations.some((item) => item.kind === "spending" && !!item.categoryId),
  );
  const needsAccounts = !!plan?.allocations.some((item) => item.kind === "debt");
  const needsGoals = !!plan?.allocations.some((item) => "goalId" in item && !!item.goalId);
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts(), needsAccounts);
  const goals = useFinanceRead(["goals"], (api) => api.listFinanceGoals(), needsGoals);
  const accountOf = (item: FinanceBudgetAllocation) =>
    item.kind === "debt"
      ? accounts.data?.accounts.find((account) => account.id === item.accountId)
      : undefined;
  const goalOf = (item: FinanceBudgetAllocation) =>
    "goalId" in item && item.goalId
      ? goals.data?.data.find((goal) => goal.id === item.goalId)
      : undefined;
  const nameOf = (item: FinanceBudgetAllocation) =>
    (item.kind === "debt"
      ? (accountOf(item)?.name ?? "Debt account unavailable")
      : "goalId" in item && item.goalId
        ? (goalOf(item)?.name ?? "Goal unavailable")
        : undefined) ??
    item.description ??
    (item.kind === "spending"
      ? (categories.data?.find((category) => category.id === item.categoryId)?.name ??
        item.legacyCategory)
      : undefined) ??
    financeLabel(item.key.replaceAll("-", " "));
  const identitiesReady = plan?.allocations.every((item) => {
    if (item.kind === "debt") return !accounts.isError && !accounts.isFetching && accountOf(item);
    if ("goalId" in item && item.goalId) return !goals.isError && !goals.isFetching && goalOf(item);
    return true;
  });
  const active = useMountedReference();
  const approval = useRef<{ version: string; key: string } | null>(null);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  /** True once the server confirms that this version is the budget in use. */
  async function approve() {
    if (!plan || busy.current || query.isError || !readiness?.ready || !identitiesReady)
      return false;
    if (approval.current?.version !== plan.id)
      approval.current = { version: plan.id, key: randomUUID() };
    busy.current = true;
    setPending(true);
    const feedback = actionToast("Approving budget…").loading();
    let approved = false;
    try {
      const result = await api.approveFinanceBudget({
        budgetVersionId: plan.id,
        expectedVersion: plan.version,
        expectedProfileVersionId: plan.profileVersionId ?? null,
        approvalSource: "user_instruction",
        idempotencyKey: approval.current.key,
      });
      if (
        result.data?.status !== "active" ||
        result.data.id !== plan.id ||
        result.data.version !== plan.version
      )
        throw new Error("Approval was not confirmed.");
      approved = true;
      if (active.current) actionToast("Budget approved").success({ id: feedback });
      else dismissToast(feedback);
      // Plan and Spending still hold the proposal.
      void client.invalidateQueries({ queryKey: ["finances", owner] });
    } catch {
      if (active.current)
        actionToast(
          "Could not confirm approval. Review the current proposal before retrying.",
        ).error({
          id: feedback,
        });
      else dismissToast(feedback);
    } finally {
      if (active.current) await query.refetch();
      busy.current = false;
      if (active.current) setPending(false);
    }
    return approved;
  }
  return {
    query,
    currentPlan,
    plan,
    readiness,
    accountOf,
    goalOf,
    nameOf,
    identitiesReady: !!identitiesReady,
    checking: accounts.isFetching || goals.isFetching,
    pending,
    active,
    canApprove:
      !!readiness?.ready && !!identitiesReady && !query.isError && !query.isFetching && !pending,
    approve,
    refreshLinked: () =>
      void refreshReferenceData(active, [
        ...(needsAccounts ? [accounts.refetch] : []),
        ...(needsGoals ? [goals.refetch] : []),
      ]),
  };
}

const planPage = "/finances/plan" as const;

/** What the page says when the version it was opened for can't be shown. */
function missingPicture(
  current: ReturnType<typeof useBudgetReview>["currentPlan"],
  failed: boolean,
) {
  if (current === undefined)
    return planPicture({ plan: undefined, month: undefined, nextPayday: null, failed });
  return {
    palette: picturePalette.fog,
    title: current ? "A newer plan replaced this one" : "This plan isn’t here anymore",
    art: null,
    artHeight: 44,
  };
}

/** A proposed budget on iPhone: Plan's drawing, a bar for each line, and one yes. */
export function BudgetReviewPhone({ id, versionId }: { id: string; versionId: string }) {
  const t = useTheme();
  const review = useBudgetReview(id, versionId);
  const { plan, currentPlan, query, readiness } = review;
  const month = plan?.effectiveFrom;
  const bucketed = useFinanceRead(
    ["budget-buckets", month],
    (api) => api.listFinanceBudgetBuckets(month),
    !!plan,
  );
  const [assumed, setAssumed] = useState(false);
  const proposed = plan?.status === "proposed";
  // In place of this page, which is about a version that the change replaces.
  const edit = () =>
    router.replace({
      pathname: "/finance-budget-plan",
      params: { view: "edit", planId: id, versionId },
    });
  const use = async () => {
    if ((await review.approve()) && review.active.current) leaveTo(planPage);
  };
  const spending = budgetRows(
    (plan?.allocations ?? []).map((item, rowId) => ({
      rowId,
      key: review.nameOf(item),
      kind: item.kind,
      amount: item.amount.toFixed(2),
      categoryId: item.kind === "spending" ? (item.categoryId ?? "") : "",
    })),
    bucketed.data?.taxonomy?.buckets ?? [],
  );
  const bars = [
    ...spending.map((row) => ({
      id: row.id,
      name: row.name,
      icon: categoryIcon(row.name, undefined, row.kind),
      cents: row.cents,
      href: undefined as Href | undefined,
    })),
    ...(plan?.allocations ?? [])
      .filter((item) => item.kind !== "spending")
      .map((item) => {
        const account = review.accountOf(item);
        const goal = review.goalOf(item);
        const name = review.nameOf(item);
        return {
          id: item.key,
          name,
          icon: namedIcon(
            name,
            item.kind === "debt" || item.kind === "buffer" ? "wallet" : "target",
          ),
          cents: Math.round(item.amount * 100),
          href: (account
            ? { pathname: "/finance-account", params: { id: account.id } }
            : goal
              ? { pathname: "/finance-goal", params: { id: goal.id } }
              : undefined) as Href | undefined,
        };
      }),
  ];
  const scale = barScale(bars);
  const picture = plan
    ? planPicture({ plan, month: undefined, nextPayday: null, failed: false })
    : missingPicture(currentPlan, query.isError);
  return (
    <PushedPage
      title="Review plan"
      parent={planPage}
      {...(proposed && {
        menu: [
          {
            id: "ask",
            label: "Ask for changes",
            icon: "reply" as const,
            onPress: () => router.push("/finances/chat"),
          },
        ],
      })}
    >
      <PictureScreen tabBar={false} refreshScope={["finances"]} picture={picture}>
        {query.isError && <ReadState query={query}>{null}</ReadState>}
        {!plan && currentPlan !== undefined && (
          <SheetRows>
            <SheetRow
              title={currentPlan?.status === "proposed" ? "Review the newer plan" : "See your plan"}
              leading={<IconTile icon="target" tone={moneyTone.green} />}
              onPress={() =>
                currentPlan?.status === "proposed"
                  ? router.setParams({ versionId: currentPlan.id })
                  : router.replace(planPage)
              }
            />
          </SheetRows>
        )}
        {plan && (
          <>
            {proposed && readiness && !readiness.ready && (
              <Text style={{ color: t.ink, fontSize: 16, lineHeight: 22 }}>
                {readiness.message}
              </Text>
            )}
            {proposed && !review.identitiesReady && !review.checking && (
              <SheetRows>
                <SheetRow
                  title="Check linked accounts and goals"
                  detail="One of them couldn’t be found, so this plan can’t start yet"
                  leading={<IconTile icon="refresh" tone={moneyTone.gray} />}
                  onPress={review.refreshLinked}
                />
              </SheetRows>
            )}
            <Text style={{ color: t.secondary, fontSize: 16, lineHeight: 22 }}>
              {plan.rationale}
            </Text>
            <SheetSection title="Where it goes">
              {bars.map(({ id: key, name, icon, cents, href }) => {
                const words = `${name}, ${wholeMoney(cents / 100)} a month`;
                const face = { name, icon, amount: cents / 100, scale };
                return href ? (
                  <Pressable
                    key={key}
                    accessibilityRole="button"
                    accessibilityLabel={words}
                    onPress={() => router.push(href)}
                    style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
                  >
                    <BudgetBarFace {...face} />
                  </Pressable>
                ) : (
                  <View key={key} accessible accessibilityLabel={words}>
                    <BudgetBarFace {...face} />
                  </View>
                );
              })}
            </SheetSection>
            <SheetSection title="Money coming in">
              <SheetRows>
                {plan.resources.map((resource) => (
                  <SheetRow
                    key={resource.key}
                    title={resource.description ?? resource.key}
                    detail={financeLabel(resource.kind)}
                    value={formatMoney(resource.amount, "USD")}
                    leading={<IconTile icon="wallet" tone={moneyTone.green} />}
                  />
                ))}
              </SheetRows>
            </SheetSection>
            {plan.assumptions.length > 0 &&
              (assumed ? (
                <SheetSection title="What this assumes">
                  {[...new Set(plan.assumptions)].map((assumption) => (
                    <SheetNote key={assumption}>{assumption}</SheetNote>
                  ))}
                </SheetSection>
              ) : (
                <DiscloseLine label="What this assumes" onPress={() => setAssumed(true)} />
              ))}
            {(proposed || plan.status === "incomplete") && <View style={{ height: footSpace }} />}
          </>
        )}
      </PictureScreen>
      {proposed && (
        <FootButtons>
          <FootButton label="Change it" disabled={review.pending} onPress={edit} />
          <FootButton
            label="Use this budget"
            color={t.finances}
            disabled={!review.canApprove}
            onPress={() => void use()}
          />
        </FootButtons>
      )}
      {plan?.status === "incomplete" && (
        <FootButtons>
          <FootButton label="Finish this plan" color={t.finances} onPress={edit} />
        </FootButtons>
      )}
    </PushedPage>
  );
}
