import { Redirect, useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { WorkspaceDecisions } from "../../features/decisions/finance-decisions";
import { ItemReview, MailQuestionsReview } from "../../features/decisions/item-review";
import { useMailUpkeep } from "../../features/mail/data";

export default function MailDecisionsRoute() {
  const {
    thread,
    review,
    view,
    return: returnTo,
  } = useLocalSearchParams<{ thread?: string; review?: string; view?: string; return?: string }>();
  const hosts = useMailUpkeep();
  const questions = view === "questions";
  // A focused review or the open questions do not need the Mail agent; the decision deck does.
  const focused = !!review || questions;
  if (!focused && hosts.isPending) return null;
  if (!focused && !hosts.data?.schedules.some((s) => s.state === "active"))
    return <Redirect href="/mail" />;
  // A Mail rule review is the rule card the deck shows first.
  const rule = review?.startsWith("mail-rule:") ? review.slice("mail-rule:".length) : undefined;
  return (
    <View style={{ gap: 12 }}>
      {review && <ItemReview key={review} workspace="mail" item={review} returnTo={returnTo} />}
      {questions && !review && <MailQuestionsReview />}
      <WorkspaceDecisions workspace="mail" preferredMailThread={rule ?? thread} />
    </View>
  );
}
