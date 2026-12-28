import { usePaycheckDecisions } from "../finances/payday";
import { InboxStack } from "./inbox-stack";

/** Finance's decisions as one swipe stack, the paycheck first as on Overview. */
export function FinanceDecisionStack() {
  const pay = usePaycheckDecisions();
  return <InboxStack workspaces={["finances"]} lead={pay} empty="No decisions waiting." />;
}
