import { useLocalSearchParams } from "expo-router";
import { DecisionsPage } from "../../features/decisions/decisions-page";
import { WorkspaceDecisions } from "../../features/decisions/finance-decisions";
import { ItemReview } from "../../features/decisions/item-review";
import { routeParam } from "../../navigation/route-param";

export default function TasksDecisionsRoute() {
  const params = useLocalSearchParams<{ review?: string | string[]; return?: string | string[] }>();
  const review = routeParam(params.review);
  const returnTo = routeParam(params.return);
  return (
    <DecisionsPage workspace="tasks">
      {review ? (
        <ItemReview key={review} workspace="tasks" item={review} returnTo={returnTo} />
      ) : (
        <WorkspaceDecisions workspace="tasks" />
      )}
    </DecisionsPage>
  );
}
