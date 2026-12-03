import { router } from "expo-router";
import { Text, View } from "react-native";
import { NavigationRow } from "../../../components/forms/form-rows";
import { Screen } from "../../../components/screen";
import { SettingsAccentProvider } from "../../../components/settings-accent";
import { WorkspaceDecisions } from "../../../features/decisions/finance-decisions";
import { spacing, useTheme } from "../../../theme";

export default function MailReview() {
  const theme = useTheme();
  return (
    <SettingsAccentProvider workspace="mail">
      <Screen chrome tabBar>
        <View
          style={{
            paddingHorizontal: spacing.page,
            paddingTop: spacing.sm,
            paddingBottom: 100,
            gap: spacing.md,
          }}
        >
          <Text
            accessibilityRole="header"
            style={{ fontSize: 24, fontWeight: "600", color: theme.ink }}
          >
            Decisions
          </Text>
          <WorkspaceDecisions workspace="mail" />
          <NavigationRow
            label="Review lists"
            icon="views"
            onPress={() => router.push("/mail/managed")}
          />
          <NavigationRow
            label="Ask the agent"
            icon="comment"
            onPress={() => router.push("/agent-chat")}
          />
        </View>
      </Screen>
    </SettingsAccentProvider>
  );
}
