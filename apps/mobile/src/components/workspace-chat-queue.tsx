import { Text } from "react-native";
import { inOwnApp } from "../navigation/app-words";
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
        : `Queued${inOwnApp(workspace === "Mail" ? "mail" : "finances", "", ` for ${workspace}`)} · Your agent answers at its next check, or sooner if it’s available.`}
      {needsSetup && (
        <Text accessibilityRole="link" style={{ color: theme.information }} onPress={onSetup}>
          Add an agent
        </Text>
      )}
    </Text>
  );
}
