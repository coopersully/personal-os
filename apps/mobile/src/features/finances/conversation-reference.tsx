import {
  applyReviewedFinanceBatch,
  financeReviewBatchApprovalBlocker,
} from "@personal-os/api-client";
import { router, useLocalSearchParams } from "expo-router";
import { Fragment, useEffect, useRef, useState } from "react";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Button } from "../../components/detail-content";
import { hasPictures } from "../../components/picture-screen";
import { useMounted } from "../../lib/use-mounted";
import { BudgetReviewPhone, refreshReferenceData, useBudgetReview } from "./budget-review";

import { useCategoryIcon } from "./category-look";
import { ContextualQuestionReference } from "./contextual-answer";
import { useFinance, useFinanceRead } from "./data";
import { financeLabel, formatMoney, reviewEditsCategory } from "./presentation";
import { TransactionCategory } from "./transaction-category";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Section } from "./ui";

export function FinanceConversationReference() {
  const { id, kind, versionId } = useLocalSearchParams<{
    id?: string;
    kind?: string;
    versionId?: string;
  }>();
  const { owner } = useFinance();
  if (!id || !owner)
    return (
      <FinanceScreen title="Finance reference">
        <Copy>Reference unavailable.</Copy>
      </FinanceScreen>
    );
  if (kind === "budget_plan" && versionId)
    return hasPictures ? (
      <BudgetReviewPhone key={`${owner}:${id}:${versionId}`} id={id} versionId={versionId} />
    ) : (
      <BudgetReference key={`${owner}:${id}:${versionId}`} id={id} versionId={versionId} />
    );
  if (kind === "review_batch") return <BatchReference key={`${owner}:${id}`} id={id} />;
  if (kind === "contextual_question")
    return <ContextualQuestionReference key={`${owner}:${id}`} id={id} />;
  if (kind === "review_case") return <CaseReference key={`${owner}:${id}`} id={id} />;
  return (
    <FinanceScreen title="Finance reference">
      <Copy>Reference unavailable.</Copy>
    </FinanceScreen>
  );
}

function BudgetReference({ id, versionId }: { id: string; versionId: string }) {
  const categoryIcon = useCategoryIcon();
  const review = useBudgetReview(id, versionId);
  const { query, currentPlan, plan, readiness, identitiesReady } = review;
  const month = plan
    ? new Date(`${plan.effectiveFrom}-01T12:00:00Z`).toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : "";
  const [showAssumptions, setShowAssumptions] = useState(false);
  return (
    <FinanceScreen title="Budget proposal">
      <ReadState query={query}>
        {plan ? (
          <>
            <Copy>
              {month} · v{plan.version} · {financeLabel(plan.status)}
            </Copy>
            <Copy>{plan.rationale}</Copy>
            <Section title="Resources">
              <Card rows>
                {plan.resources.map((resource) => (
                  <FinanceRow
                    key={resource.key}
                    title={resource.description ?? financeLabel(resource.kind)}
                    value={formatMoney(resource.amount, null)}
                  />
                ))}
              </Card>
            </Section>
            <Section title="Allocations">
              <Card rows>
                {plan.allocations.map((allocation) => {
                  const account = review.accountOf(allocation);
                  const goal = review.goalOf(allocation);
                  return (
                    <FinanceRow
                      key={allocation.key}
                      onPress={
                        account
                          ? () =>
                              router.push({
                                pathname: "/finance-account",
                                params: { id: account.id },
                              })
                          : undefined
                      }
                      subtitle={
                        account
                          ? [
                              account.institution,
                              account.accountMask ? `••${account.accountMask}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")
                          : goal && Number.isFinite(goal.targetAmount)
                            ? `Goal target: ${formatMoney(goal.targetAmount, null)}`
                            : undefined
                      }
                      title={review.nameOf(allocation)}
                      icon={
                        allocation.kind === "spending"
                          ? categoryIcon(allocation.legacyCategory ?? allocation.key)
                          : allocation.kind === "goal"
                            ? "target"
                            : "wallet"
                      }
                      value={formatMoney(allocation.amount, null)}
                    />
                  );
                })}
              </Card>
            </Section>
            {plan.assumptions.length ? (
              <Card rows>
                <FinanceRow
                  title={showAssumptions ? "Hide assumptions" : "Review assumptions"}
                  onPress={() => setShowAssumptions(!showAssumptions)}
                />
                {showAssumptions
                  ? [...new Set(plan.assumptions)].map((assumption) => (
                      <Copy key={assumption} secondary>
                        {assumption}
                      </Copy>
                    ))
                  : null}
              </Card>
            ) : null}
            {plan.status === "proposed" && !identitiesReady ? (
              <FinanceRow
                title="Refresh linked accounts and goals"
                subtitle="Confirm the allocation recipients before approving."
                onPress={review.checking ? undefined : review.refreshLinked}
              />
            ) : null}
            {review.canApprove ? (
              <Button onPress={() => void review.approve()}>
                Approve {month} v{plan.version} · {formatMoney(plan.allocatedTotal, null)}
              </Button>
            ) : plan.status === "proposed" && readiness && !readiness.ready ? (
              <>
                <Copy>{readiness.message}</Copy>
                {/* In place of this page, which is about a version that the change replaces. */}
                <Button
                  onPress={() =>
                    router.replace({
                      pathname: "/finance-budget-plan",
                      params: { view: "edit", planId: id, versionId },
                    })
                  }
                >
                  Change this budget
                </Button>
              </>
            ) : null}
            {plan.status === "proposed" ? (
              <FinanceRow title="Ask for changes in Chat" onPress={() => router.back()} />
            ) : null}
          </>
        ) : (
          <Copy>
            {currentPlan
              ? "This chat link points to an earlier budget version. Ask for the current proposal in Chat."
              : "Proposal unavailable."}
          </Copy>
        )}
      </ReadState>
    </FinanceScreen>
  );
}

function BatchReference({ id }: { id: string }) {
  const categoryIcon = useCategoryIcon();
  const { api } = useFinance();
  const query = useFinanceRead(["chat-review-batch", id], (api) => api.getFinanceReviewBatch(id));
  const [confirmed, setConfirmed] = useState<typeof query.data>();
  const batch =
    confirmed && (!query.data || confirmed.pendingCount < query.data.pendingCount)
      ? confirmed
      : query.data;
  const needsCategories = !!batch?.decisions.some(
    (item) =>
      item.kind === "categorization" || (item.kind === "review" && item.action === "recategorize"),
  );
  const categories = useFinanceRead(
    ["categories"],
    (api) => api.getFinanceCategories(),
    needsCategories,
  );
  const categoryBlocker =
    needsCategories &&
    (categories.isFetching ||
      categories.isError ||
      batch?.decisions.some(
        (item) =>
          (item.kind === "categorization" ||
            (item.kind === "review" && item.action === "recategorize")) &&
          !categories.data?.some((category) => category.id === item.categoryId),
      ));
  const active = useMounted();
  const blocker = batch ? financeReviewBatchApprovalBlocker(batch) : null;
  const cancellation = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  useEffect(() => () => cancellation.current?.abort(), []);
  async function apply() {
    if (!batch || busy.current || query.isError || blocker || categoryBlocker || !active.current)
      return;
    const controller = new AbortController();
    cancellation.current = controller;
    busy.current = true;
    setPending(true);
    const feedback = actionToast("Applying review decisions…").loading();
    try {
      const result = await applyReviewedFinanceBatch(
        api,
        batch,
        controller.signal,
        () => active.current,
        (receipt) => {
          if (active.current) setConfirmed(receipt);
        },
      );
      if (!active.current || result.state === "cancelled") dismissToast(feedback);
      else if (result.state === "completed")
        actionToast("Reviewed batch applied").success({ id: feedback });
      else if (result.state === "needs_review")
        actionToast("Some decisions need review. Check the saved outcomes.").info({ id: feedback });
      else
        actionToast("Batch paused. Review the saved outcomes before continuing.").info({
          id: feedback,
        });
    } catch {
      if (active.current && !controller.signal.aborted)
        actionToast(
          "Could not finish checking the batch. Review saved progress before retrying.",
        ).error({
          id: feedback,
        });
      else dismissToast(feedback);
    } finally {
      if (active.current) await query.refetch();
      busy.current = false;
      cancellation.current = null;
      if (active.current) setPending(false);
    }
  }
  return (
    <FinanceScreen title="Grouped reviews">
      <ReadState query={confirmed ? { ...query, data: batch } : query}>
        {batch ? (
          <>
            <Copy>
              {batch.pendingCount} pending ·{" "}
              {batch.outcomes.filter((item) => item.status === "applied").length} applied
            </Copy>
            <Card rows>
              {batch.decisions.map((decision, index) => {
                const target =
                  decision.kind === "categorization" ||
                  (decision.kind === "review" && decision.action === "recategorize")
                    ? categories.data?.find((category) => category.id === decision.categoryId)
                    : undefined;
                const outcome = batch.outcomes.find((item) => item.index === index);
                const counterpart = batch.transferCounterparts?.find(
                  (item) => item.index === index,
                );
                return (
                  <Fragment key={decision.transactionId}>
                    <FinanceRow
                      title={financeLabel(
                        decision.kind === "review" ? decision.action : decision.kind,
                      )}
                      icon={target ? categoryIcon(target.name) : "receipt"}
                      subtitle={[
                        ...new Set(
                          [
                            target ? `Category: ${target.name}` : undefined,
                            decision.rationale,
                            decision.evidence,
                            outcome?.error?.message,
                          ]
                            .map((text) => text?.trim())
                            .filter(Boolean),
                        ),
                      ].join("\n")}
                      value={outcome ? financeLabel(outcome.status) : undefined}
                      onPress={() =>
                        router.push({
                          pathname: "/finance-transaction",
                          params: { id: decision.transactionId },
                        })
                      }
                    />
                    {counterpart ? (
                      <FinanceRow
                        title="View other transfer leg"
                        onPress={() =>
                          router.push({
                            pathname: "/finance-transaction",
                            params: { id: counterpart.transactionId },
                          })
                        }
                      />
                    ) : null}
                  </Fragment>
                );
              })}
            </Card>
            {blocker ? <Copy>{blocker}</Copy> : null}
            {categoryBlocker ? (
              <FinanceRow
                title="Refresh target categories"
                subtitle="Confirm each target category before applying."
                onPress={
                  categories.isFetching
                    ? undefined
                    : () => void refreshReferenceData(active, [categories.refetch])
                }
              />
            ) : null}
            {batch.pendingCount > 0 &&
            !blocker &&
            !categoryBlocker &&
            !query.isFetching &&
            !query.isError &&
            !pending ? (
              <Button onPress={() => void apply()}>
                Apply reviewed batch ({batch.pendingCount})
              </Button>
            ) : null}
            {pending ? (
              <Button onPress={() => cancellation.current?.abort()}>Stop applying</Button>
            ) : null}
          </>
        ) : null}
      </ReadState>
    </FinanceScreen>
  );
}

function CaseReference({ id }: { id: string }) {
  const query = useFinanceRead(["chat-case", "review_case", id], async (api) => {
    const [review] = await api.getFinanceReviewQueue(1, id);
    return review?.id === id ? review : null;
  });
  return (
    <FinanceScreen title="Review case">
      <ReadState query={query}>
        {query.data ? (
          <>
            <Copy>{financeLabel(query.data.reason)}</Copy>
            {query.data.rationale && <Copy secondary>{query.data.rationale}</Copy>}
            {reviewEditsCategory(query.data) && (
              <TransactionCategory item={query.data.transaction} review={query.data} />
            )}
            {query.data.reason === "possible_reimbursement" && (
              <FinanceRow
                title="Review reimbursements"
                onPress={() =>
                  router.push({ pathname: "/finance-reviews", params: { view: "reimbursements" } })
                }
              />
            )}
            {query.data.reason === "possible_duplicate" && (
              <FinanceRow
                title="Ledger checks"
                onPress={() =>
                  router.push({ pathname: "/finance-reviews", params: { view: "checks" } })
                }
              />
            )}
            {query.data.transaction.id ? (
              <FinanceRow
                title="View transaction"
                onPress={() => {
                  const transactionId = query.data?.transaction.id;
                  if (transactionId)
                    router.push({
                      pathname: "/finance-transaction",
                      params: { id: transactionId },
                    });
                }}
              />
            ) : null}
          </>
        ) : (
          <Copy>Reference unavailable.</Copy>
        )}
      </ReadState>
    </FinanceScreen>
  );
}
