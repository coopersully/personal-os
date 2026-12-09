import { router, Stack } from "expo-router";
import { Text, View } from "react-native";
import { day } from "../../components/when";
import { spacing, useTheme } from "../../theme";
import { useFinanceRead } from "./data";
import { EmptyRegion, Heading } from "./pieces";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState } from "./ui";

const words = (value: string) => value.replaceAll("_", " ");
const sentence = (value: string) => {
  const text = words(value);
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/**
 * Settings › Grouped reviews: batches of exact decisions nohmi prepared with evidence. Each one
 * opens the same screen chat links to, where it is reviewed and processed ten at a time.
 */
export function ReviewBatches() {
  const query = useFinanceRead(["review-batches"], (api) =>
    api.listFinanceReviewBatches({ limit: 50 }),
  );
  return (
    <FinanceScreen title="Grouped reviews">
      <Stack.Screen options={{ title: "Grouped reviews" }} />
      <ReadState query={query}>
        {query.data?.length ? (
          <Card rows>
            {query.data.map((run) => (
              <FinanceRow
                key={run.id}
                title={`${run.decisions.length} ${run.decisions.length === 1 ? "decision" : "decisions"}`}
                subtitle={`${day(run.createdAt)} · ${sentence(run.status)}`}
                value={run.pendingCount ? `${run.pendingCount} waiting` : undefined}
                valueTone={run.pendingCount ? "attention" : undefined}
                icon="categoryLayers"
                onPress={() =>
                  router.push({
                    pathname: "/finance-chat-reference",
                    params: { id: run.id, kind: "review_batch" },
                  })
                }
              />
            ))}
          </Card>
        ) : (
          <EmptyRegion>No grouped reviews yet. nohmi prepares them as it works.</EmptyRegion>
        )}
      </ReadState>
    </FinanceScreen>
  );
}

const readiness = { not_ready: "Not ready", incomplete: "Incomplete", on_track: "On track" };
const checkTone = {
  healthy: "positive",
  watch: "attention",
  gap: "negative",
  not_assessed: undefined,
} as const;

/**
 * Settings › Priorities: the approved Finance playbook nohmi works from, in its order, and how
 * the record stands against each of its checks. It states arithmetic and missing facts, never
 * advice of its own.
 */
export function FinancePlaybook() {
  const t = useTheme();
  const query = useFinanceRead(["playbook"], (api) => api.getFinancePlaybook());
  const data = query.data;
  const titles = new Map(data?.playbook.rubric.map((check) => [check.id, check.title]));
  return (
    <FinanceScreen title="Priorities">
      <Stack.Screen options={{ title: "Priorities" }} />
      <ReadState query={query}>
        {data && (
          <>
            <Copy secondary>
              {`Playbook ${data.playbook.version} · ${readiness[data.assessment.readiness]}`}
            </Copy>
            {data.assessment.nextActions.length > 0 && (
              <>
                <Heading title="Next" />
                <Card>
                  {data.assessment.nextActions.map((action) => (
                    <Copy key={action}>{action}</Copy>
                  ))}
                </Card>
              </>
            )}
            <Heading title="In order" />
            <Card>
              {data.playbook.steps
                .slice()
                .sort((a, b) => a.rank - b.rank)
                .map((step) => (
                  <View key={step.id} style={{ flexDirection: "row", gap: spacing.md }}>
                    <Text
                      style={{ color: t.secondary, fontSize: 16, fontVariant: ["tabular-nums"] }}
                    >
                      {step.rank}
                    </Text>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>
                        {step.title}
                      </Text>
                      <Text style={{ color: t.secondary, fontSize: 14, lineHeight: 19 }}>
                        {step.why}
                      </Text>
                    </View>
                  </View>
                ))}
            </Card>
            <Heading title="Checks" />
            <Card rows>
              {data.assessment.rubric.map((check) => (
                <FinanceRow
                  key={check.id}
                  title={titles.get(check.id) ?? sentence(check.id)}
                  subtitle={check.detail}
                  value={check.status === "not_assessed" ? "Not checked" : sentence(check.status)}
                  valueTone={checkTone[check.status]}
                  icon="target"
                />
              ))}
            </Card>
            {data.assessment.uncertainty.length > 0 && (
              <Copy secondary>{`Uncertain: ${data.assessment.uncertainty.join(" ")}`}</Copy>
            )}
          </>
        )}
      </ReadState>
    </FinanceScreen>
  );
}
