import { InboxStack } from "../decisions/inbox-stack";
import { SectionTitle } from "../tasks/page-parts";
import { useFinanceRead } from "./data";
import { droppedAccounts, useDroppedDecisions } from "./dropped-account";
import { PaydayUnread, usePaycheckDecisions, usePayday } from "./payday";
import { FinanceApprovalStack, useFinanceApprovals } from "./review-approvals";
import { ReadState } from "./ui";

/**
 * Everything Finances asks, in one stack on Overview: the paycheck first, because it decides what
 * the page says, then the agent's changes, accounts a bank dropped, payday and how charges are filed.
 */
export function OverviewDecisions() {
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const glance = useFinanceRead(["glance"], (api) => api.getFinanceGlance());
  const payday = usePayday().data;
  const pay = usePaycheckDecisions();
  const dropped = useDroppedDecisions(droppedAccounts(accounts.data?.accounts));
  const approvals = useFinanceApprovals();
  // The paycheck decides everything above, so the other questions wait for that answer.
  const first = pay.length > 0;
  const lead = first ? pay : dropped;
  const filing = !first && !!(glance.data?.openQuestions || payday?.decisions.length);
  const approving = !first && approvals.waiting.length > 0;
  const unread = [approvals.approvals, approvals.questions].find((query) => query.isError);
  return (
    <>
      <PaydayUnread />
      {unread && <ReadState query={unread}>{null}</ReadState>}
      {approving ? (
        <>
          <SectionTitle title="Decisions" />
          <FinanceApprovalStack source={approvals} behind={lead} />
        </>
      ) : (
        <InboxStack title="Decisions" workspaces={filing ? ["finances"] : []} lead={lead} />
      )}
    </>
  );
}
