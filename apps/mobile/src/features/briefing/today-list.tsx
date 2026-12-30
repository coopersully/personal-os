import type { TodayGlanceWorkspace } from "@personal-os/domain";
import { Children, type PropsWithChildren, type ReactNode } from "react";
import { Platform, Pressable, Text, useWindowDimensions, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { Icon, type IconName } from "../../components/icons";
import { Arrive } from "../../components/motion";
import { RowPressable } from "../../components/row-pressable";
import { separatorWidth } from "../../components/separator";
import { spacing, tabular, useTheme } from "../../theme";

const GROUP_RADIUS = 20;
const heading = { fontSize: 20, fontWeight: "700", letterSpacing: -0.2 } as const;

export const workspaceIcon: Record<TodayGlanceWorkspace, IconName> = {
  tasks: "tasks",
  calendar: "calendar",
  mail: "mail",
  finances: "finances",
};

/** A section of Today. Render it only with something under it: a title never stands alone. */
export function TodaySection({
  title,
  aside,
  plain = false,
  fold,
  children,
}: PropsWithChildren<{
  title: string;
  /** Quiet text beside the title, such as "1 of 2". */
  aside?: string | null;
  /** Leaves out the shared surface, for content with its own cards. */
  plain?: boolean;
  /** Makes the title a button that shows and hides what is under it. */
  fold?: { open: boolean; toggle: () => void };
}>) {
  const t = useTheme();
  const count = !!aside && (
    <Text maxFontSizeMultiplier={1.6} style={[tabular, { color: t.secondary, fontSize: 15 }]}>
      {aside}
    </Text>
  );
  return (
    <Arrive style={{ gap: 10 }}>
      {fold ? (
        <View accessibilityRole="header">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={[title, aside].filter(Boolean).join(", ")}
            accessibilityState={{ expanded: fold.open }}
            aria-expanded={fold.open}
            onPress={fold.toggle}
            hitSlop={10}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: spacing.sm,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Text maxFontSizeMultiplier={1.6} style={[heading, { color: t.ink, flex: 1 }]}>
              {title}
            </Text>
            {count}
            <Chevron direction={fold.open ? "up" : "down"} />
          </Pressable>
        </View>
      ) : (
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: spacing.sm }}>
          <View style={{ flex: 1 }}>
            <Text
              accessibilityRole="header"
              maxFontSizeMultiplier={1.6}
              style={[heading, { color: t.ink }]}
            >
              {title}
            </Text>
          </View>
          {count}
        </View>
      )}
      {fold && !fold.open ? null : plain ? (
        children
      ) : (
        <View
          style={{ backgroundColor: t.surface, borderRadius: GROUP_RADIUS, overflow: "hidden" }}
        >
          {Children.toArray(children).map((row, index) => (
            <View
              // Rows carry their own keys; this wrapper only draws the line between them.
              // biome-ignore lint/suspicious/noArrayIndexKey: the wrapper holds no state.
              key={index}
              style={
                index > 0 ? { borderTopWidth: separatorWidth(1), borderColor: t.line } : undefined
              }
            >
              {row}
            </View>
          ))}
        </View>
      )}
    </Arrive>
  );
}

/** The owning workspace's mark: its glyph in white on its own color. */
export function TodayMark({ icon, color }: { icon: IconName; color: string }) {
  const t = useTheme();
  return (
    <View
      style={{
        width: 36,
        height: 36,
        borderRadius: 11,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: color,
      }}
    >
      <Icon name={icon} color={t.white} size={20} />
    </View>
  );
}

/** One line of the day: the owning workspace's mark, a title, one line of context, one tap. */
export function TodayRow({
  icon,
  color,
  title,
  context,
  reason,
  value,
  leading,
  action,
  onPress,
}: {
  icon?: IconName;
  /** The owning workspace's fill. */
  color?: string;
  title: string;
  context?: string | null | undefined;
  /** An agent's one-line reason, under the context. */
  reason?: string | null | undefined;
  /** A short fact at the right edge, such as a start time. */
  value?: string | undefined;
  /** Replaces the workspace mark, for a checkbox. */
  leading?: ReactNode;
  /** One button at the right edge, such as Undo. */
  action?: { label: string; name: string; disabled?: boolean; onPress: () => void } | undefined;
  onPress?: (() => void) | undefined;
}) {
  const t = useTheme();
  // Accessibility text sizes fit a word or two per line, so a name gets the lines it needs.
  const large = useWindowDimensions().fontScale > 1.4;
  const fact = !!value && (
    <Text maxFontSizeMultiplier={1.6} style={[tabular, { color: t.ink, fontSize: 16 }]}>
      {value}
    </Text>
  );
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        minHeight: 60,
      }}
    >
      {leading}
      <RowPressable
        accessibilityRole={onPress ? "button" : "text"}
        accessibilityLabel={[title, context, value].filter(Boolean).join(", ")}
        {...(reason ? { accessibilityHint: reason } : {})}
        disabled={!onPress}
        onPress={onPress}
        style={({ pressed }) => ({
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          alignItems: "center",
          gap: spacing.md,
          paddingVertical: spacing.md,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        {icon && <TodayMark icon={icon} color={color ?? t.ink} />}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            {...(large ? {} : { numberOfLines: 2 })}
            maxFontSizeMultiplier={1.6}
            style={{ color: t.ink, fontSize: 16, fontWeight: "500" }}
          >
            {title}
          </Text>
          {!!context && (
            <Text
              numberOfLines={large ? 3 : 1}
              maxFontSizeMultiplier={1.6}
              style={{ color: t.secondary, fontSize: 13, lineHeight: 17, marginTop: 1 }}
            >
              {context}
            </Text>
          )}
          {!!reason && (
            <Text
              numberOfLines={2}
              maxFontSizeMultiplier={1.6}
              style={{ color: t.secondary, fontSize: 13, lineHeight: 17 }}
            >
              {reason}
            </Text>
          )}
          {large && fact}
        </View>
        {value
          ? !large && fact
          : // A phone's rows carry no arrow; the whole row is the button.
            Platform.OS === "web" && onPress && !action && !leading && <Chevron />}
      </RowPressable>
      {action && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action.name}
          accessibilityState={{ disabled: !!action.disabled }}
          disabled={!!action.disabled}
          onPress={action.onPress}
          style={{ minHeight: 44, minWidth: 44, alignItems: "flex-end", justifyContent: "center" }}
        >
          <Text style={{ color: t.ink, fontSize: 14, fontWeight: "600" }}>{action.label}</Text>
        </Pressable>
      )}
    </View>
  );
}
