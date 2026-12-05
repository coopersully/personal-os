import { Text } from "react-native";
import { useTheme } from "../theme";

/** A saved chat message can outlive the agent session that will answer it. */
export function WorkspaceChatQueue({
  workspace,
  needsSetup = false,
  onSetup,
}: {
  workspace: "Mail" | "Finances";
  needsSetup?: boolean;
  onSetup?: () => void;
}) {
  const theme = useTheme();
  return (
    <Text
      accessibilityLiveRegion="polite"
      style={{ color: theme.secondary, textAlign: "center", fontSize: 13 }}
    >
      {needsSetup
        ? "Message saved. "
        : `Queued for ${workspace} · Next upkeep, or sooner if your agent is available.`}
      {needsSetup && (
        <Text accessibilityRole="link" style={{ color: theme.information }} onPress={onSetup}>
          Set up inbox upkeep
        </Text>
      )}
    </Text>
  );
}
