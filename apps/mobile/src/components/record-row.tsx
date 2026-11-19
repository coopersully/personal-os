import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { useTheme } from "../theme";
import { Icon } from "./icons";

/** Trailing values belong to the heading line, never the description's width track. */
export function RecordRow({
  title,
  subtitle,
  subtitleLines,
  status,
  statusTone,
  value,
  leading,
  centered = false,
  valueTone,
  accessibilityHint,
  colors,
  onPress,
  onLongPress,
}: {
  title: string;
  subtitle?: string;
  subtitleLines?: number;
  status?: string;
  statusTone?: "attention" | "incorrect";
  value?: string;
  leading: ReactNode;
  centered?: boolean;
  valueTone?: "attention" | "incorrect";
  accessibilityHint?: string;
  colors?: { ink: string; secondary: string };
  onPress?: () => void;
  onLongPress?: () => void;
}) {
  const t = useTheme();
  const { ink, secondary } = colors ?? t;
  const body = (
    <View
      style={{
        width: "100%",
        flexDirection: "row",
        alignItems: centered ? "center" : "flex-start",
        gap: 12,
        paddingVertical: 14,
        minHeight: 56,
      }}
    >
      <View style={{ paddingTop: centered ? 0 : 2 }}>{leading}</View>
      <View style={{ flexGrow: 1, width: 0, gap: 4 }}>
        {value ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: centered ? "center" : "flex-start",
              gap: 12,
            }}
          >
            <Text
              style={{
                flex: 1,
                width: 0,
                minWidth: 0,
                color: ink,
                fontSize: 16,
                fontWeight: "500",
              }}
            >
              {title}
            </Text>
            {!!value && (
              <Text
                style={{
                  color:
                    valueTone === "attention"
                      ? t.warning
                      : valueTone === "incorrect"
                        ? t.destructive
                        : ink,
                  fontSize: 15,
                  fontWeight: "600",
                  maxWidth: "42%",
                  textAlign: "right",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {value}
              </Text>
            )}
          </View>
        ) : (
          <Text style={{ color: ink, fontSize: 16, fontWeight: "500" }}>{title}</Text>
        )}
        {!!subtitle && (
          <Text
            numberOfLines={subtitleLines}
            style={{ color: secondary, fontSize: 15, lineHeight: 21 }}
          >
            {subtitle}
          </Text>
        )}
        {!!status && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {!!statusTone && (
              <Icon
                name="attention"
                size={16}
                color={statusTone === "incorrect" ? t.destructive : t.warning}
              />
            )}
            <Text
              style={{
                color:
                  statusTone === "incorrect"
                    ? t.destructive
                    : statusTone === "attention"
                      ? t.warning
                      : t.secondary,
                fontSize: 15,
                lineHeight: 21,
                flex: 1,
              }}
            >
              {status}
            </Text>
          </View>
        )}
      </View>
      {!!onPress && <Icon name="chevron" size={16} color={secondary} />}
    </View>
  );
  return onPress ? (
    <Pressable
      style={{ width: "100%" }}
      accessibilityRole="button"
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      onLongPress={onLongPress}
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
