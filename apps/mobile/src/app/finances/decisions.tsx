import { DecisionsPage } from "../../features/decisions/decisions-page";
import { FinanceDecisionStack } from "../../features/decisions/finance-stack";

export default function FinanceDecisionsRoute() {
  return (
    <DecisionsPage workspace="finances">
      <FinanceDecisionStack />
    </DecisionsPage>
  );
}
