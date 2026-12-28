import { decisionRevisionSchema, idSchema } from "@personal-os/domain";
import { useLocalSearchParams } from "expo-router";
import { Text } from "react-native";
import { DecisionsPage } from "../../features/decisions/decisions-page";
import { WorkspaceDecisions } from "../../features/decisions/finance-decisions";
import { ItemReview, MailQuestionsReview } from "../../features/decisions/item-review";
import { MailDecisions } from "../../features/decisions/mail-decisions";
import { DecidedSenders } from "../../features/mail/decided-senders";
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
  // A Mail rule review is the rule card the stack shows first, even if it was deferred.
  const rule = review?.startsWith("mail-rule:") ? review.slice("mail-rule:".length) : undefined;
  return (
    <DecisionsPage workspace="mail">
      {review && <ItemReview key={review} workspace="mail" item={review} returnTo={returnTo} />}
      {questions && !review && <MailQuestionsReview />}
      {(!review || !!rule) && !questions && <MailDecisions rule={rule || undefined} />}
      {!review && !questions && <DecidedSenders />}
    </DecisionsPage>
  );
}
