import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { WorkspaceDecisions } from "../../features/decisions/finance-decisions";
import { ItemReview } from "../../features/decisions/item-review";
import { routeParam } from "../../navigation/route-param";

export default function CalendarDecisionsRoute() {
  const params = useLocalSearchParams<{ review?: string | string[]; return?: string | string[] }>();
  const review = routeParam(params.review);
  const returnTo = routeParam(params.return);
  return (
    <View style={{ gap: 12 }}>
      {review && <ItemReview key={review} workspace="calendar" item={review} returnTo={returnTo} />}
      <WorkspaceDecisions workspace="calendar" list />
    </View>
  );
}
