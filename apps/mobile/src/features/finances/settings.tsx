import { router, Stack } from "expo-router";
import { FinanceActivity } from "./assistant";
import { useFinanceRead } from "./data";
import { FinanceDataExport } from "./data-export";
import { Heading } from "./pieces";
import { Card, FinanceRow, FinanceScreen, ReadState } from "./ui";

const review = (view: string, id?: string) =>
  router.push({ pathname: "/finance-reviews", params: id ? { view, id } : { view } });

/**
 * Everything about Finances that is set once and checked rarely: who you are, what nohmi does
 * on its own, and the record of what it did. Reached from the gear on Overview.
 */
export function FinanceSettingsScreen() {
  const status = useFinanceRead(["status"], (api) => api.getFinanceStatus());
  // The same read as setup's own; importing setup here would pull in its whole flow.
  const onboarding = useFinanceRead(["onboarding"], (api) => api.getFinanceOnboarding());
  const latest = status.data?.details.latestReview;
  return (
    <FinanceScreen title="Finances settings">
      <Stack.Screen options={{ title: "finances settings" }} />
      {onboarding.data && onboarding.data.completedAt === null && (
        <Card rows>
          <FinanceRow
            title="Finish setup"
            icon="settings"
            centered
            onPress={() => router.push("/finance-setup")}
          />
        </Card>
      )}
      <Heading title="You" />
      <Card rows>
        <FinanceRow
          title="Profile"
          icon="profile"
          centered
          onPress={() => router.push("/settings/finances/profile")}
        />
        <FinanceRow
          title="Pay"
          icon="categoryDollar"
          centered
          onPress={() => router.push("/settings/finances/payroll")}
        />
        <FinanceRow
          title="Notifications"
          icon="notification"
          centered
          onPress={() => router.push("/settings/notifications/finances")}
        />
      </Card>
      <Heading title="What nohmi does" />
      <Card rows>
        <FinanceRow
          title="Automations"
          icon="agent"
          centered
          onPress={() => router.push("/finance-automations")}
        />
        <FinanceRow
          title="Activity"
          icon="history"
          centered
          onPress={() => router.push("/finance-activity")}
        />
        <FinanceRow title="Priorities" icon="target" centered onPress={() => review("playbook")} />
      </Card>
      <Heading title="Reviews" />
      <Card rows>
        <ReadState query={status}>
          <FinanceRow
            title="Monthly review"
            subtitle={
              latest
                ? `Recorded ${new Date(latest.completedAt).toLocaleDateString()}`
                : "None recorded yet"
            }
            icon="calendar"
            onPress={latest ? () => review("period", latest.id) : undefined}
          />
        </ReadState>
        <FinanceRow
          title="Open reviews"
          icon="attention"
          centered
          onPress={() => review("backlog")}
        />
        <FinanceRow
          title="Grouped reviews"
          icon="categoryLayers"
          centered
          onPress={() => review("batches")}
        />
        <FinanceRow
          title="Review history"
          icon="history"
          centered
          onPress={() => review("history")}
        />
        <FinanceRow title="Ledger checks" icon="info" centered onPress={() => review("checks")} />
        <FinanceRow
          title="Reimbursements"
          icon="receipt"
          centered
          onPress={() => review("reimbursements")}
        />
      </Card>
      <FinanceDataExport />
    </FinanceScreen>
  );
}

export function FinanceActivityScreen() {
  return (
    <FinanceScreen title="Activity">
      <Stack.Screen options={{ title: "activity" }} />
      <FinanceActivity onConversation={() => router.navigate("/finances/assistant")} />
    </FinanceScreen>
  );
}
