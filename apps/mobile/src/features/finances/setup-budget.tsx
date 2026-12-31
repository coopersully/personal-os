import type {
  FinanceBudgetAllocation,
  FinanceBudgetLineGroup,
  FinanceBudgetVersion,
  FinanceGoal,
  FinanceSetupDraft,
  FinancesWorkspacePreferences,
} from "@personal-os/domain";
import { setupGoalProgress } from "@personal-os/domain";
import { router } from "expo-router";
import { type ReactNode, useEffect } from "react";
import { Linking, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { inOwnApp } from "../../navigation/app-words";
import { spacing, useTheme } from "../../theme";
import { useFinanceRead } from "./data";
import { formatMoney } from "./presentation";
import {
  financeSetupInk,
  financeSetupTint,
  Hint,
  Lead,
  Line,
  Page,
  type PageProps,
  Stack,
  TextButton,
} from "./setup-pieces";

type Common = Omit<PageProps, "title" | "next" | "nextLabel" | "children">;

/** One line of the budget setup drafts: a bill or spending category, or a goal. */
export type BudgetLine = {
  key: string;
  name: string;
  group: FinanceBudgetLineGroup;
  cents: number;
  reason: string;
  categoryId?: string;
  goalId?: string;
  /** A monthly set-aside for a yearly or quarterly bill. */
  setAside?: boolean;
  obligationId?: string;
};

/** Monthly cents for the plan, or null when pay is unknown or does not cover it. */
export function planNumbers(draft: FinanceSetupDraft, flexibleCents: number | null) {
  const income = draft.plan.incomeMonthlyCents;
  if (
    draft.unavailableReason ||
    draft.plan.billsMonthlyCents === null ||
    income === null ||
    flexibleCents === null
  )
    return null;
  const buffer = income - draft.plan.billsMonthlyCents - flexibleCents;
  if (buffer < 0) return null;
  return { income, bills: draft.plan.billsMonthlyCents, flexible: flexibleCents, buffer };
}
export type PlanNumbers = NonNullable<ReturnType<typeof planNumbers>>;

/** Splits `total` cents by `weights` so the parts are whole cents that add up exactly. */
function spread(total: number, weights: readonly number[]) {
  const sum = weights.reduce((acc, value) => acc + value, 0);
  if (total <= 0) return weights.map(() => 0);
  if (sum <= 0) return null;
  const exact = weights.map((weight) => (total * weight) / sum);
  const parts = exact.map(Math.floor);
  let left = total - parts.reduce((acc, value) => acc + value, 0);
  const order = exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    parts[index] = (parts[index] ?? 0) + 1;
    left -= 1;
  }
  return parts;
}

const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
const monthName = (date: string, withYear = true) =>
  new Date(`${date.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString(undefined, {
    month: withYear ? "short" : "long",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
const priorityRank = { high: 0, medium: 1, low: 2 } as const;

/**
 * What a goal needs each month to reach its target by its date, or null when it has no date or
 * nothing left to save. A goal due this month or earlier needs everything left now.
 */
export function goalMonthlyCents(goal: FinanceGoal, asOf: string, start = asOf) {
  if (goal.status !== "active" || !goal.deadline) return null;
  const progress = setupGoalProgress(goal, asOf);
  if (progress.state !== "applicable") return null;
  const remaining = Math.round(goal.targetAmount * 100) - progress.amountCents;
  if (remaining <= 0) return null;
  const months = Math.max(monthIndex(goal.deadline) - monthIndex(start), 1);
  return Math.ceil(remaining / months);
}

/** Explain every exclusion in the preview and persist the same reasons on the budget. */
export function goalExclusions(
  goals: readonly FinanceGoal[] | null,
  asOf: string,
  lines: readonly BudgetLine[],
) {
  if (goals === null) return ["Goals couldn’t load. This plan sets nothing aside for goals."];
  const funded = new Set(lines.map((line) => line.goalId));
  return goals.flatMap((goal) => {
    if (goal.status !== "active" || funded.has(goal.id)) return [];
    if (!goal.deadline)
      return [`${goal.name} has no target date, so it has no monthly contribution.`];
    const progress = setupGoalProgress(goal, asOf);
    if (progress.state === "unknown") {
      const why =
        progress.reason === "currency_mismatch"
          ? "progress is in another currency"
          : progress.reason === "future_as_of"
            ? "the progress date is in the future"
            : "current progress isn’t confirmed";
      return [`No contribution for ${goal.name} because ${why}.`];
    }
    return [
      progress.amountCents >= Math.round(goal.targetAmount * 100)
        ? `${goal.name} has reached its target.`
        : `No money remains for ${goal.name} after higher-priority spending and goals.`,
    ];
  });
}

/** Keep-in-mind answers from setup that change the budget, each by a rule its reason states. */
export const budgetNotes = {
  delivery: "I overspend on food delivery",
  renewals: "I forget yearly renewals",
  income: "My income changes",
} as const;
/** The share taken off delivery and dining when the person says they overspend there. */
export const deliveryTrim = 0.1;
const deliveryCategory = /\b(dining|restaurants?|food delivery|delivery|take-?out|fast food)\b/i;
const said = (notes: readonly string[], note: string) =>
  notes.some((value) => value.trim().toLowerCase() === note.toLowerCase());

export type BudgetOptions = {
  /** The month the budget starts, YYYY-MM; goals are paced from its first day. */
  start?: string;
  /** What the person asked nohmi to keep in mind. */
  notes?: readonly string[];
};

/**
 * The budget's lines: yearly and quarterly bills as monthly set-asides, the other bills as fixed
 * lines and the flexible amount split by how the person spends in each category, then goals funded
 * in priority order from what's left. Whatever remains is the buffer. A keep-in-mind answer only
 * changes a line by a stated rule, and the line's reason says so. Null when a non-zero total has
 * no categorized spending to split it by.
 */
export function budgetLines(
  draft: FinanceSetupDraft,
  numbers: PlanNumbers,
  goals: readonly FinanceGoal[],
  { start, notes = [] }: BudgetOptions = {},
) {
  const rows = draft.plan.categories;
  const setAsides = draft.plan.setAsides.filter((row) => row.monthlyCents > 0);
  const setAsideCents = Math.min(
    numbers.bills,
    setAsides.reduce((total, row) => total + row.monthlyCents, 0),
  );
  const bills = spread(
    numbers.bills - setAsideCents,
    rows.map((row) => row.billsMonthlyCents),
  );
  const flexible = spread(
    numbers.flexible,
    rows.map((row) => row.flexibleMonthlyCents),
  );
  if (!bills || !flexible) return null;
  const currency = draft.currencyCode;
  const basis = draft.plan.basisMonths;
  const flexibleReason =
    numbers.flexible === draft.plan.flexibleMonthlyCents && basis
      ? `Your average over ${basis} ${basis === 1 ? "month" : "months"}`
      : "Your share of the flexible amount you set";
  const lines: BudgetLine[] = [];
  const renewals = said(notes, budgetNotes.renewals);
  for (const row of setAsides)
    lines.push({
      key: `${row.name} set-aside`,
      name: `${row.name} set-aside`,
      group: "fixed",
      setAside: true,
      obligationId: row.billId,
      cents: row.monthlyCents,
      reason: [
        `${formatMoney(row.amountCents / 100, currency)} ${row.cadence === "yearly" ? "a year" : "every 3 months"}${row.nextDate ? `, next due ${monthName(row.nextDate)}` : ""}. Set aside each month so it’s ready.`,
        renewals ? "You said you forget yearly renewals." : null,
      ]
        .filter(Boolean)
        .join(" "),
      ...(row.categoryId ? { categoryId: row.categoryId } : {}),
    });
  rows.forEach((row, index) => {
    const cents = bills[index] ?? 0;
    if (cents > 0)
      lines.push({
        key: (flexible[index] ?? 0) > 0 ? `${row.name} bills` : row.name,
        name: row.name,
        group: "fixed",
        cents,
        // Bills nohmi couldn't categorize are shared across categories; say so when it happens.
        reason:
          cents > row.billsMonthlyCents
            ? `${formatMoney(row.billsMonthlyCents / 100, currency)} in bills here, plus a share of bills without a category`
            : "Your confirmed bills",
        categoryId: row.categoryId,
      });
  });
  const delivery = said(notes, budgetNotes.delivery);
  let trimmed = 0;
  rows.forEach((row, index) => {
    const average = flexible[index] ?? 0;
    if (average <= 0) return;
    const cut =
      delivery && deliveryCategory.test(row.name) ? Math.round(average * deliveryTrim) : 0;
    trimmed += cut;
    lines.push({
      key: row.name,
      name: row.name,
      group: "flexible",
      cents: average - cut,
      reason: cut
        ? `${flexibleReason} was ${formatMoney(average / 100, currency)}. You said you overspend on food delivery, so this is ${Math.round(deliveryTrim * 100)}% less; the rest goes to goals or the buffer.`
        : flexibleReason,
      categoryId: row.categoryId,
    });
  });
  // What a keep-in-mind answer took off a line goes to goals first, then the buffer.
  let left = numbers.buffer + trimmed;
  const funded = goals
    .flatMap((goal) => {
      const need = goalMonthlyCents(goal, draft.asOf, start ? `${start}-01` : draft.asOf);
      return need === null ? [] : [{ goal, need }];
    })
    .sort(
      (a, b) =>
        priorityRank[a.goal.priority] - priorityRank[b.goal.priority] ||
        (a.goal.deadline ?? "").localeCompare(b.goal.deadline ?? ""),
    );
  for (const { goal, need } of funded) {
    if (left <= 0) break;
    const cents = Math.min(need, left);
    left -= cents;
    const target = `${formatMoney(goal.targetAmount, currency)} by ${monthName(goal.deadline as string)}`;
    lines.push({
      key: goal.name,
      name: goal.name,
      group: "saving",
      cents,
      reason:
        cents < need
          ? `${target} needs ${formatMoney(need / 100, currency)} a month; this is what’s left`
          : target,
      goalId: goal.id,
    });
  }
  const taken = new Set<string>(["Buffer"]);
  for (const line of lines) {
    let key = line.key.slice(0, 110);
    for (let n = 2; taken.has(key); n += 1) key = `${line.key.slice(0, 110)} ${n}`;
    taken.add(key);
    line.key = key;
  }
  const bufferReason = said(notes, budgetNotes.income)
    ? "What’s left after bills, spending and goals. You said your income changes, so keep this as a cushion."
    : defaultBufferReason;
  return { lines, buffer: left, bufferReason };
}

const defaultBufferReason = "What’s left after bills, spending and goals";

/** The budget allocations for these lines, each with its reason and group. */
export function budgetAllocations(
  lines: readonly BudgetLine[],
  buffer: number,
  bufferReason: string = defaultBufferReason,
) {
  return [
    ...lines.map((line) =>
      line.goalId
        ? {
            key: line.key,
            kind: "goal" as const,
            goalId: line.goalId,
            amount: line.cents / 100,
            description: line.reason,
            group: line.group,
          }
        : {
            key: line.key,
            kind: "spending" as const,
            categoryId: line.categoryId,
            amount: line.cents / 100,
            description: line.reason,
            group: line.group,
            ...(line.setAside ? { setAside: true } : {}),
            ...(line.obligationId ? { obligationId: line.obligationId } : {}),
          },
    ),
    ...(buffer > 0
      ? [
          {
            key: "Buffer",
            kind: "buffer" as const,
            amount: buffer / 100,
            description: bufferReason,
          },
        ]
      : []),
  ];
}

/** Which part of the budget an allocation belongs to, from its group or else its kind. */
export function groupOf(allocation: FinanceBudgetAllocation): FinanceBudgetLineGroup | null {
  if (allocation.group) return allocation.group;
  if (allocation.kind === "spending") return "flexible";
  if (allocation.kind === "debt") return "fixed";
  if (allocation.kind === "goal" || allocation.kind === "savings") return "saving";
  return null;
}

/** A budget's lines as setup shows them, from a saved version such as one made with Claude. */
export function versionLines(version: FinanceBudgetVersion) {
  const lines: BudgetLine[] = [];
  let buffer = 0;
  let bufferReason = defaultBufferReason;
  for (const allocation of version.allocations) {
    const group = groupOf(allocation);
    const cents = Math.round(allocation.amount * 100);
    if (!group) {
      buffer += cents;
      if (allocation.kind === "buffer" && allocation.description)
        bufferReason = allocation.description;
    } else
      lines.push({
        key: allocation.key,
        name: allocation.key,
        group,
        cents,
        reason: allocation.description ?? "",
        ...(allocation.kind === "spending" && allocation.categoryId
          ? { categoryId: allocation.categoryId }
          : {}),
        ...(allocation.kind === "spending" && allocation.setAside ? { setAside: true } : {}),
        ...(allocation.kind === "spending" && allocation.obligationId
          ? { obligationId: allocation.obligationId }
          : {}),
        ...((allocation.kind === "goal" || allocation.kind === "savings") && allocation.goalId
          ? { goalId: allocation.goalId }
          : {}),
      });
  }
  return { lines, buffer, bufferReason };
}

const sum = (lines: readonly BudgetLine[]) => lines.reduce((total, line) => total + line.cents, 0);

function Kicker({ children }: { children: ReactNode }) {
  const t = useTheme();
  return (
    <Text
      accessibilityRole="header"
      style={{ color: t.secondary, fontSize: 13, fontWeight: "700", letterSpacing: 0.4 }}
    >
      {children}
    </Text>
  );
}

/** The rules rows for the person's rollover settings, in the words setup shows them. */
export function budgetRuleRows(
  preferences: FinancesWorkspacePreferences,
  goals: readonly FinanceGoal[] = [],
) {
  const carries = (mode: string) => mode === "carry_over";
  const goal = goals.find(
    (row) => row.id === preferences.financeRolloverLeftoverGoalId && row.status === "active",
  );
  const leftoverToGoal = preferences.financeRolloverLeftover === "goal";
  const day = preferences.financeCheckInDay;
  return [
    {
      title: "Everyday money left over",
      detail: carries(preferences.financeRolloverFlexible)
        ? "Adds to the same line next month"
        : "Starts fresh each month",
      value: carries(preferences.financeRolloverFlexible) ? "Carries over" : "Resets",
    },
    {
      title: "Goals",
      detail: carries(preferences.financeRolloverGoals)
        ? "What you’ve saved stays saved"
        : "Unspent goal money joins the rest left over",
      value: carries(preferences.financeRolloverGoals) ? "Carry over" : "Reset",
    },
    {
      title: "Set-asides",
      detail: carries(preferences.financeRolloverSetAsides)
        ? "Money kept each month for yearly and quarterly bills keeps building"
        : "Start fresh each month",
      value: carries(preferences.financeRolloverSetAsides) ? "Carry over" : "Reset",
    },
    {
      title: "Everything else left over",
      detail: leftoverToGoal
        ? goal
          ? "Goes to your goal at month end"
          : "Your goal is gone, so it goes to savings for now"
        : "Goes to savings at month end",
      value: goal && leftoverToGoal ? goal.name : "Savings",
    },
    {
      title: "If a month runs over",
      detail:
        preferences.financeRolloverOverrun === "protect_goals"
          ? "Taken from the buffer, then everyday spending. Goals are never touched."
          : "Taken from the buffer, then everyday spending, then your least important goals",
      value: preferences.financeRolloverOverrun === "protect_goals" ? "Goals safe" : "Lowest first",
    },
    {
      title: "Weekly check-in",
      detail: "The day nohmi starts counting your week’s spending",
      value: `${day.slice(0, 1).toUpperCase()}${day.slice(1)}`,
    },
  ];
}

/** How the budget behaves, from the person's own rollover settings. */
export function BudgetRulesStep({ common, next }: { common: Common; next: () => void }) {
  const settings = useFinanceRead(["workspace-settings"], (api) =>
    api.getWorkspaceSettings("finances"),
  );
  const goals = useFinanceRead(["goals"], (api) => api.listFinanceGoals());
  const { isError, refetch } = settings;
  useEffect(() => {
    if (!isError) return;
    actionToast("Your rollover settings didn’t load").problem({
      id: "budget-rules",
      action: { label: "Try again", onClick: () => void refetch() },
    });
  }, [isError, refetch]);
  return (
    <Page {...common} title="How it works" next={next} nextLabel="Next">
      <Lead>How your budget works</Lead>
      <Hint>
        Next, nohmi makes you a budget. These are the rules it follows when a month ends with money
        left over, or runs out. There’s nothing to fill in.
      </Hint>
      <Stack>
        <Line
          title="Every dollar gets a job"
          detail="Your pay is split into bills, everyday spending and goals. What’s left is your buffer, extra room for surprises."
          value="On"
        />
        {settings.data &&
          budgetRuleRows(
            settings.data.preferences,
            goals.data?.outcome === "completed" ? goals.data.data : [],
          ).map((row) => <Line key={row.title} {...row} />)}
      </Stack>
      <Hint>Never borrows from next month. Bills and set-asides never cover an overspend.</Hint>
      <Hint>Change any of these in {inOwnApp("finances", "Settings", "Settings › Finances")}.</Hint>
    </Page>
  );
}

/** Fixed, flexible and goal lines in their groups, each with its reason, then the buffer. */
export function BudgetGroups({
  lines,
  buffer,
  bufferReason = defaultBufferReason,
  currency,
}: {
  lines: readonly BudgetLine[];
  buffer: number;
  bufferReason?: string;
  currency: string | null;
}) {
  const money = (cents: number) => formatMoney(cents / 100, currency);
  const groups = [
    { group: "fixed", label: "Fixed" },
    { group: "flexible", label: "Flexible" },
    { group: "saving", label: "Goals" },
  ] as const;
  return (
    <>
      {groups.map(({ group, label }) => {
        const rows = lines.filter((line) => line.group === group);
        if (!rows.length) return null;
        return (
          <View key={group} style={{ gap: spacing.sm }}>
            <Kicker>{`${label} · ${money(sum(rows))}`}</Kicker>
            <Stack>
              {rows.map((line) => (
                <Line
                  key={line.key}
                  title={line.name}
                  detail={line.reason}
                  value={money(line.cents)}
                />
              ))}
            </Stack>
          </View>
        );
      })}
      {buffer > 0 && (
        <Stack>
          <Line title="Buffer" detail={bufferReason} value={money(buffer)} />
        </Stack>
      )}
    </>
  );
}

/** What the person's own Claude is asked to do with the nohmi connector. */
export function claudeBudgetPrompt(month: string) {
  return [
    `Help me make my nohmi budget for ${monthName(`${month}-01`, false)} ${month.slice(0, 4)}.`,
    "Use the nohmi connector to read my pay, bills, spending by category, goals and the notes in my financial profile, and ask me what you need to know.",
    `When we agree, propose it with create_finance_budget for ${month}: bills in the fixed group, everyday spending in flexible, goals in saving, and a short reason on every line.`,
    "Don’t approve it. I’ll review and approve it in the nohmi app.",
  ].join(" ");
}

/** Opens the person's own Claude with the budget prompt. */
export function continueWithClaude(month: string) {
  const url = `https://claude.ai/new?q=${encodeURIComponent(claudeBudgetPrompt(month))}`;
  void Linking.openURL(url).catch(() => actionToast("Couldn’t open Claude.").error());
}

export function ContinueWithClaude({ month }: { month: string }) {
  return <TextButton label="Continue with Claude" onPress={() => continueWithClaude(month)} />;
}

/** A budget the person made with Claude during setup, waiting to be continued or set aside. */
export function ClaudeBudgetStep({
  common,
  version,
  currency,
  startOver,
  next,
}: {
  common: Common;
  version: FinanceBudgetVersion;
  currency: string | null;
  startOver: () => void;
  next: () => void;
}) {
  const t = useTheme();
  const { lines, buffer } = versionLines(version);
  const money = (cents: number) => formatMoney(cents / 100, currency);
  const groups = [
    { group: "fixed", label: "Fixed" },
    { group: "flexible", label: "Flexible" },
    { group: "saving", label: "Goals" },
  ] as const;
  const made = new Date(version.createdAt).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <Page
      {...common}
      title="Your budget"
      secondary={startOver}
      secondaryLabel="Start over"
      next={next}
      nextLabel="Continue"
    >
      <Text
        style={{
          alignSelf: "flex-start",
          color: financeSetupInk(t),
          backgroundColor: financeSetupTint(t),
          borderRadius: 999,
          paddingHorizontal: 10,
          paddingVertical: 3,
          fontSize: 13,
          fontWeight: "700",
          overflow: "hidden",
        }}
      >
        {`From Claude · ${made}`}
      </Text>
      <Lead>Use the budget you made with Claude?</Lead>
      <Stack>
        {groups.map(({ group, label }) => {
          const rows = lines.filter((line) => line.group === group);
          if (!rows.length) return null;
          return (
            <Line
              key={group}
              title={label}
              detail={
                group === "saving"
                  ? rows.map((line) => line.name).join(", ")
                  : `${rows.length} ${rows.length === 1 ? "line" : "lines"}`
              }
              value={money(sum(rows))}
            />
          );
        })}
        {buffer > 0 && <Line title="Buffer" detail="Not given a job yet" value={money(buffer)} />}
      </Stack>
      <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>
        Saved from your Claude chat. You approve it on the next page.
      </Text>
    </Page>
  );
}

/** Which lines nohmi can follow from bank data, shown before the budget is approved. */
export function TrackStep({
  common,
  lines,
  buffer,
  month,
  approve,
  goalNotes = [],
  skip,
}: {
  common: Common;
  lines: readonly BudgetLine[];
  buffer: number;
  month: string;
  approve: () => void;
  goalNotes?: readonly string[];
  skip: () => void;
}) {
  const t = useTheme();
  const names = (rows: readonly BudgetLine[]) => {
    const unique = [...new Set(rows.map((line) => line.name))];
    return unique.length > 4
      ? `${unique.slice(0, 3).join(", ")} and ${unique.length - 3} more`
      : unique.join(", ");
  };
  const sorted = lines.filter((line) => line.group !== "saving" && line.categoryId);
  const unsorted = lines.filter((line) => line.group !== "saving" && !line.categoryId);
  const goals = lines.filter((line) => line.group === "saving");
  const row = (key: string, title: string, detail: string, ok: boolean) => (
    <View key={key} style={{ flexDirection: "row", gap: spacing.md, alignItems: "center" }}>
      <Icon
        name={ok ? "check" : "attention"}
        size={20}
        color={ok ? financeSetupInk(t) : t.secondary}
      />
      <View style={{ flex: 1 }}>
        <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{title}</Text>
        <Text style={{ color: t.secondary, fontSize: 14, lineHeight: 19 }}>{detail}</Text>
      </View>
    </View>
  );
  return (
    <Page
      {...common}
      title="Your budget"
      secondary={skip}
      secondaryLabel="Skip for now"
      next={approve}
      nextLabel="Approve budget"
    >
      <Lead>Approve this budget?</Lead>
      <Hint>
        This is what nohmi can follow by itself once you approve. It compares your charges with each
        part of the budget and tells you when one is running over.
      </Hint>
      {goalNotes.map((note) => (
        <Hint key={note}>{note}</Hint>
      ))}
      <Stack>
        {sorted.length > 0 &&
          row("sorted", names(sorted), "Tracked from the charges nohmi sorts into them", true)}
        {goals.length > 0 &&
          row("goals", names(goals), "Tracked from the progress you confirm on each goal", true)}
        {unsorted.map((line) =>
          row(
            `unsorted:${line.key}`,
            line.name,
            "Has no category, so nohmi can’t follow it from bank data",
            false,
          ),
        )}
        {buffer > 0 &&
          row("buffer", "Buffer", "Not spent on purpose, so there’s nothing to track", true)}
      </Stack>
      <Hint>
        {`Approving makes this your budget from ${monthName(`${month}-01`, false)}. Change it any time from Plan.`}
      </Hint>
    </Page>
  );
}

/** A plain page of what nohmi does on its own, what it asks first, and what it never does. */
export function DoesStep({ common, next }: { common: Common; next: () => void }) {
  const t = useTheme();
  const item = (icon: "check" | "categoryCircleHelp" | "cancel", text: string) => (
    <View key={text} style={{ flexDirection: "row", gap: spacing.md, alignItems: "flex-start" }}>
      <Icon name={icon} size={20} color={financeSetupInk(t)} />
      <Text style={{ flex: 1, color: t.ink, fontSize: 16, lineHeight: 22 }}>{text}</Text>
    </View>
  );
  return (
    <Page
      {...common}
      title="What nohmi does"
      secondary={() => router.push("/settings/finances")}
      secondaryLabel="Change"
      next={next}
      nextLabel="Got it"
    >
      <View style={{ gap: spacing.sm }}>
        <Lead>What nohmi does with your money info</Lead>
        <Hint>There’s nothing to answer here. Tap Change to adjust any of it.</Hint>
        <Kicker>On its own</Kicker>
        {item("check", "Syncs charges and balances from the accounts you linked.")}
        {item("check", "Sorts charges it’s sure about. Unsure ones wait for you.")}
      </View>
      <View style={{ gap: spacing.sm }}>
        <Kicker>Asks you first</Kicker>
        {item("categoryCircleHelp", "Budget changes and new rules.")}
      </View>
      <View style={{ gap: spacing.sm }}>
        <Kicker>Never</Kicker>
        {item("cancel", "Moves money, pays bills, or signs in to your bank.")}
      </View>
    </Page>
  );
}
