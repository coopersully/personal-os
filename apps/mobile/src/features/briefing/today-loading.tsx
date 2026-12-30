import { View } from "react-native";
import { useWaiting } from "../../components/motion";
import { Pulse } from "../../components/pulse";
import { separatorWidth } from "../../components/separator";
import { spacing, touchTarget, useTheme } from "../../theme";
import { letterRadius, letterWidth } from "../mail/letter-card";

function Bar({ width, height = 13 }: { width: number; height?: number }) {
  return (
    <View style={{ width, height, borderRadius: height / 2, backgroundColor: useTheme().line }} />
  );
}

function Lines({ rows, height, mark }: { rows: readonly number[]; height: number; mark: number }) {
  const t = useTheme();
  const compact = height === touchTarget;
  return (
    <View style={{ backgroundColor: t.surface, borderRadius: 20, overflow: "hidden" }}>
      {rows.map((width, index) => (
        <View
          key={width}
          style={{
            height,
            flexDirection: "row",
            alignItems: "center",
            gap: spacing.md,
            paddingHorizontal: spacing.lg,
            borderTopWidth: index ? separatorWidth(1) : 0,
            borderColor: t.line,
          }}
        >
          <View
            style={{
              width: mark,
              height: mark,
              borderRadius: compact ? mark / 2 : 11,
              backgroundColor: t.line,
            }}
          />
          <View style={{ gap: spacing.sm }}>
            <Bar width={width} />
            {!compact && <Bar width={width + 38} height={10} />}
          </View>
        </View>
      ))}
    </View>
  );
}

const waitingProps = (label: string) =>
  ({
    accessible: true,
    accessibilityRole: "progressbar",
    accessibilityLabel: label,
    accessibilityState: { busy: true },
  }) as const;

/** The day's events before Calendar has answered. */
export function EventsLoading() {
  useWaiting();
  return (
    <View {...waitingProps("Loading your calendar")}>
      <Pulse>
        <View style={{ gap: 14 }}>
          <Bar width={132} height={18} />
          <Lines rows={[120, 138]} height={60} mark={36} />
        </View>
      </Pulse>
    </View>
  );
}

/**
 * Today before its first answer, each shape the size of what replaces it: short tasks, letters and
 * events. It names no section, because which ones the day has is not known yet.
 */
export function TodayLoading() {
  const t = useTheme();
  useWaiting();
  return (
    <View {...waitingProps("Loading today")}>
      <Pulse>
        <View style={{ gap: 14 }}>
          <Bar width={132} height={18} />
          <View style={{ marginBottom: spacing.sm }}>
            <Lines rows={[128, 164, 84]} height={touchTarget} mark={20} />
          </View>
          <Bar width={104} height={18} />
          <View style={{ flexDirection: "row", gap: 10, overflow: "hidden", marginRight: -18 }}>
            {[92, 74].map((width) => (
              <View
                key={width}
                style={{
                  width: letterWidth,
                  height: 146,
                  borderRadius: letterRadius,
                  backgroundColor: t.dark ? t.surface : t.white,
                  padding: spacing.lg,
                  gap: spacing.lg,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <View
                    style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: t.line }}
                  />
                  <View style={{ gap: 7 }}>
                    <Bar width={width} />
                    <Bar width={64} height={10} />
                  </View>
                </View>
                <View style={{ gap: 9 }}>
                  <Bar width={188} height={14} />
                  <Bar width={130} height={14} />
                </View>
              </View>
            ))}
          </View>
          <Bar width={132} height={18} />
          <Lines rows={[120, 138]} height={60} mark={36} />
        </View>
      </Pulse>
    </View>
  );
}
