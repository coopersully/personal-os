import type { FinanceBudgetBucket } from "@personal-os/domain";
import { Stack } from "expo-router";
import { type PropsWithChildren, type ReactNode, useState } from "react";
import { Text, View } from "react-native";
import { Icon, type IconName } from "../../components/icons";
import { MeterFill } from "../../components/motion";
import { tabular, useTheme, withAlpha } from "../../theme";
import { MoreLine, SurfaceInput } from "../tasks/create-page";
import {
  type BudgetLead,
  type BudgetLine,
  type BudgetRow,
  barScale,
  budgetRows,
  lineCents,
} from "./budget-rows";
import { categoryIcon } from "./category-presentation";
import { AmountDrag, DiscloseLine, MoneyCreatePage } from "./create-page";
import { wholeMoney } from "./money-pictures";
import { moneyTone, namedIcon, SheetNote, SheetSection } from "./sheet";
import type { UsualSpending } from "./usual-spending";

/** The rows of the part being changed: its buckets and categories, and its goals or debts. */
export function leadRows(
  lines: readonly BudgetLine[],
  rows: readonly BudgetRow[],
  { rowIds, nameOf }: BudgetLead,
): BudgetRow[] {
  return [
    ...rows.filter((row) => row.rowIds.some((id) => rowIds.includes(id))),
    ...lines
      // The cushion is what the rest leaves, so it is never set by hand.
      .filter((line) => rowIds.includes(line.rowId) && !["spending", "buffer"].includes(line.kind))
      .map((line): BudgetRow => {
        const name = nameOf(line.rowId) ?? line.key;
        return {
          id: `line-${line.rowId}`,
          name,
          kind: "category",
          rowIds: [line.rowId],
          cents: lineCents(line),
          icon: namedIcon(name, line.kind === "debt" ? "wallet" : "target"),
        };
      }),
  ];
}

/** How the plan's spending compares with an ordinary month. */
export function budgetCompared(cents: number, usual: UsualSpending | null) {
  if (!usual) return "Drag a bar to change it";
  const change = Math.round(cents / 100) - Math.round(usual.totalCents / 100);
  return change
    ? `${wholeMoney(Math.abs(change))} ${change > 0 ? "more" : "less"} than you usually spend`
    : "What you usually spend";
}

const jobs = [
  ["savings", "savings"],
  ["goal", "goals"],
  ["debt", "debt"],
  ["buffer", "a cushion"],
] as const;

/** What the money outside the bars is for, or how far the bars run past the income. */
export function balanceWords(
  lines: readonly BudgetLine[],
  incomeCents: number,
  plannedCents: number,
) {
  if (!incomeCents) return null;
  if (plannedCents > incomeCents)
    return `That’s ${wholeMoney((plannedCents - incomeCents) / 100)} more than you have coming in. Lower a bar to use it.`;
  const others = lines.filter((line) => line.kind !== "spending" && Number(line.amount) > 0);
  if (!others.length) return null;
  const names = jobs.filter(([kind]) => others.some((line) => line.kind === kind));
  const total = others.reduce((sum, line) => sum + Number(line.amount), 0);
  return `Another ${wholeMoney(total)} is for ${joined(names.map(([, name]) => name))}.`;
}
const joined = (names: readonly string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];

/** One line of the budget: how much of the longest bar it fills, its icon, name and amount. */
export function BudgetBarFace({
  name,
  icon,
  amount,
  scale,
}: {
  name: string;
  icon: IconName;
  amount: number;
  scale: number;
}) {
  const t = useTheme();
  const text = { color: t.ink, fontSize: 16 };
  return (
    <View
      style={{
        minHeight: 50,
        borderRadius: 16,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: t.surface,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 8,
      }}
    >
      <MeterFill
        testID="budget-bar"
        percent={(amount / scale) * 100}
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          bottom: 0,
          backgroundColor: withAlpha(moneyTone.leaf, 0.3),
        }}
      />
      <Icon name={icon} size={20} color={t.ink} />
      <Text style={{ ...text, flex: 1, fontWeight: "500" }}>{name}</Text>
      <Text style={{ ...text, fontWeight: "700", ...tabular }}>{wholeMoney(amount)}</Text>
    </View>
  );
}

function BudgetBar({
  row,
  scale,
  disabled,
  onChange,
  onDone,
}: {
  row: BudgetRow;
  scale: number;
  disabled: boolean;
  onChange: (cents: number) => void;
  onDone: () => void;
}) {
  const amount = row.cents / 100;
  return (
    <AmountDrag
      label={row.name}
      value={amount}
      words={`${wholeMoney(amount)} a month`}
      max={scale}
      disabled={disabled}
      onChange={(value) => onChange(value * 100)}
      onDone={onDone}
    >
      <BudgetBarFace
        name={row.name}
        icon={row.icon ?? categoryIcon(row.name, undefined, row.kind)}
        amount={amount}
        scale={scale}
      />
    </AmountDrag>
  );
}

/** The month's budget on iPhone: one total and a bar to drag for each thing it pays for. */
export function BudgetPlanPhone({
  title,
  lines,
  buckets,
  usual,
  incomeCents,
  plannedCents,
  income,
  note,
  problem,
  open,
  pending,
  ready,
  onAmount,
  onIncome,
  onNote,
  onClose,
  onUse,
  conflict,
  lead,
  children,
}: PropsWithChildren<{
  title: string;
  lines: readonly BudgetLine[];
  buckets: readonly FinanceBudgetBucket[];
  usual: UsualSpending | null;
  incomeCents: number;
  plannedCents: number;
  /** What was typed for income nohmi does not know. Null when it is known. */
  income: string | null;
  note: string;
  problem: string | null;
  /** The whole editor starts open, so what has to be settled is in view. */
  open: boolean;
  pending: boolean;
  ready: boolean;
  onAmount: (rowIds: readonly number[], cents: number) => void;
  onIncome: (value: string) => void;
  onNote: (value: string) => void;
  onClose: () => void;
  onUse: () => void;
  /** The way out when the plan changed elsewhere. */
  conflict: ReactNode;
  /** The part of the plan the person tapped. Its lines come first, whatever kind they are. */
  lead: BudgetLead | null;
}>) {
  const t = useTheme();
  const spent = budgetRows(lines, buckets);
  const first = lead ? leadRows(lines, spent, lead) : [];
  const others = spent.filter((row) => !first.some((item) => item.id === row.id));
  const rows = [...first, ...others];
  // Set again when the finger lifts, so the bars never move under it.
  const [scale, setScale] = useState(() => barScale(rows));
  const full = Math.max(scale, ...rows.map((row) => row.cents / 100));
  const [noted, setNoted] = useState(false);
  const [more, setMore] = useState(open);
  const spending = spent.reduce((sum, row) => sum + row.cents, 0);
  const balance = balanceWords(lines, incomeCents, plannedCents);
  const bar = (row: BudgetRow) => (
    <BudgetBar
      key={row.id}
      row={row}
      scale={full}
      disabled={pending}
      onChange={(cents) => onAmount(row.rowIds, cents)}
      onDone={() => setScale(barScale(rows))}
    />
  );
  return (
    <MoneyCreatePage
      title={title}
      onClose={onClose}
      action={{ label: "Use this budget", disabled: !ready || pending, onPress: onUse }}
    >
      {/* A swipe back would leave without asking about the changes. */}
      <Stack.Screen options={{ gestureEnabled: false }} />
      <View style={{ gap: 2 }}>
        <Text
          adjustsFontSizeToFit
          numberOfLines={1}
          maxFontSizeMultiplier={1.3}
          style={{
            color: t.ink,
            fontSize: 44,
            fontWeight: "700",
            letterSpacing: -1.6,
            ...tabular,
          }}
        >
          {wholeMoney(spending / 100)}
        </Text>
        <Text style={{ color: t.secondary, fontSize: 16 }}>{budgetCompared(spending, usual)}</Text>
      </View>
      {conflict}
      {income !== null && (
        <SurfaceInput
          label="What you bring home each month"
          editable={!pending}
          keyboardType="decimal-pad"
          placeholder="4200"
          value={income}
          onChangeText={onIncome}
        />
      )}
      {first.length > 0 && lead ? (
        <>
          <SheetSection title={lead.title}>{first.map(bar)}</SheetSection>
          {others.length > 0 && (
            <SheetSection title="Everything else">{others.map(bar)}</SheetSection>
          )}
        </>
      ) : (
        <View style={{ gap: 12 }}>{rows.map(bar)}</View>
      )}
      {balance && <SheetNote>{balance}</SheetNote>}
      {problem && more && <SheetNote>{problem}</SheetNote>}
      {noted ? (
        <SurfaceInput
          label="Note"
          multiline
          editable={!pending}
          maxLength={4000}
          placeholder="Why this plan"
          value={note}
          onChangeText={onNote}
        />
      ) : (
        <DiscloseLine label="Add a note" onPress={() => setNoted(true)} />
      )}
      {more ? children : <MoreLine onPress={() => setMore(true)} />}
    </MoneyCreatePage>
  );
}
