import { Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { toast } from "sonner-native";
import { AppToaster } from "../components/app-toaster";
import { stackChromeOptions } from "../components/editor-header";
import { LaunchMark, LaunchMarkStill } from "../components/launch-mark";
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
  const checking = state.status === "checking";
  const settled = !checking && state.status !== "unavailable";
  // The launch mark plays once per session check: it returns if the session is checked again.
  const [markDone, setMarkDone] = useState(false);
  useEffect(() => {
    if (checking) setMarkDone(false);
  }, [checking]);
  const finishMark = useCallback(() => setMarkDone(true), []);
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      {settled ? (
        <AppRoutes />
      ) : (
        !checking && (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 20 }}>
            <LaunchMarkStill />
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                void session
                  .restore()
                  .catch(() => toast.error("Couldn’t check your session. Please try again."))
              }
              style={{ padding: 20 }}
            >
              <Text style={{ color: t.ink }}>Retry connection</Text>
            </Pressable>
          </View>
        )
      )}
      {(checking || (settled && !markDone)) && <LaunchMark ready={settled} onDone={finishMark} />}
    </View>
  );
}
function AppRoutes() {
  const t = useTheme();
  const { state } = useAuth();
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
            <Stack.Screen name="finances/decisions" options={{ title: "Decisions" }} />
            <Stack.Screen name="tasks/decisions" options={{ title: "Decisions" }} />
            <Stack.Screen name="calendar/decisions" options={{ title: "Decisions" }} />
            <Stack.Screen name="mail/managed" options={{ title: "Mail" }} />
            <Stack.Screen name="mail/decisions" options={{ title: "Decisions" }} />
            <Stack.Screen name="messages" options={{ title: "Messages" }} />
            <Stack.Screen name="agent-chat" options={{ title: "Agent chat" }} />
            <Stack.Screen name="settings" options={{ headerShown: false }} />
            <Stack.Screen name="calendar-event" options={{ title: "" }} />
            <Stack.Screen name="calendar-event-edit" options={{ title: "event" }} />
            <Stack.Screen name="calendar-event-blocks" options={{ title: "block time" }} />
            <Stack.Screen name="memory" options={{ title: "Memory" }} />
            <Stack.Screen name="finance-budget-category" options={{ title: "Category budget" }} />
            <Stack.Screen
              name="finance-budget-edit"
              options={{ title: "Edit budget", presentation: "modal" }}
            />
            <Stack.Screen name="finance-notification" options={{ title: "Finance update" }} />
            <Stack.Screen name="finance-chat-reference" options={{ title: "Finance reference" }} />
            <Stack.Screen name="finance-account" options={{ title: "Account" }} />
            <Stack.Screen name="finance-account-edit" options={{ title: "Edit account" }} />
            <Stack.Screen
              name="finance-account-duplicate"
              options={{ title: "Duplicate account" }}
            />
            <Stack.Screen
              name="finance-transaction-edit"
              options={{ title: "Edit transaction", presentation: "modal" }}
            />
            <Stack.Screen name="finance-transaction" options={{ title: "Transaction" }} />
            <Stack.Screen name="finance-setup" options={{ title: "Finance setup" }} />
            <Stack.Screen name="finance-automations" options={{ title: "Automations" }} />
            <Stack.Screen name="finance-settings" options={{ title: "Finances settings" }} />
            <Stack.Screen name="finance-activity" options={{ title: "Activity" }} />
            <Stack.Screen
              name="finance-automation-new"
              options={{ title: "Register automation" }}
            />
            <Stack.Screen name="task-preferences" options={{ title: "task preferences" }} />
            <Stack.Screen name="task-browser" options={{ title: "tasks" }} />
            <Stack.Screen name="task-containers" options={{ title: "tasks" }} />
            <Stack.Screen name="task-editor" options={{ title: "task", presentation: "modal" }} />
            <Stack.Screen
              name="task-container"
              options={{ title: "organize", presentation: "modal" }}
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
