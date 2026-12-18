import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { WorkspaceDecisions } from "../../features/decisions/finance-decisions";
import { ItemReview } from "../../features/decisions/item-review";

export default function CalendarDecisionsRoute() {
  const { review, return: returnTo } = useLocalSearchParams<{ review?: string; return?: string }>();
  return (
    <View style={{ gap: 12 }}>
      {review && <ItemReview key={review} workspace="calendar" item={review} returnTo={returnTo} />}
      <WorkspaceDecisions workspace="calendar" list />
    </View>
  );
}
