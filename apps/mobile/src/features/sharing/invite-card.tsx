import type { ProjectInvite } from "@personal-os/domain";
import { Pressable, Text, View } from "react-native";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { AvatarStack } from "./avatars";
import { inviteFacts, sharingPrivacyLine } from "./format";

/**
 * An invite is one yes/no decision, in the shared decision card's shape: a thin border in the
 * workspace's color, the question, the facts that decide it, and No and Yes with Yes filled in
 * Tasks purple. More invites wait behind it as a stack, never as a list.
 */
export function InviteDecisionCard({
  invite,
  waiting = 0,
  pending,
  onJoin,
  onDecline,
}: {
  invite: ProjectInvite;
  /** How many more invites wait behind this one. */
  waiting?: number;
  pending: boolean;
  onJoin: () => void;
  onDecline: () => void;
}) {
  const t = useTheme();
  const color = workspaceColor(t, "tasks");
  return (
    <View style={{ marginBottom: spacing.xl + (waiting > 0 ? 6 : 0) }}>
      {waiting > 0 && (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            left: 10,
            right: 10,
            top: 10,
            bottom: -6,
            borderRadius: radius.panel,
            backgroundColor: t.surface,
            borderColor: t.line,
            borderWidth: 1,
          }}
        />
      )}
      <View
        accessibilityLabel={`Decision: join ${invite.projectName}?`}
        style={{
          padding: spacing.lg,
          gap: spacing.md,
          borderRadius: radius.panel,
          borderCurve: "continuous",
          borderWidth: 1,
          borderColor: color,
          backgroundColor: t.surface,
        }}
      >
        <Text style={{ color: t.secondary, fontSize: 13 }}>
          {invite.invitedBy.displayName} invited you
          {waiting > 0 ? ` · ${waiting} more waiting` : ""}
        </Text>
        <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 20, fontWeight: "600" }}>
          Join {invite.projectName}?
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
          <AvatarStack people={invite.members} />
          <Text style={{ color: t.secondary, fontSize: 15, flexShrink: 1 }}>
            {inviteFacts(invite)}
          </Text>
        </View>
        <Text style={{ color: t.secondary, fontSize: 13 }}>{sharingPrivacyLine}</Text>
        <View style={{ flexDirection: "row", gap: spacing.md }}>
          <DecisionButton label="No" pending={pending} onPress={onDecline} />
          <DecisionButton label="Yes" filled={color} pending={pending} onPress={onJoin} />
        </View>
      </View>
    </View>
  );
}

function DecisionButton({
  label,
  filled,
  pending,
  onPress,
}: {
  label: "No" | "Yes";
  filled?: string;
  pending: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label === "Yes" ? "Yes, join" : "No, not now"}
      accessibilityState={{ disabled: pending }}
      disabled={pending}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 44,
        alignItems: "center",
        justifyContent: "center",
        borderRadius: 22,
        backgroundColor: filled ?? (t.dark ? "#ffffff14" : "#0000000a"),
        opacity: pending ? 0.5 : pressed ? 0.7 : 1,
      })}
    >
      <Text style={{ color: filled ? t.white : t.ink, fontSize: 17, fontWeight: "600" }}>
        {label}
      </Text>
    </Pressable>
  );
}
