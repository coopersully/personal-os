import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useTheme } from "../theme";
import { Icon } from "./icons";

/** A trailing value longer than this moves under the title instead of being cut off. */
const TRAILING_VALUE_LIMIT = 14;

/**
 * Short trailing values belong to the heading line, never the description's width track. A
 * longer value moves to its own line under the title so it is always shown in full.
 */
export function RecordRow({
  title,
  subtitle,
  subtitleLines,
  value,
  leading,
  centered = false,
  compact = false,
  valueTone,
  accessibilityHint,
  onPress,
  interactive = true,
  destructive = false,
  disabled = false,
}: {
  title: string;
  subtitle?: string;
  subtitleLines?: number;
  value?: string;
  leading: ReactNode;
  centered?: boolean;
  compact?: boolean;
  valueTone?: "attention" | "incorrect" | "positive" | "negative" | undefined;
  accessibilityHint?: string;
  onPress?: () => void;
  interactive?: boolean;
  /** A row whose action removes something: its title takes the destructive color. */
  destructive?: boolean;
  /** The row stays visible but cannot be pressed, for example while a write is in flight. */
  disabled?: boolean;
}) {
  const t = useTheme();
  const stacked = !!value && value.length > TRAILING_VALUE_LIMIT;
  const valueColor =
    valueTone === "attention"
      ? t.warning
      : valueTone === "incorrect" || valueTone === "negative"
        ? t.destructive
        : valueTone === "positive"
          ? t.success
          : t.ink;
  const body = (
    <View
      style={{
        flexDirection: "row",
        alignItems: centered ? "center" : "flex-start",
        gap: 12,
        paddingVertical: compact ? 2 : 14,
        minHeight: compact ? 44 : 56,
      }}
    >
      <View style={{ paddingTop: centered ? 0 : 2 }}>{leading}</View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
          <Text
            style={{
              flex: 1,
              minWidth: 0,
              color: destructive ? t.destructive : t.ink,
              fontSize: 16,
              lineHeight: 21,
              fontWeight: "500",
            }}
          >
            {title}
          </Text>
          {((!!value && !stacked) || !!onPress) && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                minHeight: 21,
                flexShrink: 0,
              }}
            >
              {!!value && !stacked && (
                <Text
                  numberOfLines={1}
                  style={{
                    color: valueColor,
                    fontSize: 15,
                    fontWeight: "600",
                    maxWidth: 148,
                    textAlign: "right",
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {value}
                </Text>
              )}
              {!!onPress && <Icon name="chevron" size={16} color={t.secondary} />}
            </View>
          )}
        </View>
        {stacked && (
          <Text
            style={{
              color: valueColor,
              fontSize: 15,
              lineHeight: 21,
              fontWeight: "600",
              fontVariant: ["tabular-nums"],
            }}
          >
            {value}
          </Text>
        )}
        {!!subtitle && (
          <Text
            numberOfLines={subtitleLines}
            style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}
          >
            {subtitle}
          </Text>
        )}
      </View>
    </View>
  );
  return onPress && interactive ? (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ width: "100%", opacity: disabled ? 0.4 : 1 }}
    >
      {body}
    </Pressable>
  ) : accessibilityHint ? (
    <View accessible accessibilityHint={accessibilityHint}>
      {body}
    </View>
  ) : (
    body
  );
}
