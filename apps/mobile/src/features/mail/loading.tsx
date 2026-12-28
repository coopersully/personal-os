import { Text, View } from "react-native";
import { useLongWait } from "../../components/long-wait";
import { useWaiting } from "../../components/motion";
import { Pulse } from "../../components/pulse";
import { separatorWidth } from "../../components/separator";
import { spacing, useTheme } from "../../theme";

export function MailLoading({
  kind,
  label,
}: {
  kind: "inbox" | "decision" | "chat";
  label: string;
}) {
  const t = useTheme();
  useWaiting();
  const long = useLongWait();
  const lines = (widths: number[]) =>
    widths.map((width, i) => (
      <View
        key={width}
        style={{
          width,
          maxWidth: "90%",
          height: i === 0 ? 12 : 9,
          borderRadius: 6,
          backgroundColor: t.line,
        }}
      />
    ));
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={long ? `${label}. Still loading…` : label}
      accessibilityState={{ busy: true }}
    >
      <Pulse>
        <View style={{ gap: kind === "chat" ? spacing.md : 0 }}>
          {kind === "inbox" ? (
            [0, 1, 2, 3, 4].map((i) => (
              <View
                key={i}
                style={{
                  height: 78,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: spacing.md,
                  borderBottomWidth: separatorWidth(0.5),
                  borderColor: t.line,
                }}
              >
                <View
                  style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: t.surface }}
                />
                <View style={{ flex: 1, gap: 7 }}>{lines([80, i % 2 ? 160 : 195, 120])}</View>
              </View>
            ))
          ) : kind === "decision" ? (
            <View
              style={{
                backgroundColor: t.surface,
                borderRadius: 20,
                padding: spacing.page,
                gap: spacing.md,
              }}
            >
              {lines([112, 218, 176, 148])}
            </View>
          ) : (
            [false, true].map((outgoing) => (
              <View
                key={String(outgoing)}
                style={{
                  alignSelf: outgoing ? "flex-end" : "flex-start",
                  backgroundColor: t.surface,
                  borderRadius: 16,
                  padding: spacing.md,
                  gap: 8,
                }}
              >
                {lines(outgoing ? [120, 86] : [162, 108])}
              </View>
            ))
          )}
        </View>
      </Pulse>
      {long && (
        <Text
          maxFontSizeMultiplier={1.6}
          style={{ color: t.secondary, fontSize: 14, textAlign: "center", marginTop: spacing.md }}
        >
          Still loading…
        </Text>
      )}
    </View>
  );
}
