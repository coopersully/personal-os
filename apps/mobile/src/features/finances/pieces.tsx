import type { PropsWithChildren, ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { Icon, type IconName } from "../../components/icons";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { categoryIcon } from "./category-presentation";
import { formatMoney } from "./presentation";

type Theme = ReturnType<typeof useTheme>;

/** Which way money moved. Income is green with a plus, money out is red with a minus. */
export type MoneyDirection = "in" | "out" | "neutral";

export function moneyColor(t: Theme, direction: MoneyDirection) {
  return direction === "in" ? t.success : direction === "out" ? t.destructive : t.ink;
}

/** The amount as it is written beside a row: signed only when money moved in or out. */
export function signedMoney(
  value: number | null | undefined,
  currency: string | null | undefined,
  direction: MoneyDirection,
) {
  if (value == null || !Number.isFinite(value)) return formatMoney(value, currency);
  const amount = formatMoney(Math.abs(value), currency);
  return direction === "in" ? `+${amount}` : direction === "out" ? `−${amount}` : amount;
}

export function Amount({
  value,
  currency,
  direction,
  size = 15,
}: {
  value: number | null | undefined;
  currency: string | null | undefined;
  direction: MoneyDirection;
  size?: number;
}) {
  const t = useTheme();
  return (
    <Text
      numberOfLines={1}
      style={{
        color: moneyColor(t, direction),
        fontSize: size,
        fontWeight: "600",
        fontVariant: ["tabular-nums"],
      }}
    >
      {signedMoney(value, currency, direction)}
    </Text>
  );
}

export type BudgetState = "normal" | "high" | "over" | "unknown";

export function budgetColor(t: Theme, state: BudgetState) {
  return state === "over"
    ? t.destructive
    : state === "high"
      ? t.warning
      : state === "normal"
        ? workspaceColor(t, "finances")
        : t.secondary;
}

/** A budget category leads with its glyph alone, colored by how the category is doing. */
export function CategoryGlyph({ name, state }: { name: string; state: BudgetState }) {
  const t = useTheme();
  return (
    <View style={{ width: 28, height: 28, alignItems: "center", justifyContent: "center" }}>
      <Icon name={categoryIcon(name)} color={budgetColor(t, state)} size={28} />
    </View>
  );
}

/** A transaction leads with its category glyph in gray, inside a rounded-square outline. */
export function TransactionGlyph({
  category,
  icon,
}: {
  category?: string | null | undefined;
  icon?: IconName;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        width: 36,
        height: 36,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: t.line,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon
        name={icon ?? categoryIcon(category ?? "Uncategorized")}
        color={t.secondary}
        size={20}
      />
    </View>
  );
}

/**
 * A transaction inside something else, such as a decision: drawn the way it is drawn in a list,
 * glyph, merchant, account and day, signed amount, on its own inset so it reads as a record.
 */
export function TransactionRecord({
  icon,
  category,
  title,
  detail,
  amount,
  lines = 1,
}: {
  icon?: IconName;
  category?: string | null;
  title: string;
  detail: string;
  amount: { value: number; currency: string | null; direction: MoneyDirection };
  lines?: number;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        padding: spacing.md,
        borderRadius: radius.menu,
        backgroundColor: t.canvas,
      }}
    >
      <TransactionGlyph {...(icon ? { icon } : { category })} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={lines} style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>
          {title}
        </Text>
        <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 14 }}>
          {detail}
        </Text>
      </View>
      <Amount
        value={amount.value}
        currency={amount.currency}
        direction={amount.direction}
        size={16}
      />
    </View>
  );
}

/** A region with nothing in it, or one that could not load: no fill, a dotted outline. */
export function EmptyRegion({ children }: PropsWithChildren) {
  const t = useTheme();
  return (
    <View
      style={{
        borderWidth: 2,
        borderStyle: "dotted",
        borderColor: t.line,
        borderRadius: radius.panel,
        padding: spacing.lg,
        gap: spacing.sm,
      }}
    >
      {typeof children === "string" ? (
        <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>{children}</Text>
      ) : (
        children
      )}
    </View>
  );
}

export type StatusTone = "okay" | "warn" | "unknown";

function statusTint(t: Theme, tone: StatusTone) {
  if (tone === "okay") return { fill: t.dark ? "#1d3a2c" : "#e4f1e8", ink: t.success };
  if (tone === "warn") return { fill: t.dark ? "#3d3220" : "#fbf0d8", ink: t.warning };
  return { fill: t.surface, ink: t.secondary };
}

/** The answer at the top of Overview: a flat tint, a status badge, then the words. */
export function StatusCard({
  tone,
  headline,
  reason,
  children,
}: PropsWithChildren<{ tone: StatusTone; headline: string; reason?: string | null }>) {
  const t = useTheme();
  const tint = statusTint(t, tone);
  return (
    <View
      style={{
        backgroundColor: tint.fill,
        borderRadius: radius.panel,
        padding: spacing.lg,
        gap: spacing.md,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 24,
            backgroundColor: tint.ink,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon
            name={tone === "okay" ? "check" : tone === "warn" ? "attention" : "categoryCircleHelp"}
            color={t.dark ? "#18181b" : "#ffffff"}
            size={26}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text
            accessibilityRole="header"
            style={{ color: t.ink, fontSize: 24, fontWeight: "700" }}
          >
            {headline}
          </Text>
          {!!reason && (
            <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>{reason}</Text>
          )}
        </View>
      </View>
      {children}
    </View>
  );
}

/** A screen title with an optional control at its trailing edge. */
export function TitleRow({ title, trailing }: { title: string; trailing?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", minHeight: 44 }}>
      <Text
        accessibilityRole="header"
        style={{ flex: 1, color: t.ink, fontSize: 28, fontWeight: "700" }}
      >
        {title}
      </Text>
      {trailing}
    </View>
  );
}

export function RoundButton({
  icon,
  label,
  onPress,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={{
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: t.surface,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <Icon name={icon} color={t.secondary} size={20} />
    </Pressable>
  );
}

/** A section heading with an optional count or link at its trailing edge. */
export function Heading({
  title,
  count,
  action,
  actionLabel,
  onPress,
}: {
  title: string;
  count?: number | undefined;
  action?: string | undefined;
  /** Spoken name when the visible word alone is too short, such as "Add goal". */
  actionLabel?: string | undefined;
  onPress?: (() => void) | undefined;
}) {
  const t = useTheme();
  return (
    <View
      style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: spacing.sm }}
    >
      <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 19, fontWeight: "600" }}>
        {title}
      </Text>
      {!!count && (
        <View
          accessible
          accessibilityLabel={`${count} waiting`}
          style={{
            minWidth: 22,
            height: 22,
            paddingHorizontal: 6,
            borderRadius: 11,
            backgroundColor: workspaceColor(t, "finances"),
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: t.dark ? "#18181b" : "#ffffff", fontSize: 13, fontWeight: "700" }}>
            {count}
          </Text>
        </View>
      )}
      <View style={{ flex: 1 }} />
      {!!action && !!onPress && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          onPress={onPress}
          hitSlop={10}
        >
          <Text style={{ color: t.secondary, fontSize: 15 }}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

/** Today's date in the account's timezone, as `YYYY-MM-DD`. */
export function localToday(timezone: string | null | undefined, now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    ...(timezone ? { timeZone: timezone } : {}),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/**
 * A day as a person says it: "Today", "Yesterday", "Thursday" for the week ahead, a short date
 * otherwise. Days already past keep their weekday beside the date, so "Sat Dec 5" is not read as
 * the Saturday to come.
 */
export function dayWords(date: string, today: string) {
  const days = dayNumber(date) - dayNumber(today);
  const at = new Date(`${date}T00:00:00Z`);
  const format = (options: Intl.DateTimeFormatOptions) =>
    at.toLocaleDateString("en-US", { ...options, timeZone: "UTC" });
  if (days === 0) return "Today";
  if (days === -1) return "Yesterday";
  if (days === 1) return "Tomorrow";
  if (days > 1 && days < 7) return format({ weekday: "long" });
  if (days < -1 && days > -7)
    return `${format({ weekday: "short" })} ${format({ month: "short", day: "numeric" })}`;
  return format({ month: "short", day: "numeric" });
}

/** How far off a day is: "today", "tomorrow", "in 8 days". */
export function daysAway(date: string, today: string) {
  const days = dayNumber(date) - dayNumber(today);
  if (days <= 0) return "today";
  return days === 1 ? "tomorrow" : `in ${days} days`;
}
