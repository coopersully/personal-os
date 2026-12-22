import { InboxStack } from "./inbox-stack";

/** Finance's category decisions as one swipe stack. */
export function FinanceDecisionStack() {
  return <InboxStack workspaces={["finances"]} empty="No decisions waiting." />;
}
