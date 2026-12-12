import { Redirect, router } from "expo-router";
import { KeyboardAvoidingView, Platform, Text, View } from "react-native";
import { RowActions } from "../../../components/row-actions";
import { Screen } from "../../../components/screen";
import { SettingsAccentProvider } from "../../../components/settings-accent";
import { WorkspaceDecisions } from "../../../features/decisions/finance-decisions";
import { useMailUpkeep } from "../../../features/mail/data";
import { useTheme } from "../../../theme";

export default function MailReview() {
  const theme = useTheme();
  const hosts = useMailUpkeep();
  if (hosts.isPending) return null;
  if (!hosts.data?.schedules.some((s) => s.state === "active")) return <Redirect href="/mail" />;
  return (
    <SettingsAccentProvider workspace="mail">
      <Screen chrome tabBar scroll={false}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={{ flex: 1, minHeight: 0 }}
        >
          <View
            style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
          >
            <Text
              accessibilityRole="header"
              style={{ fontSize: 14, fontWeight: "600", color: theme.secondary }}
            >
              Decisions
            </Text>
            <RowActions
              label="Mail options"
              placement="header"
              actions={[
                {
                  id: "lists",
                  label: "Review lists",
                  icon: "views",
                  onPress: () => router.push("/mail/managed"),
                },
                {
                  id: "settings",
                  label: "Mail settings",
                  icon: "settings",
                  onPress: () => router.push("/settings/mail"),
                },
              ]}
            />
          </View>
          <WorkspaceDecisions workspace="mail" bounded />
        </KeyboardAvoidingView>
      </Screen>
    </SettingsAccentProvider>
  );
}
