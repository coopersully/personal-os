import type { FinanceBudgetStatus } from "@personal-os/domain";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { carriedRemaining, combineReads, useBudgetCarry } from "./budget-carry";
import { budgetPace, categoryLabel } from "./category-presentation";
import { useFinance, useFinanceRead, useMonthSpending } from "./data";
import { budgetColor, CategoryGlyph, EmptyRegion } from "./pieces";
import { financeLabel, formatMoney } from "./presentation";
import { spendingMonth } from "./spending-math";
import { Card, Copy, ReadState } from "./ui";

/** Each track compares spending with that category's own limit, not the whole plan. */
function CategoryProgress({
  item,
  carried,
}: {
  item: FinanceBudgetStatus;
  /** Dollars carried over into this category; zero when it reset. */
  carried: number;
}) {
  const t = useTheme();
  const room = item.budget.limit + carried;
  const remaining = carriedRemaining(item.budget.limit, carried, item.spent);
  const valid = Number.isFinite(item.spent) && Number.isFinite(room) && room > 0;
  const percent = valid ? Math.max(0, (item.spent / room) * 100) : 0;
  const { timezone } = useFinance();
  const pace = budgetPace(item.spent, room, timezone);
  const over = pace === "over";
  const state = valid ? (pace === "unknown" ? "normal" : pace) : "unknown";
  const color = budgetColor(t, state);
  const offTrack = over ? "Over" : pace === "high" ? "Pacing high" : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${categoryLabel(item.budget.category)}, ${formatMoney(item.spent, "USD")} spent. View transactions and edit limit`}
      onPress={() =>
        router.push({
          pathname: "/finance-budget-category",
          params: { id: item.budget.id, month: item.budget.month },
        })
      }
      style={{ flexDirection: "row", gap: spacing.md, minHeight: 44 }}
    >
      <CategoryGlyph name={item.budget.category} state={state} />
      <View style={{ flex: 1, minWidth: 0, gap: spacing.sm }}>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "space-between",
            gap: spacing.sm,
          }}
        >
          <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600", flexShrink: 1 }}>
            {categoryLabel(item.budget.category)}
          </Text>
          <Text
            style={{
              color: offTrack ? color : t.secondary,
              fontSize: 14,
              fontVariant: ["tabular-nums"],
            }}
          >
            {formatMoney(Math.abs(remaining), "USD")} {over ? "over" : "left"}
          </Text>
        </View>
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={`${categoryLabel(item.budget.category)} spending`}
          accessibilityValue={{
            min: 0,
            max: 100,
            now: Math.min(100, Math.round(percent)),
            text: valid
              ? `${formatMoney(item.spent, "USD")} of ${formatMoney(room, "USD")}; ${Math.round(percent)}% used${over ? "; over limit" : pace === "high" ? "; pacing high" : ""}`
              : "Spending unavailable",
          }}
          style={{ height: 10, borderRadius: 5, backgroundColor: t.line, overflow: "hidden" }}
        >
          <View
            style={{
              height: "100%",
              width: `${Math.min(100, percent)}%`,
              borderRadius: 5,
              backgroundColor: color,
            }}
          />
        </View>
        <Text style={{ color: t.secondary, fontSize: 14, fontVariant: ["tabular-nums"] }}>
          {formatMoney(item.spent, "USD")} of {formatMoney(room, "USD")}
          {offTrack ? <Text style={{ color, fontWeight: "600" }}>{` · ${offTrack}`}</Text> : null}
        </Text>
        {carried > 0 ? (
          <Text style={{ color: t.secondary, fontSize: 13 }}>
            Includes {formatMoney(carried, "USD")} carried over
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export function BudgetOverview() {
  const t = useTheme();
  const { timezone } = useFinance();
  const month = timezone ? spendingMonth(timezone) : undefined;
  const plan = useFinanceRead(["budget"], (api) => api.getFinanceBudget());
  const limits = useFinanceRead(
    ["budget-status", month],
    (api) => api.getFinanceBudgetStatus(month),
    !!month,
  );
  const carry = useBudgetCarry(month);
  const spending = useMonthSpending();
  const budget = plan.data?.data;
  const baseline = spending.data?.monthlyBudget;
  const totals =
    baseline?.state === "qualified" &&
    baseline.month === month &&
    baseline.coverage === "complete" &&
    baseline.totals &&
    baseline.totals.budgetCents > 0
      ? baseline.totals
      : null;
  const spent = totals ? totals.usedCents / 100 : null;
  const percent = totals
    ? Math.max(0, Math.round((totals.usedCents / totals.budgetCents) * 100))
    : null;
  const ringColor =
    percent !== null && percent > 100 ? t.destructive : workspaceColor(t, "finances");
  const budgetMonth = budget
    ? new Date(
        `${totals && baseline?.state === "qualified" ? baseline.month : budget.effectiveFrom.slice(0, 7)}-01T12:00:00Z`,
      ).toLocaleDateString("en-US", {
        month: "long",
        timeZone: "UTC",
      })
    : "";
  const spendingStatus =
    spending.data &&
    (spending.data.snapshot.coverage !== "complete" || spending.data.currency.unsupported.length)
      ? "Partial total"
      : spending.data && spending.data.source.freshness !== "current"
        ? "Needs update"
        : null;
  return (
    <Card>
      <ReadState query={plan}>
        {budget ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: spacing.md,
              flexWrap: "wrap",
            }}
          >
            <View style={{ gap: spacing.sm, flexShrink: 1 }}>
              <Copy secondary>{`${totals ? "Spending budget" : "Plan"} · ${budgetMonth}`}</Copy>
              <Text
                style={{
                  color: t.ink,
                  fontSize: 30,
                  fontWeight: "600",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {formatMoney(totals ? totals.budgetCents / 100 : budget.allocatedTotal, "USD")}
              </Text>
              {!totals && (
                <Copy secondary>
                  {budget.status === "active"
                    ? "Your plan"
                    : budget.status === "proposed"
                      ? "Proposed, waiting for your approval"
                      : financeLabel(budget.status)}
                </Copy>
              )}
            </View>
            <ReadState query={spending}>
              {percent !== null && (
                <View
                  accessible
                  accessibilityLabel={
                    percent === null
                      ? "Budget spending unavailable"
                      : `${percent}% spent: ${formatMoney(spent, "USD")} of ${formatMoney((totals?.budgetCents ?? 0) / 100, "USD")}${spendingStatus ? `, ${spendingStatus}` : ""}`
                  }
                  style={{ alignItems: "center", gap: spacing.xs }}
                >
                  <View
                    style={{
                      width: 100,
                      height: 100,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Svg width={100} height={100} style={{ position: "absolute" }}>
                      <Circle cx={50} cy={50} r={43} stroke={t.line} strokeWidth={8} fill="none" />
                      {percent !== null && percent > 0 && (
                        <Circle
                          cx={50}
                          cy={50}
                          r={43}
                          stroke={ringColor}
                          strokeWidth={8}
                          fill="none"
                          strokeDasharray={`${2 * Math.PI * 43}`}
                          strokeDashoffset={2 * Math.PI * 43 * (1 - Math.min(percent, 100) / 100)}
                          strokeLinecap="round"
                          rotation={-90}
                          origin="50, 50"
                        />
                      )}
                    </Svg>
                    <Text style={{ color: t.ink, fontSize: 22, fontWeight: "600" }}>
                      {percent === null ? "—" : `${percent}%`}
                    </Text>
                    <Text style={{ color: t.secondary, fontSize: 12 }}>
                      {percent === null ? "Unavailable" : "spent"}
                    </Text>
                  </View>
                  {spendingStatus && percent !== null && (
                    <Text style={{ color: t.secondary, fontSize: 12 }}>{spendingStatus}</Text>
                  )}
                </View>
              )}
            </ReadState>
          </View>
        ) : (
          <EmptyRegion>No plan yet.</EmptyRegion>
        )}
      </ReadState>
      <View style={{ gap: spacing.lg, marginTop: spacing.sm }}>
        <ReadState
          query={{ ...combineReads(limits, carry.reads), configurationMissing: !timezone }}
        >
          {limits.data?.length ? (
            limits.data.map((item) => (
              <CategoryProgress
                key={item.budget.id}
                item={item}
                carried={carry.carriedFor(item.budget.category)}
              />
            ))
          ) : (
            <EmptyRegion>No category limits this month.</EmptyRegion>
          )}
        </ReadState>
      </View>
    </Card>
  );
}
