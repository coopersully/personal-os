import {
  type FinanceBudgetStatus,
  financeBudgetStatusNotes,
  hasFinanceBudgetRoom,
} from "@personal-os/domain";
import { router } from "expo-router";
import { Pressable, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { Icon } from "../../components/icons";
import { MeterFill } from "../../components/motion";
import { hasPictures } from "../../components/picture-screen";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { useCategoryIcon } from "./category-look";
import { budgetPace, categoryLabel } from "./category-presentation";
import { useFinance, useFinanceRead, useMonthSpending } from "./data";
import { monthName } from "./money-pictures";
import { financeLabel, formatLocalDate, formatMoney } from "./presentation";
import { spendingMonth } from "./spending-math";
import { Card, Copy, ReadState } from "./ui";

const usd = (amount: number) => formatMoney(amount, "USD");

/** The shared notes; the iPhone pages write their dates the way a person reads them. */
export function budgetNotes(item: FinanceBudgetStatus) {
  if (!hasPictures) return financeBudgetStatusNotes(item, usd);
  const { carry, evidence } = item;
  return financeBudgetStatusNotes(
    {
      ...item,
      ...(carry && {
        carry: {
          ...carry,
          provisionalMonths: carry.provisionalMonths.map((month) => monthName(month)),
        },
      }),
      ...(evidence?.through && {
        evidence: { ...evidence, through: formatLocalDate(evidence.through) },
      }),
    },
    usd,
  );
}

/** Why nohmi can't say what is left, or null when it can. The iPhone pages say it in words. */
export function roomUnknown(item: FinanceBudgetStatus) {
  if (hasFinanceBudgetRoom(item)) return null;
  if (!hasPictures) return "Room unavailable";
  const { evidence } = item;
  if (evidence && !evidence.through)
    return "This month hasn’t started, so there is nothing to compare yet.";
  if (evidence?.unsupportedCurrencies.length)
    return "Some spending is in another currency, so I can’t say what’s left.";
  return "Some of this month’s spending is still missing, so I can’t say what’s left.";
}

/** Each track compares spending with that category's own limit, not the whole plan. */
function CategoryProgress({
  item,
  shared,
}: {
  item: FinanceBudgetStatus;
  /** Notes true of every category, which the list says once. */
  shared: ReadonlySet<string>;
}) {
  const categoryIcon = useCategoryIcon();
  const carried = item.carry?.confirmed ?? 0;
  const label = item.evidence?.categoryLabel ?? item.budget.category;
  const t = useTheme();
  const room = item.budget.limit + carried;
  const remaining = item.remaining;
  const qualified = hasFinanceBudgetRoom(item);
  const notes = budgetNotes(item);
  const valid = qualified && Number.isFinite(item.spent) && Number.isFinite(room) && room > 0;
  const percent = valid ? Math.max(0, (item.spent / room) * 100) : 0;
  const { timezone } = useFinance();
  const pace = valid ? budgetPace(item.spent, room, timezone) : "unknown";
  const over = qualified && remaining < 0;
  const roomLabel = qualified
    ? `${formatMoney(Math.abs(remaining), "USD")} ${over ? "over" : "left"}`
    : hasPictures
      ? null
      : roomUnknown(item);
  const short = hasPictures ? t.warning : t.destructive;
  const color = over ? short : pace === "high" ? t.warning : workspaceColor(t, "finances");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${categoryLabel(label)}, ${formatMoney(item.spent, "USD")} ${qualified ? "spent" : hasPictures ? "spent so far" : "observed"}. ${roomLabel ?? "Room left is unknown"}. ${notes.join(" ")} View transactions and edit limit`}
      onPress={() =>
        router.push({
          pathname: "/finance-budget-category",
          params: { id: item.budget.id, month: item.budget.month },
        })
      }
      style={{ gap: spacing.sm, minHeight: 44 }}
    >
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "space-between",
          gap: spacing.sm,
        }}
      >
        <View
          style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, flexShrink: 1 }}
        >
          <Icon name={categoryIcon(label)} color={t.secondary} size={18} />
          <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600", flexShrink: 1 }}>
            {categoryLabel(label)}
          </Text>
        </View>
        {roomLabel && (
          <Text
            style={{
              color: over ? short : pace === "high" ? t.warning : t.secondary,
              fontSize: 14,
              fontVariant: ["tabular-nums"],
            }}
          >
            {roomLabel}
          </Text>
        )}
      </View>
      {valid && (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={`${categoryLabel(label)} spending`}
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
          <MeterFill
            percent={percent}
            style={{
              height: "100%",
              borderRadius: 5,
              backgroundColor: color,
            }}
          />
        </View>
      )}
      <Text style={{ color: t.secondary, fontSize: 14, fontVariant: ["tabular-nums"] }}>
        {qualified || hasPictures ? "" : "Observed · "}
        {formatMoney(item.spent, "USD")} {qualified || !hasPictures ? "" : "so far "}of{" "}
        {formatMoney(room, "USD")}
        {pace === "high" ? " · Pacing high" : ""}
      </Text>
      {carried > 0 ? (
        <Text style={{ color: t.secondary, fontSize: 13 }}>
          Includes {formatMoney(carried, "USD")} carried over
        </Text>
      ) : null}
      {notes
        .filter((note) => !shared.has(note))
        .map((note) => (
          <Text key={note} style={{ color: t.secondary, fontSize: 13 }}>
            {note}
          </Text>
        ))}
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
  const spending = useMonthSpending();
  // On iPhone, what is true of every category is said once by the list, not on each row.
  const rows = limits.data ?? [];
  const noted = rows.map(budgetNotes);
  const shared = new Set(
    hasPictures && rows.length > 1
      ? noted[0].filter((note) => noted.every((notes) => notes.includes(note)))
      : [],
  );
  const unknown = new Set(
    hasPictures ? rows.map(roomUnknown).filter((reason) => reason !== null) : [],
  );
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
    percent !== null && percent > 100
      ? hasPictures
        ? t.warning
        : t.destructive
      : workspaceColor(t, "finances");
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
                <Copy
                  secondary
                >{`${budget.status === "active" ? "" : budget.status === "proposed" ? "Proposal — not approved · " : `${financeLabel(budget.status)} · `}v${budget.version}`}</Copy>
              )}
            </View>
            <ReadState query={spending}>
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
            </ReadState>
          </View>
        ) : (
          <Copy secondary>No budget proposal yet.</Copy>
        )}
      </ReadState>
      <View style={{ gap: spacing.lg, marginTop: spacing.sm }}>
        <ReadState query={{ ...limits, configurationMissing: !timezone }}>
          {rows.length ? (
            <>
              {[...unknown].map((reason) => (
                <Copy key={reason} secondary>
                  {reason}
                </Copy>
              ))}
              {rows.map((item) => (
                <CategoryProgress key={item.budget.id} item={item} shared={shared} />
              ))}
              {[...shared].map((note) => (
                <Copy key={note} secondary>
                  {note}
                </Copy>
              ))}
            </>
          ) : (
            <Copy secondary>No category limits set for this month.</Copy>
          )}
        </ReadState>
      </View>
    </Card>
  );
}
