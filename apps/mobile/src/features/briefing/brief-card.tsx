import type { Goal } from "@personal-os/domain";
import { type ReactNode, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { CardHeaderActions } from "../../components/card-header-actions";
import { Collapsible } from "../../components/dashboard-ui";
import { Icon } from "../../components/icons";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { formatLocalDate } from "../finances/presentation";

function Disclosure({
  expanded,
  onPress,
  label,
  accessibilityLabel,
}: {
  expanded: boolean;
  onPress: () => void;
  label: string;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (expanded ? "Show less" : label)}
      aria-expanded={expanded}
      accessibilityState={{ expanded }}
      onPress={onPress}
      style={{
        minHeight: 44,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        marginTop: spacing.xs,
      }}
    >
      <Text style={{ flex: 1, color: t.secondary, fontSize: 13, fontWeight: "500" }}>
        {expanded ? "Show less" : label}
      </Text>
      <View style={{ transform: [{ rotate: expanded ? "-90deg" : "90deg" }] }}>
        <Icon name="chevron" size={14} color={t.secondary} />
      </View>
    </Pressable>
  );
}
export function BriefCard({
  title,
  headerColor,
  headerControl,
  subsection = false,
  moreCount,
  disclosureLabel,
  caption,
  children,
  details,
  footer,
}: {
  title: string;
  headerColor?: string;
  headerControl?: ReactNode;
  subsection?: boolean;
  moreCount?: number;
  disclosureLabel?: string;
  caption?: string;
  children: ReactNode;
  details?: ReactNode;
  footer?: ReactNode;
}) {
  const t = useTheme();
  const [expanded, setExpanded] = useState(false);
  const heading = (
    <>
      <Text
        numberOfLines={1}
        accessibilityRole="header"
        style={{ flex: 1, color: headerColor ?? t.secondary, fontSize: 14, fontWeight: "600" }}
      >
        {title}
      </Text>
      {caption && (
        <Text
          numberOfLines={1}
          style={{ color: t.secondary, fontSize: 12, textAlign: "right", maxWidth: "64%" }}
        >
          {caption}
        </Text>
      )}
    </>
  );
  const headerStyle = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: spacing.sm,
    minHeight: 28,
  };
  return (
    <View
      style={{
        borderRadius: radius.panel,
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.sm,
        paddingBottom: details && !expanded && !footer ? 0 : spacing.md,
        gap: spacing.xs,
      }}
    >
      <View style={headerStyle}>
        {heading}
        {headerControl}
        {!subsection && <CardHeaderActions />}
      </View>
      {children}
      {details && (
        <View>
          <Collapsible expanded={expanded}>{details}</Collapsible>
          <Disclosure
            label={disclosureLabel ?? (moreCount ? `Show ${moreCount} more` : "Show details")}
            accessibilityLabel={
              disclosureLabel ? (expanded ? "Hide breakdown" : disclosureLabel) : title + " details"
            }
            expanded={expanded}
            onPress={() => setExpanded(!expanded)}
          />
        </View>
      )}
      {footer}
    </View>
  );
}

export function BriefText({ text, prominent = false }: { text: string; prominent?: boolean }) {
  const t = useTheme();
  const [expanded, setExpanded] = useState(false);
  const firstSentence = text.match(/^.{40,150}?[.!?](?=\s)/s)?.[0];
  const prefix =
    text.length > 150 ? (firstSentence ?? text.slice(0, 145).replace(/\s+\S*$/, "")) : text;
  const remainder = text.slice(prefix.length).trim();
  const style = {
    fontSize: prominent ? 19 : 14,
    lineHeight: prominent ? 27 : 21,
    color: prominent ? t.ink : t.secondary,
  };
  return (
    <View style={{ marginBottom: prominent && remainder && !expanded ? -spacing.md : 0 }}>
      <Text style={style}>
        {expanded ? text : prefix}
        {!expanded && remainder && !firstSentence ? "…" : ""}
      </Text>
      {!!remainder && (
        <Disclosure label="Read more" expanded={expanded} onPress={() => setExpanded(!expanded)} />
      )}
    </View>
  );
}

export function GoalProgressCard({ goals, empty }: { goals: Goal[]; empty: string }) {
  const t = useTheme();
  const color = workspaceColor(t, "tasks");
  const [openId, setOpenId] = useState<string | null>(null);
  const ordered = [...goals].sort(
    (a, b) =>
      (a.targetDate ?? "9999").localeCompare(b.targetDate ?? "9999") ||
      a.title.localeCompare(b.title),
  );
  const row = (goal: Goal) => {
    const expanded = openId === goal.id;
    const hasDetails = Boolean(goal.description || goal.targetDate);
    return (
      <View key={goal.id} style={{ paddingVertical: spacing.xs }}>
        <Pressable
          accessibilityRole={hasDetails ? "button" : undefined}
          disabled={!hasDetails}
          accessibilityState={hasDetails ? { expanded } : {}}
          onPress={() => setOpenId(expanded ? null : goal.id)}
          style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 36 }}
        >
          <Text style={{ flex: 1, color: t.ink, fontSize: 14, fontWeight: "500" }}>
            {goal.title}
          </Text>
          <Text style={{ color, fontVariant: ["tabular-nums"] }}>{goal.progress}%</Text>
          {hasDetails && (
            <View style={{ transform: [{ rotate: expanded ? "-90deg" : "90deg" }] }}>
              <Icon name="chevron" color={t.secondary} size={14} />
            </View>
          )}
        </Pressable>
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={goal.title}
          aria-valuenow={goal.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          style={{ height: 3, borderRadius: 2, backgroundColor: color + "24", overflow: "hidden" }}
        >
          <View style={{ width: `${goal.progress}%`, height: "100%", backgroundColor: color }} />
        </View>
        {hasDetails && (
          <Collapsible expanded={expanded}>
            <View style={{ paddingTop: spacing.sm, gap: spacing.xs }}>
              {goal.targetDate && (
                <Text style={{ color: t.secondary, fontSize: 12 }}>
                  Target · {formatLocalDate(goal.targetDate)}
                </Text>
              )}
              {goal.description && (
                <Text style={{ color: t.secondary, lineHeight: 20 }}>{goal.description}</Text>
              )}
            </View>
          </Collapsible>
        )}
      </View>
    );
  };
  return (
    <BriefCard
      title="Goal progress"
      {...(ordered.some((goal) => goal.targetDate) ? { caption: "By target date" } : {})}
      moreCount={Math.max(0, ordered.length - 2)}
      details={ordered.length > 2 ? <View>{ordered.slice(2).map(row)}</View> : undefined}
    >
      {ordered.length ? ordered.slice(0, 2).map(row) : <BriefText text={empty} />}
    </BriefCard>
  );
}
