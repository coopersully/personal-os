import { Redirect, router } from "expo-router";
import { Text, View } from "react-native";
import { RowActions } from "../../../components/row-actions";
import { Screen } from "../../../components/screen";
import { SettingsAccentProvider } from "../../../components/settings-accent";
import { WorkspaceDecisions } from "../../../features/decisions/finance-decisions";
import { useTasksUpkeep } from "../../../features/tasks/upkeep";
import { useTheme } from "../../../theme";

/** The Tasks Decisions page. It exists only while a Tasks agent is registered. */
export default function TasksReview() {
  const theme = useTheme();
  const upkeep = useTasksUpkeep();
  if (upkeep.isPending) return null;
  if (!upkeep.installed) return <Redirect href="/tasks" />;
  return (
    <SettingsAccentProvider workspace="tasks">
      <Screen chrome tabBar>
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
            label="Tasks options"
            placement="header"
            actions={[
              {
                id: "upkeep",
                label: "Tasks upkeep",
                icon: "settings",
                onPress: () => router.push("/tasks/upkeep"),
              },
            ]}
          />
        </View>
        <WorkspaceDecisions workspace="tasks" list />
      </Screen>
    </SettingsAccentProvider>
  );
}
