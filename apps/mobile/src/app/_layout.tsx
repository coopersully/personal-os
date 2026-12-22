import { Stack } from "expo-router";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { actionToast } from "../components/action-toast";
import { AppToaster } from "../components/app-toaster";
import { stackChromeOptions } from "../components/editor-header";
import { AuthProvider, useAuth } from "../features/auth/context";
import { PreviewProvider } from "../features/briefing/context";
import { LinkOpener } from "../features/links/opener";
import { NotificationProvider } from "../features/notifications/provider";
import { MobileDataProvider } from "../features/tasks/data";
import { useTheme } from "../theme";

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
        <NotificationProvider>
          <AuthenticatedLayout />
        </NotificationProvider>
        <AppToaster />
      </AuthProvider>
    </GestureHandlerRootView>
  );
}
function AuthenticatedLayout() {
  const t = useTheme();
  const { state, session } = useAuth();
  if (state.status === "checking" || state.status === "unavailable") {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          gap: 20,
          backgroundColor: t.canvas,
        }}
      >
        <Text style={{ color: t.ink, fontSize: 26, fontWeight: "600" }}>nohmi</Text>
        {state.status === "checking" ? (
          <ActivityIndicator accessibilityLabel="Checking your session" color={t.ink} />
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              void session
                .restore()
                .catch(() => actionToast("Couldn’t check your session. Please try again.").error())
            }
            style={{ padding: 20 }}
          >
            <Text style={{ color: t.ink }}>Retry connection</Text>
          </Pressable>
        )}
      </View>
    );
  }
  return (
    <MobileDataProvider key={state.user?.id ?? "signed-out"}>
      <PreviewProvider>
        <Stack screenOptions={stackChromeOptions(t)}>
          <Stack.Protected guard={state.status === "signedOut"}>
            <Stack.Screen name="sign-in" options={{ headerShown: false }} />
          </Stack.Protected>
          <Stack.Protected guard={state.status === "signedIn"}>
            <Stack.Screen name="(workspaces)" options={{ headerShown: false, title: "today" }} />
            <Stack.Screen name="reviews" options={{ title: "Decisions" }} />
            <Stack.Screen name="finance-cashflow" options={{ title: "Cash flow" }} />
            <Stack.Screen name="finance-goal" options={{ title: "Financial goal" }} />
            <Stack.Screen name="finance-budget-plan" options={{ title: "Budget" }} />
            <Stack.Screen name="finance-import" options={{ title: "Import" }} />
            <Stack.Screen name="finance-goal-edit" options={{ title: "Edit goal" }} />
            <Stack.Screen name="finance-reviews" options={{ title: "Finance reviews" }} />
            <Stack.Screen name="finance-goal-progress" options={{ title: "Goal progress" }} />
            <Stack.Screen name="today" options={{ title: "Today" }} />
            <Stack.Screen name="today-set-up" options={{ headerShown: false }} />
            <Stack.Screen name="today-widgets" options={{ title: "Widgets" }} />
            <Stack.Screen name="finances/decisions" options={{ title: "Decisions" }} />
            <Stack.Screen name="finances/payday" options={{ title: "Payday" }} />
            <Stack.Screen name="tasks/decisions" options={{ title: "Decisions" }} />
            <Stack.Screen name="calendar/decisions" options={{ title: "Decisions" }} />
            <Stack.Screen name="calendar/agent" options={{ title: "Calendar agent" }} />
            <Stack.Screen name="tasks/plan" options={{ title: "Plan your week" }} />
            <Stack.Screen name="tasks/agent" options={{ title: "Tasks agent" }} />
            <Stack.Screen name="mail/managed" options={{ title: "Mail" }} />
            <Stack.Screen name="mail/decisions" options={{ title: "Decisions" }} />
            <Stack.Screen name="messages" options={{ title: "Messages" }} />
            <Stack.Screen name="agent-chat" options={{ title: "Agent chat" }} />
            <Stack.Screen name="settings" options={{ headerShown: false }} />
            <Stack.Screen name="calendar-event" options={{ title: "" }} />
            <Stack.Screen name="calendar-event-edit" options={{ title: "event" }} />
            <Stack.Screen name="calendar-event-blocks" options={{ title: "block time" }} />
            <Stack.Screen name="memory" options={{ title: "Memory" }} />
            <Stack.Screen name="finance-budget-category" options={{ title: "category budget" }} />
            <Stack.Screen
              name="finance-budget-edit"
              options={{ title: "edit budget", presentation: "modal" }}
            />
            <Stack.Screen name="finance-notification" options={{ title: "Finance update" }} />
            <Stack.Screen name="finance-chat-reference" options={{ title: "Finance reference" }} />
            <Stack.Screen name="finance-account" options={{ title: "account" }} />
            <Stack.Screen name="finance-account-edit" options={{ title: "edit account" }} />
            <Stack.Screen
              name="finance-account-duplicate"
              options={{ title: "duplicate account" }}
            />
            <Stack.Screen
              name="finance-transaction-edit"
              options={{ title: "edit transaction", presentation: "modal" }}
            />
            <Stack.Screen name="finance-transaction" options={{ title: "transaction" }} />
            <Stack.Screen name="finance-setup" options={{ title: "finance setup" }} />
            <Stack.Screen name="finance-automations" options={{ title: "automations" }} />
            <Stack.Screen name="finance-agent-steps" options={{ title: "agent steps" }} />
            <Stack.Screen
              name="finance-automation-new"
              options={{ title: "register automation" }}
            />
            <Stack.Screen name="task-preferences" options={{ title: "task preferences" }} />
            <Stack.Screen name="task-browser" options={{ title: "tasks" }} />
            <Stack.Screen name="task-containers" options={{ title: "tasks" }} />
            <Stack.Screen name="task-editor" options={{ title: "task", presentation: "modal" }} />
            <Stack.Screen
              name="task-container"
              options={{ title: "organize", presentation: "modal" }}
            />
            <Stack.Screen name="task-habit" options={{ title: "habit", presentation: "modal" }} />
            <Stack.Screen name="task-goal" options={{ title: "goal", presentation: "modal" }} />
            <Stack.Screen
              name="task-templates"
              options={{ title: "templates", presentation: "modal" }}
            />
            <Stack.Screen
              name="project-share"
              options={{ title: "share", presentation: "modal" }}
            />
            <Stack.Screen name="project-invite" options={{ title: "invite" }} />
            <Stack.Screen name="join" options={{ title: "invite" }} />
            <Stack.Screen name="reminders" options={{ title: "reminders" }} />
            <Stack.Screen
              name="profile"
              options={{ title: "preview settings", presentation: "modal" }}
            />
            <Stack.Screen
              name="monitoring"
              options={{ title: "monitoring", presentation: "modal" }}
            />
          </Stack.Protected>
        </Stack>
        {state.status === "signedIn" && <LinkOpener />}
      </PreviewProvider>
    </MobileDataProvider>
  );
}
