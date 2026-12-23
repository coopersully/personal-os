import { decisionRevisionSchema, idSchema } from "@personal-os/domain";
import { Redirect, useLocalSearchParams } from "expo-router";
import { Text } from "react-native";
import { DecisionsPage } from "../../features/decisions/decisions-page";
import { WorkspaceDecisions } from "../../features/decisions/finance-decisions";
import { ItemReview, MailQuestionsReview } from "../../features/decisions/item-review";
import { useMailUpkeep } from "../../features/mail/data";
import { routeParam } from "../../navigation/route-param";

type Params = Record<
  "thread" | "revision" | "review" | "view" | "return",
  string | string[] | undefined
>;

export default function MailDecisionsRoute() {
  const params = useLocalSearchParams<Params>();
  const thread = routeParam(params.thread);
  const review = routeParam(params.review);
  const returnTo = routeParam(params.return);
  const hosts = useMailUpkeep();
  if (params.thread !== undefined || params.revision !== undefined) {
    const revision = routeParam(params.revision);
    if (
      !thread ||
      !idSchema.safeParse(thread).success ||
      (params.revision !== undefined && !decisionRevisionSchema.safeParse(revision).success) ||
      params.review !== undefined ||
      params.view !== undefined
    )
      return <Text>This reply is no longer available.</Text>;
    return (
      <DecisionsPage workspace="mail">
        <WorkspaceDecisions
          key={`${thread}:${revision}`}
          workspace="mail"
          requestedMailReply={{ thread, revision }}
        />
      </DecisionsPage>
    );
  }
  const questions = routeParam(params.view) === "questions";
  // A focused review or the open questions do not need the Mail agent; the decision deck does.
  const focused = !!review || questions;
  if (!focused && hosts.isPending) return null;
  if (!focused && !hosts.data?.schedules.some((s) => s.state === "active"))
    return <Redirect href="/mail" />;
  // A Mail rule review is the rule card the deck shows first, even if it was deferred.
  const rule = review?.startsWith("mail-rule:") ? review.slice("mail-rule:".length) : undefined;
  return (
    <DecisionsPage workspace="mail">
      {review && <ItemReview key={review} workspace="mail" item={review} returnTo={returnTo} />}
      {questions && !review && <MailQuestionsReview />}
      <WorkspaceDecisions workspace="mail" requestedMailRule={rule || undefined} />
    </DecisionsPage>
  );
}
