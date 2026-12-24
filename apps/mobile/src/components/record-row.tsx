import type { ReactNode } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { useTheme } from "../theme";
import { Icon } from "./icons";
import { Arrive } from "./motion";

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
  valueTone?: "attention" | "incorrect";
  accessibilityHint?: string;
  onPress?: () => void;
  interactive?: boolean;
}) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const body = (
    <Arrive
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
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-start",
            flexWrap: "wrap",
            columnGap: 8,
            rowGap: 2,
          }}
        >
          <Text
            style={{
              // Wrap the amount as one unit before the name is squeezed to a few letters.
              flexBasis: 100 * Math.max(1, fontScale),
              flexGrow: 1,
              flexShrink: 1,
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
                maxWidth: "100%",
              }}
            >
              {!!value && (
                <Text
                  style={{
                    color:
                      valueTone === "attention"
                        ? t.warning
                        : valueTone === "incorrect"
                          ? t.destructive
                          : t.ink,
                    fontSize: 15,
                    fontWeight: "600",
                    flexShrink: 1,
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
    </Arrive>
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
