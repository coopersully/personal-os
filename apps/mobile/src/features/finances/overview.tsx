import { ApiClientError } from "@personal-os/api-client";
import {
  type FinanceGlance,
  type FinanceGlanceVerdict,
  type FinanceSetupDraft,
  projectFinanceGlanceVerdict,
} from "@personal-os/domain";
import { router } from "expo-router";
import { useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { Icon } from "../../components/icons";
import { MoreMenu } from "../../components/more-menu";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme } from "../../theme";
import { useFinance, useFinanceRead, useMonthSpending, useUpcoming } from "./data";
import { DecisionPreview, useNeedsYou } from "./needs-you";
import {
  daysAway,
  dayWords,
  EmptyRegion,
  Heading,
  localToday,
  StatusCard,
  type StatusTone,
  TitleRow,
  TransactionGlyph,
} from "./pieces";
import { expectedAmount, formatMoney } from "./presentation";
import { FinishFinanceSetup } from "./setup";
import { Card, FinanceRow, FinanceScreen, ReadState } from "./ui";
import { upcomingCategory, useUpcomingCategories } from "./upcoming-category";

const tones: Record<FinanceGlance["state"], StatusTone> = {
  okay: "okay",
  heads_up: "warn",
  cant_tell: "unknown",
  not_set_up: "unknown",
};

/** The one line of arithmetic behind "left after bills", shown when the person asks for it. */
function LeftAfterBills({
  draft,
  today,
  onClose,
}: {
  draft: ReturnType<typeof useFinanceRead<FinanceSetupDraft>>;
  today: string;
  onClose: () => void;
}) {
  const t = useTheme();
  const verdict = draft.data?.verdict;
  const currency = draft.data?.currencyCode;
  const line = (label: string, value: string, strong = false) => (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 48, gap: spacing.md }}>
      <Text style={{ flex: 1, color: t.ink, fontSize: 16, fontWeight: strong ? "700" : "400" }}>
        {label}
      </Text>
      <Text
        style={{
          color: t.ink,
          fontSize: strong ? 20 : 16,
          fontWeight: strong ? "700" : "500",
          fontVariant: ["tabular-nums"],
        }}
      >
        {value}
      </Text>
    </View>
  );
  const bills =
    verdict?.state === "estimate"
      ? (draft.data?.bills ?? []).filter(
          (bill) => bill.nextDate && bill.nextDate >= today && bill.nextDate <= verdict.untilDate,
        )
      : [];
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader title="Left after bills" label="Done" dismiss="trailing" onClose={onClose} />
        <ScrollView contentContainerStyle={{ padding: spacing.page, gap: spacing.lg }}>
          <ReadState query={draft}>
            {verdict?.state === "estimate" ? (
              <>
                <Card rows>
                  {line(
                    "In your spending accounts",
                    formatMoney(verdict.balanceCents / 100, currency),
                  )}
                  {line(
                    `Bills before payday${verdict.billsBeforePaydayCount ? ` (${verdict.billsBeforePaydayCount})` : ""}`,
                    `−${formatMoney(verdict.billsBeforePaydayCents / 100, currency)}`,
                  )}
                  <View style={{ height: 1, backgroundColor: t.line }} />
                  {line("Left after bills", formatMoney(verdict.amountCents / 100, currency), true)}
                </Card>
                <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>
                  {`Until payday, ${daysAway(verdict.untilDate, today)}.`}
                  {verdict.cardBalancesExcluded ? " Card balances are not subtracted." : ""}
                </Text>
                {bills.length > 0 && (
                  <>
                    <Heading title="Bills before payday" />
                    <Card rows>
                      {bills.map((bill) => (
                        <FinanceRow
                          key={bill.id}
                          title={bill.name}
                          subtitle={dayWords(bill.nextDate ?? today, today)}
                          value={`−${formatMoney(bill.amountCents / 100, currency)}`}
                          valueTone="negative"
                          centered
                          leading={<TransactionGlyph icon="wallet" />}
                        />
                      ))}
                    </Card>
                  </>
                )}
                {verdict.assumptions.map((item) => (
                  <Text key={item.accountId} style={{ color: t.secondary, fontSize: 15 }}>
                    {item.assumption === "counted_as_spending"
                      ? `${item.name} is counted as spending money.`
                      : `${item.name} is left out because its type is unknown.`}
                  </Text>
                ))}
              </>
            ) : (
              <EmptyRegion>nohmi can’t work this out yet.</EmptyRegion>
            )}
          </ReadState>
        </ScrollView>
      </View>
    </Modal>
  );
}

/**
 * The answer to "Am I okay?". It is the glance widgets and Siri read; a server that does not
 * serve the glance yet gets the same verdict worked out here from the same left-to-spend facts.
 */
function useAnswer() {
  // A server without the glance answers 404. That is a settled answer, not a failed read, so it
  // is cached as null: a refetch then never flips the card back to loading or toasts an error.
  const glance = useFinanceRead(["glance"], (api) =>
    api.getFinanceGlance().catch((error: unknown) => {
      if (error instanceof ApiClientError && error.status === 404) return null;
      throw error;
    }),
  );
  const missing = glance.data === null;
  // An older server has neither the glance nor the setup draft; the card is then left out
  // rather than shown as a failure the person cannot fix.
  const draft = useFinanceRead(
    ["left-to-spend"],
    (api) =>
      api.getFinanceSetupDraft().catch((error: unknown) => {
        if (error instanceof ApiClientError && error.status === 404) return null;
        throw error;
      }),
    missing,
  );
  const accounts = useFinanceRead(["accounts"], (api) => api.listFinanceAccounts(), missing);
  if (!missing) return { query: glance, verdict: glance.data as FinanceGlanceVerdict | undefined };
  const verdict =
    draft.data && accounts.data
      ? projectFinanceGlanceVerdict({
          asOf: draft.data.asOf,
          setUp: draft.data.source !== "none",
          reconnectInstitutions: accounts.data.accounts
            .filter((account) => account.includeInPlanning && account.status === "needs_reauth")
            .map((account) => account.institution),
          leftToSpend: draft.data,
        })
      : undefined;
  return { query: draft.isError || !draft.data ? draft : accounts, verdict };
}

function Answer({ glance, today }: { glance: FinanceGlanceVerdict; today: string }) {
  const t = useTheme();
  const [math, setMath] = useState(false);
  const draft = useFinanceRead(["left-to-spend"], (api) => api.getFinanceSetupDraft(), math);
  const left = glance.leftToSpend;
  return (
    // With the amount on the card, the sentence that only repeats it is left out.
    <StatusCard
      tone={tones[glance.state]}
      headline={glance.headline}
      reason={left && glance.state === "okay" ? null : glance.reason}
    >
      {left && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${formatMoney(left.amountCents / 100, glance.currencyCode)} left after bills, until payday ${daysAway(left.untilDate, today)}`}
          accessibilityHint="Shows how this is worked out"
          onPress={() => setMath(true)}
          style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 48 }}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: t.ink, fontSize: 20, fontWeight: "700" }}>
              {formatMoney(left.amountCents / 100, glance.currencyCode)}
              <Text style={{ fontSize: 16, fontWeight: "500" }}> left after bills</Text>
            </Text>
            <Text style={{ color: t.secondary, fontSize: 15 }}>
              {`Until payday, ${daysAway(left.untilDate, today)}`}
            </Text>
          </View>
          <Icon name="chevron" size={16} color={t.secondary} />
        </Pressable>
      )}
      {math && <LeftAfterBills draft={draft} today={today} onClose={() => setMath(false)} />}
    </StatusCard>
  );
}

export function FinanceOverviewScreen() {
  const { timezone } = useFinance();
  const today = localToday(timezone);
  const answer = useAnswer();
  const needsYou = useNeedsYou();
  const spending = useMonthSpending();
  const upcoming = useUpcoming();
  const categories = useUpcomingCategories(
    !!upcoming.data?.occurrences.some((item) => item.source?.kind === "obligation"),
  );
  const next =
    upcoming.data?.occurrences
      .filter(
        (item) =>
          item.inCurrentSchedule &&
          (item.matchState === "expected" || item.matchState === "partially_matched"),
      )
      .sort((a, b) => a.localDate.localeCompare(b.localDate))
      .slice(0, 4) ?? [];
  const first = needsYou.items[0];
  return (
    <FinanceScreen title="Overview" tabBar bare>
      <TitleRow
        title="Overview"
        trailing={
          <MoreMenu
            label="Finances"
            actions={[
              {
                id: "chat",
                label: "Ask nohmi",
                icon: "agent",
                onPress: () => router.push("/finances/chat"),
              },
              {
                id: "reviews",
                label: "Review backlog",
                icon: "inbox",
                onPress: () => router.push("/finance-reviews?view=backlog"),
              },
              {
                id: "activity",
                label: "Activity",
                icon: "history",
                onPress: () => router.push("/finance-activity"),
              },
              {
                id: "automations",
                label: "Automations",
                icon: "clock",
                onPress: () => router.push("/finance-automations"),
              },
              {
                id: "settings",
                label: "Finances settings",
                icon: "settings",
                onPress: () => router.push("/finance-settings"),
              },
            ]}
          />
        }
      />
      <FinishFinanceSetup />
      <ReadState query={answer.query}>
        {answer.verdict && <Answer glance={answer.verdict} today={today} />}
      </ReadState>
      <Heading title="Needs you" count={needsYou.items.length} />
      {first ? (
        <DecisionPreview item={first} count={needsYou.items.length} height={136} meta={false} />
      ) : (
        <EmptyRegion>
          {needsYou.settled
            ? "Nothing needs you right now."
            : needsYou.failed
              ? "nohmi couldn’t check what needs you."
              : "Checking what needs you…"}
        </EmptyRegion>
      )}
      <Heading
        title="Next"
        action="See all"
        onPress={() =>
          router.navigate({ pathname: "/finances/plan", params: { view: "Cash flow" } })
        }
      />
      <ReadState query={upcoming}>
        {categories.isError && <ReadState query={categories}>{null}</ReadState>}
        {next.length ? (
          <Card rows>
            {next.map((item) => (
              <FinanceRow
                key={item.key}
                title={item.displayName}
                subtitle={dayWords(item.localDate, today)}
                value={expectedAmount(item)}
                valueTone={
                  item.remainingExpectedCents == null
                    ? "attention"
                    : item.source.kind === "income"
                      ? "positive"
                      : "negative"
                }
                centered
                leading={<TransactionGlyph icon={upcomingCategory(item, categories.data).icon} />}
              />
            ))}
          </Card>
        ) : (
          <EmptyRegion>Nothing expected in the next 30 days.</EmptyRegion>
        )}
      </ReadState>
      <Heading
        title="This month"
        action="Spending"
        onPress={() =>
          router.navigate({
            pathname: "/finances/spending",
            params: { period: "month", mode: "Summary" },
          })
        }
      />
      <ReadState query={spending}>
        {spending.data && (
          <Card rows>
            <FinanceRow
              title="Spent so far"
              subtitle={
                spending.data.snapshot.coverage !== "complete" ||
                spending.data.currency.unsupported.length
                  ? "Partial total"
                  : spending.data.source.freshness !== "current"
                    ? "Needs update"
                    : undefined
              }
              value={formatMoney(spending.data.snapshot.netCents / 100, "USD")}
              centered
              leading={<TransactionGlyph icon="receipt" />}
            />
          </Card>
        )}
      </ReadState>
    </FinanceScreen>
  );
}
