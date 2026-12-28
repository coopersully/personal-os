import type { ReactNode } from "react";
import { Pressable, Text, useWindowDimensions, View } from "react-native";
import { useTheme } from "../theme";
import { Chevron } from "./chevron";
import { useHoldMenu } from "./hold-menu";
import { Arrive } from "./motion";
import type { RowAction } from "./row-action-button";
import { longestWord } from "./settings-row-content";
import { useSteadyPress } from "./steady-press";

/** Larger words than this no longer fit a phone's row whole. */
const maxScale = 1.6;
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
  hold,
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
  /** Pressing and holding the row, or right-clicking it, opens these. */
  hold?: readonly RowAction[] | undefined;
}) {
  const t = useTheme();
  const { props: holding, menu, held } = useHoldMenu(title, hold);
  const steady = useSteadyPress(onPress);
  const { fontScale } = useWindowDimensions();
  const scale = Math.min(maxScale, Math.max(1, fontScale));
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
            maxFontSizeMultiplier={maxScale}
            style={{
              // Wrap the amount as one unit before the name breaks inside a word.
              flexBasis: Math.max(100 * scale, longestWord(title, scale)),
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
                // As tall as the title's first line, so the arrow is centered on it.
                minHeight: 21 * scale,
                flexShrink: 0,
                maxWidth: "100%",
              }}
            >
              {!!value && (
                <Text
                  maxFontSizeMultiplier={maxScale}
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
              {!!onPress && <Chevron />}
            </View>
          )}
        </View>
        {!!subtitle && (
          <Text
            numberOfLines={subtitleLines}
            maxFontSizeMultiplier={maxScale}
            style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}
          >
            {subtitle}
          </Text>
        )}
      </View>
    </Arrive>
  );
  return onPress && interactive ? (
    <>
      <Pressable
        {...holding}
        accessibilityRole="button"
        accessibilityHint={accessibilityHint}
        {...steady}
        style={{ width: "100%", opacity: held ? 0.6 : 1 }}
      >
        {body}
      </Pressable>
      {menu}
    </>
  ) : accessibilityHint ? (
    <View accessible accessibilityHint={accessibilityHint}>
      {body}
    </View>
  ) : (
    body
  );
}
