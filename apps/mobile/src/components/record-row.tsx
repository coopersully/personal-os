import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useTheme } from "../theme";
import { Icon } from "./icons";

/** Trailing values belong to the heading line, never the description's width track. */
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
}) {
  const t = useTheme();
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
              color: t.ink,
              fontSize: 16,
              lineHeight: 21,
              fontWeight: "500",
            }}
          >
            {title}
          </Text>
          {(!!value || !!onPress) && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                minHeight: 21,
                flexShrink: 0,
              }}
            >
              {!!value && (
                <Text
                  numberOfLines={1}
                  style={{
                    color:
                      valueTone === "attention"
                        ? t.warning
                        : valueTone === "incorrect" || valueTone === "negative"
                          ? t.destructive
                          : valueTone === "positive"
                            ? t.success
                            : t.ink,
                    fontSize: 15,
                    fontWeight: "600",
                    maxWidth: 112,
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
      onPress={onPress}
      style={{ width: "100%" }}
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
