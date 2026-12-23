import type { MailRuleSummary } from "@personal-os/domain";
import { Pressable, Text, View } from "react-native";
import { spacing, touchTarget, useTheme } from "../../theme";

/** The inbox's one-line status. Each count opens what it counted. */
export function InboxCounts({
  summary,
  search,
  recap,
}: {
  summary: MailRuleSummary;
  search: (query: string) => void;
  recap: () => void;
}) {
  const t = useTheme();
  const parts = [
    {
      count: summary.needReply,
      label: `${summary.needReply} need${summary.needReply === 1 ? "s" : ""} a reply`,
      hint: "Shows the conversations waiting for your reply",
      strong: true,
      open: () => search("reply:needed"),
    },
    {
      count: summary.waiting,
      label: `${summary.waiting} waiting on others`,
      hint: "Shows the conversations you are waiting on",
      strong: false,
      open: () => search("reply:waiting"),
    },
    {
      count: summary.handledToday,
      label: `${summary.handledToday} handled today`,
      hint: "Shows what was handled for you today",
      strong: false,
      open: recap,
    },
  ].filter((part) => part.count > 0);
  if (!parts.length)
    return (
      <Text style={{ color: t.secondary, fontSize: 14, marginTop: spacing.xs }}>
        Nothing needs you right now
      </Text>
    );
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: spacing.lg }}>
      {parts.map((part) => (
        <Pressable
          key={part.hint}
          accessibilityRole="button"
          accessibilityHint={part.hint}
          onPress={part.open}
          style={({ pressed }) => ({
            minHeight: touchTarget,
            justifyContent: "center",
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Text
            style={{
              color: part.strong ? t.ink : t.secondary,
              fontSize: 14,
              fontWeight: part.strong ? "600" : "400",
            }}
          >
            {part.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
