import type { MailSenderScreenCandidate } from "@personal-os/domain";
import { Pressable, Text, View } from "react-native";
import { DecisionGlint } from "../../components/decision-glint";
import type { RowAction } from "../../components/row-action-button";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { SwipeConversation } from "./swipe-conversation";

/**
 * One yes/no question for the first mail from someone the person has never corresponded with.
 * Swipe right or press Yes to let them in; swipe left or press No to keep them out of the inbox.
 */
export function NewSenderCard({
  sender,
  pending,
  answer,
}: {
  sender: MailSenderScreenCandidate;
  pending: number;
  answer: (decision: "allowed" | "blocked") => void;
}) {
  const t = useTheme();
  const who = sender.name ?? sender.address;
  const actions: RowAction[] = [
    { id: "allow", label: "Let in", icon: "check", onPress: () => answer("allowed") },
    {
      id: "block",
      label: "Screen out",
      icon: "cancel",
      destructive: true,
      onPress: () => answer("blocked"),
    },
  ];
  const button = (label: string, hint: string, onPress: () => void, primary: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={{
        flex: 1,
        minHeight: 44,
        borderRadius: radius.menu,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? t.ink : t.canvas,
      }}
    >
      <Text style={{ color: primary ? t.canvas : t.ink, fontWeight: "600", fontSize: 15 }}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <SwipeConversation
      actions={actions}
      selecting={false}
      swipe={{ left: "block", right: "allow" }}
    >
      <View
        accessibilityLabel={`New sender: ${who}`}
        style={{
          marginTop: spacing.sm,
          padding: spacing.md,
          gap: spacing.xs,
          borderRadius: radius.menu,
          borderCurve: "continuous",
          backgroundColor: t.surface,
        }}
      >
        <Text style={{ color: t.secondary, fontSize: 12, fontWeight: "600" }}>
          {pending > 1 ? `New sender · ${pending} waiting` : "New sender"}
        </Text>
        <Text numberOfLines={1} style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}>
          {who}
        </Text>
        {sender.name && (
          <Text numberOfLines={1} style={{ color: t.secondary, fontSize: 13 }}>
            {sender.address}
          </Text>
        )}
        <Text numberOfLines={2} style={{ color: t.ink, fontSize: 14 }}>
          {sender.subject || sender.snippet}
        </Text>
        <Text style={{ color: t.ink, fontSize: 15, marginTop: spacing.xs }}>
          Let them into your inbox?
        </Text>
        <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: spacing.xs }}>
          {button(
            "No",
            "Keeps their mail out of your inbox. Nothing is deleted.",
            () => answer("blocked"),
            false,
          )}
          {button("Yes", "Shows their mail in your inbox.", () => answer("allowed"), true)}
        </View>
        <DecisionGlint color={workspaceColor(t, "mail")} radius={radius.menu} />
      </View>
    </SwipeConversation>
  );
}
