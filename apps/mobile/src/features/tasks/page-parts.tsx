import { Children, type PropsWithChildren, type ReactNode } from "react";
import {
  type GestureResponderEvent,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { usePressFeedback } from "../../components/feedback-places";
import { InGroup } from "../../components/forms/in-group";
import { hairline } from "../../components/hairline";
import { useHoldMenu } from "../../components/hold-menu";
import { Icon, type IconName } from "../../components/icons";
import { Arrive, Pop } from "../../components/motion";
import type { RowAction } from "../../components/row-action-button";
import { RowPressable } from "../../components/row-pressable";
import { SwipeRow } from "../../components/swipe-row";
import { spacing, tabular, touchTarget, useTheme, withAlpha } from "../../theme";

/** The pieces the iPhone Tasks pages are built from. The browser keeps the shared form rows. */

/** Space beside a page's content on iPhone. */
export const pageSide = 18;

export function PageTitle({ title }: { title: string }) {
  const t = useTheme();
  return (
    <Text
      accessibilityRole="header"
      maxFontSizeMultiplier={1.6}
      style={{ color: t.ink, fontSize: 34, lineHeight: 38, fontWeight: "700", letterSpacing: -0.6 }}
    >
      {title}
    </Text>
  );
}

export function SectionTitle({ title }: { title: string }) {
  const t = useTheme();
  return (
    <Arrive style={{ marginTop: 10 }}>
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={1.6}
        style={{ color: t.ink, fontSize: 20, fontWeight: "700" }}
      >
        {title}
      </Text>
    </Arrive>
  );
}

/** Rows on one rounded surface, with a line between them. `plain` rows lie on the page itself. */
export function RowGroup({ plain = false, children }: PropsWithChildren<{ plain?: boolean }>) {
  const t = useTheme();
  if (plain)
    return (
      // A row's own side space hangs outside, so its words line up with the title above.
      <Arrive style={{ marginHorizontal: -spacing.lg }}>
        {Children.toArray(children).map((child, index) => (
          <View key={(child as { key?: string }).key ?? index}>
            <View
              style={{
                height: hairline,
                marginHorizontal: spacing.lg,
                backgroundColor: withAlpha(t.ink, 0.12),
              }}
            />
            <InGroup value>{child}</InGroup>
          </View>
        ))}
      </Arrive>
    );
  return (
    <Arrive
      style={{
        borderRadius: 20,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: t.surface,
      }}
    >
      {Children.toArray(children).map((child, index) => (
        <View
          key={(child as { key?: string }).key ?? index}
          style={
            index > 0 && {
              borderTopWidth: StyleSheet.hairlineWidth * 2,
              borderTopColor: withAlpha(t.ink, 0.08),
            }
          }
        >
          <InGroup value>{child}</InGroup>
        </View>
      ))}
    </Arrive>
  );
}

/** A solid patch of color with a white glyph, as wide as every other row's. */
export function Patch({
  icon,
  color,
  round = false,
}: {
  icon: IconName;
  color: string;
  round?: boolean;
}) {
  return (
    <View
      style={{
        width: 36,
        height: 36,
        borderRadius: round ? 18 : 11,
        borderCurve: "continuous",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: color,
      }}
    >
      <Icon name={icon} size={20} color="#ffffff" />
    </View>
  );
}

export type PageRowProps = {
  title: string;
  /** A finished task keeps its place, struck through. */
  done?: boolean;
  detail?: ReactNode;
  leading?: ReactNode;
  /** A control of its own at the start, such as `CheckCircle`. */
  check?: ReactNode;
  /** A control of its own at the end, such as `RowButton`. */
  trailing?: ReactNode;
  /** A small drawing of how the value moved, before it. */
  chart?: ReactNode;
  /** A value on the right: quiet when it is a fact, in ink when tapping changes it. */
  value?: string | undefined;
  action?: boolean;
  accessibilityLabel?: string;
  accessibilityValue?: string | undefined;
  accessibilityHint?: string | undefined;
  /** One short line, for a list read at a glance. It is still tall enough to tap. */
  compact?: boolean;
  /** The value is late: it takes the warning color. Its words say so too. */
  late?: boolean;
  disabled?: boolean;
  onPress?: ((event: GestureResponderEvent) => void) | undefined;
  /** Pressing and holding the row, or right-clicking it, opens these. */
  hold?: readonly RowAction[] | undefined;
  swipe?: { left?: RowAction | undefined; right?: RowAction | undefined } | undefined;
};

/** One row: something round or square, a title with a line under it, and one value. */
export function PageRow({
  title,
  done = false,
  detail,
  leading,
  check,
  trailing,
  chart,
  value,
  action = false,
  accessibilityLabel = title,
  accessibilityValue = value,
  accessibilityHint,
  compact = false,
  late = false,
  disabled = false,
  onPress,
  hold,
  swipe,
}: PageRowProps) {
  const t = useTheme();
  const { props: holding, menu, held } = useHoldMenu(title, disabled ? undefined : hold);
  // At accessibility sizes the value takes a line of its own, so the title keeps whole words.
  const large = useWindowDimensions().fontScale > 1.4;
  const fact = !!value && (
    <Text
      maxFontSizeMultiplier={1.6}
      style={{
        color: late ? t.warning : action ? t.ink : t.secondary,
        fontSize: compact ? 13 : 16,
        ...tabular,
      }}
    >
      {value}
    </Text>
  );
  const row = (
    <RowPressable
      {...holding}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={accessibilityValue ? { text: accessibilityValue } : undefined}
      {...(accessibilityHint ? { accessibilityHint } : {})}
      accessibilityState={{ disabled }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: trailing || check ? 1 : undefined,
        minHeight: compact ? touchTarget : 60,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        paddingLeft: check ? spacing.md : spacing.lg,
        paddingRight: trailing ? 0 : spacing.lg,
        paddingVertical: compact ? spacing.sm : spacing.md,
        opacity: pressed || held ? 0.6 : 1,
      })}
    >
      {leading}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          // The longest words in a row still fit on one line of a small iPhone.
          maxFontSizeMultiplier={1.6}
          style={{
            color: done ? t.secondary : t.ink,
            fontSize: 16,
            fontWeight: compact ? "400" : "500",
            textDecorationLine: done ? "line-through" : "none",
          }}
        >
          {title}
        </Text>
        {typeof detail === "string" ? (
          <Text
            maxFontSizeMultiplier={1.6}
            style={{ color: t.secondary, fontSize: 13, marginTop: 1 }}
          >
            {detail}
          </Text>
        ) : (
          detail
        )}
        {large && fact}
      </View>
      {chart}
      {!large && fact}
    </RowPressable>
  );
  // A control inside another control can't be reached with VoiceOver, so they sit side by side.
  const whole = (
    <>
      {trailing || check ? (
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          {check}
          {row}
          {trailing}
        </View>
      ) : (
        row
      )}
      {menu}
    </>
  );
  return swipe ? <SwipeRow {...swipe}>{whole}</SwipeRow> : whole;
}

/** One word at the end of a row that acts at once. */
export function RowButton({
  label,
  accessibilityLabel,
  disabled = false,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const feedback = usePressFeedback(label);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || feedback.busy, busy: feedback.busy }}
      aria-busy={feedback.busy}
      disabled={disabled || feedback.busy}
      onPress={feedback.press(onPress)}
      style={({ pressed }) => ({
        minHeight: touchTarget,
        minWidth: touchTarget,
        justifyContent: "center",
        paddingHorizontal: spacing.lg,
        opacity: disabled || feedback.busy || pressed ? 0.6 : 1,
      })}
    >
      <Text maxFontSizeMultiplier={1.6} style={{ color: t.ink, fontSize: 16 }}>
        {feedback.label}
      </Text>
    </Pressable>
  );
}

/** The round check at the start of a task. It fills with the workspace's color. */
export function CheckCircle({
  label,
  checked,
  compact = false,
  disabled = false,
  onPress,
}: {
  label: string;
  checked: boolean;
  /** Smaller, for a `compact` row. */
  compact?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const size = compact ? 20 : 24;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      // The circle is small; the whole left end of the row checks it.
      style={{
        width: 40,
        minHeight: touchTarget,
        alignSelf: "stretch",
        alignItems: "flex-end",
        justifyContent: "center",
      }}
    >
      <Pop
        on={checked}
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: checked ? 0 : 2,
          borderColor: withAlpha(t.ink, 0.22),
          backgroundColor: checked ? t.tasks : "transparent",
        }}
      >
        {checked && <Icon name="save" size={compact ? 13 : 16} color={t.white} />}
      </Pop>
    </Pressable>
  );
}

/** A small choice. The one that is on is ink, so it never depends on a color. */
export function PageChip({
  label,
  icon,
  on = false,
  raised = false,
  disabled = false,
  accessibilityLabel = label,
  onPress,
}: {
  label: string;
  icon?: IconName;
  on?: boolean;
  /** On a surface instead of the page, where the usual fill would not show. */
  raised?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
  onPress: () => void;
}) {
  const t = useTheme();
  const color = on ? t.canvas : t.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: on, disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6 }}
      style={({ pressed }) => ({
        minHeight: 32,
        borderRadius: 16,
        paddingHorizontal: spacing.md,
        paddingVertical: 6,
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        backgroundColor: on ? t.ink : raised ? t.canvas : t.surface,
        opacity: disabled ? 0.4 : pressed ? 0.6 : 1,
      })}
    >
      {icon && <Icon name={icon} size={16} filled={on} color={color} />}
      <Text style={{ color, fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}
export const chipWrap = { flexDirection: "row", flexWrap: "wrap", gap: 8, rowGap: 10 } as const;
