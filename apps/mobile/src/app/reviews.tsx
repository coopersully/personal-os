import { Screen } from "../components/screen";
import { WorkspaceDecisions } from "../features/decisions/finance-decisions";
export default function ReviewsRoute() {
  return (
    <Screen refreshScope={["decisions", "mail", "finances"]}>
      <WorkspaceDecisions />
    </Screen>
  );
}
