import { Stack, useLocalSearchParams } from "expo-router";
import { useFinance } from "./data";
import { LedgerChecks } from "./ledger-checks";
import { ReimbursementCorrection, ReimbursementDetail, Reimbursements } from "./reimbursements";
import { ReviewBacklog, ReviewHistory, ReviewHistoryItem } from "./review-backlog";
import { FinancePlaybook, ReviewBatches } from "./review-extras";
import { PeriodReview } from "./review-period";
import { Copy, FinanceScreen } from "./ui";

/** One route for every review and correction page; `view` names the page. */
export function FinanceReviewsScreen() {
  const { view, id, match } = useLocalSearchParams<{
    view?: string;
    id?: string;
    match?: string;
  }>();
  const { owner } = useFinance();
  // A page never outlives the account it was opened for.
  const key = `${owner}:${view}:${id}:${match}`;
  if (owner) {
    if (view === "backlog") return <ReviewBacklog key={key} />;
    if (view === "history") return <ReviewHistory key={key} />;
    if (view === "checks") return <LedgerChecks key={key} />;
    if (view === "reimbursements") return <Reimbursements key={key} />;
    if (view === "batches") return <ReviewBatches key={key} />;
    if (view === "playbook") return <FinancePlaybook key={key} />;
    if (id) {
      if (view === "period") return <PeriodReview key={key} id={id} />;
      if (view === "history-item") return <ReviewHistoryItem key={key} id={id} />;
      if (view === "reimbursement") return <ReimbursementDetail key={key} id={id} />;
      if (view === "reimbursement-correct")
        return <ReimbursementCorrection key={key} id={id} matchId={match} />;
    }
  }
  return (
    <FinanceScreen title="Finance review">
      <Stack.Screen options={{ title: "Finance review" }} />
      <Copy secondary>This review is unavailable.</Copy>
    </FinanceScreen>
  );
}
