import { useState } from "react";
import { DecisionsDone, useFinish } from "../decisions/decision-finish";
import { useFrontOwner } from "../decisions/front-owner";
import { InboxStack } from "../decisions/inbox-stack";
import { titled } from "../decisions/titled";
import { SectionTitle } from "../tasks/page-parts";
import { useFinanceRead } from "./data";
import { droppedAccounts, useDroppedDecisions } from "./dropped-account";
import { PaydayUnread, usePaycheckDecisions, usePayday } from "./payday";
import { FinanceApprovalStack, unanswerable, useFinanceApprovals } from "./review-approvals";
import { ReadState } from "./ui";

/**
 * Everything Finances asks, in one stack on Overview: the paycheck first, because it decides what
 * the page says, then the agent's changes, accounts a bank dropped, payday and how charges are filed.
 */
export function OverviewDecisions() {
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts());
  const glance = useFinanceRead(["glance"], (api) => api.getFinanceGlance());
  const payday = usePayday();
  const pay = usePaycheckDecisions();
  const dropped = useDroppedDecisions(droppedAccounts(accounts.data?.accounts));
  const approvals = useFinanceApprovals();
  // The paycheck decides everything above, so the other questions wait for that answer.
  const first = pay.length > 0;
  const lead = first ? pay : dropped;
  const filing = !first && !!(glance.data?.openQuestions || payday.data?.decisions.length);
  const [others, setOthers] = useState(0);
  // As the stack counts them: one that was just answered no longer waits.
  const [asked, setAsked] = useState<number>();
  const approving = !first && approvals.waiting.length > 0 && asked !== 0;
  // A question nobody can answer yet never holds up one that can be.
  const stuck = approvals.waiting.every(
    (item) => "question" in item && unanswerable(item.question),
  );
  const asking = [
    ...(approving && !stuck ? ["approvals" as const] : []),
    ...(others ? ["others" as const] : []),
    ...(approving && stuck ? ["approvals" as const] : []),
  ];
  const finish = useFinish(others + (approving ? (asked ?? approvals.waiting.length) : 0));
  const { front, enters, pass } = useFrontOwner(asking, approvals.settled && !payday.isLoading);
  const unread = [approvals.approvals, approvals.questions].find((query) => query.isError);
  return (
    <>
      <PaydayUnread />
      {unread && <ReadState query={unread}>{null}</ReadState>}
      {!first && (front === "approvals" || asked === 0) && (
        <>
          {front === "approvals" && <SectionTitle title="Decisions" />}
          <FinanceApprovalStack
            source={approvals}
            onWaiting={setAsked}
            finishes={false}
            behind={Array.from({ length: others }, (_, index) => ({
              key: `other-${index}`,
              workspace: "finances",
            }))}
            onSkipped={others ? pass : undefined}
          />
        </>
      )}
      {/* Kept while another question is in front, so it can count and its last Undo still works. */}
      <InboxStack
        title="Decisions"
        workspaces={filing ? ["finances"] : []}
        lead={lead}
        behind={approving ? approvals.waiting : []}
        enters={enters}
        hidden={front !== "others"}
        onWaiting={setOthers}
        finishes={false}
      />
      {finish.showing && titled(<DecisionsDone {...finish} />)}
    </>
  );
}
