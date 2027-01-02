import { Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { actionToast } from "../components/action-toast";
import { AppToaster } from "../components/app-toaster";
import { stackChromeOptions } from "../components/editor-header";
import { systemHeaderBackground } from "../components/header-backdrop";
import { belowSystemHeader } from "../components/header-room";
import { LaunchMark, LaunchMarkStill } from "../components/launch-mark";
import { MotionRoot } from "../components/motion";
import { AuthProvider, useAuth } from "../features/auth/context";
import { PreviewProvider } from "../features/briefing/context";
import { LinkOpener } from "../features/links/opener";
import { NotificationProvider } from "../features/notifications/provider";
import { SetupCover } from "../features/onboarding/cover";
import { PermissionPrompt } from "../features/permissions/prompt";
import { MobileDataProvider } from "../features/tasks/data";
import { grantedScreens } from "../navigation/access";
import { inOwnApp } from "../navigation/app-words";
import {
  budgetPlanOptions,
  cashflowOptions,
  financeReferenceOptions,
  newRecordOptions,
  pictureOptions,
  sideSwipes,
  taskBrowserOptions,
} from "../navigation/own-header";
import { useTheme } from "../theme";

export { ErrorScreen as ErrorBoundary } from "../features/shell/error-screen";

const screenLayout = belowSystemHeader(grantedScreens());

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <MotionRoot>
        <AuthProvider>
          <NotificationProvider>
            <AuthenticatedLayout />
          </NotificationProvider>
          <AppToaster />
        </AuthProvider>
      </MotionRoot>
    </GestureHandlerRootView>
  );
}
function AuthenticatedLayout() {
  const t = useTheme();
  const { state, session } = useAuth();
  const checking = state.status === "checking";
  const settled = !checking && state.status !== "unavailable";
  // The mark plays once per session check: it returns if the session is checked again.
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (checking) setOpened(false);
  }, [checking]);
  const finish = useCallback(() => setOpened(true), []);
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
                  .catch(() =>
                    actionToast("Couldn’t check your session. Please try again.").error(),
                  )
              }
              style={{ padding: 20 }}
            >
              <Text style={{ color: t.ink }}>Retry connection</Text>
            </Pressable>
          </View>
        )
      )}
      {(checking || (settled && !opened)) && <LaunchMark ready={settled} onDone={finish} />}
    </View>
  );
}
function AppRoutes() {
  const t = useTheme();
  const { state } = useAuth();
  return (
    <MobileDataProvider key={state.user?.id ?? "signed-out"}>
      <PreviewProvider>
        <Stack
          screenLayout={screenLayout}
          screenOptions={{ ...stackChromeOptions(t), ...systemHeaderBackground }}
        >
          <Stack.Protected guard={state.status === "signedOut"}>
            <Stack.Screen name="sign-in" options={{ headerShown: false }} />
          </Stack.Protected>
          <Stack.Protected guard={state.status === "signedIn"}>
            <Stack.Screen name="(workspaces)" options={{ headerShown: false, title: "Today" }} />
            <Stack.Screen name="search" options={{ headerShown: false, animation: "fade" }} />
            <Stack.Screen name="reviews" options={{ title: "Decisions", ...sideSwipes }} />
            <Stack.Screen
              name="finance-cashflow"
              options={cashflowOptions({ title: "Cash flow" })}
            />
            <Stack.Screen
              name="finance-goal"
              options={pictureOptions({ title: "Financial goal" })}
            />
            <Stack.Screen
              name="finance-budget-plan"
              options={budgetPlanOptions({ title: "Budget" })}
            />
            <Stack.Screen name="finance-import" options={{ title: "Import" }} />
            <Stack.Screen name="finance-goal-edit" options={{ title: "Edit goal" }} />
            <Stack.Screen name="finance-reviews" options={{ title: "Finance reviews" }} />
            <Stack.Screen name="finance-goal-progress" options={{ title: "Goal progress" }} />
            <Stack.Screen name="today" options={{ title: "Today" }} />
            <Stack.Screen
              name="first-setup"
              options={{ headerShown: false, gestureEnabled: false, animation: "fade" }}
            />
            <Stack.Screen
              name="permissions"
              options={{
                headerShown: false,
                presentation: "fullScreenModal",
                gestureEnabled: false,
              }}
            />
            <Stack.Screen name="today-widgets" options={{ title: "Widgets" }} />
            <Stack.Screen
              name="finances/decisions"
              options={{ title: "Decisions", ...sideSwipes }}
            />
            <Stack.Screen
              name="finances/months"
              options={pictureOptions({ title: "Months", ...sideSwipes })}
            />
            <Stack.Screen name="progress" options={pictureOptions({ title: "How it’s going" })} />
            {(["tasks", "mail", "calendar", "finances", "notes"] as const).map((workspace) => (
              <Stack.Screen
                key={workspace}
                name={`${workspace}/progress`}
                options={pictureOptions({ title: "Progress", ...sideSwipes })}
              />
            ))}
            <Stack.Screen name="finances/payday" options={{ title: "Payday", ...sideSwipes }} />
            <Stack.Screen name="tasks/decisions" options={{ title: "Decisions", ...sideSwipes }} />
            <Stack.Screen
              name="calendar/decisions"
              options={{ title: "Decisions", ...sideSwipes }}
            />
            <Stack.Screen
              name="calendar/agent"
              options={{ title: inOwnApp("calendar", "Agent", "Calendar agent") }}
            />
            <Stack.Screen
              name="calendar/chat"
              options={{ title: inOwnApp("calendar", "Chat", "Calendar chat"), ...sideSwipes }}
            />
            <Stack.Screen
              name="tasks/plan"
              options={pictureOptions({ title: "Your week", ...sideSwipes })}
            />
            <Stack.Screen
              name="tasks/agent"
              options={{ title: inOwnApp("tasks", "Agent", "Tasks agent"), ...sideSwipes }}
            />
            <Stack.Screen
              name="tasks/chat"
              options={{ title: inOwnApp("tasks", "Chat", "Tasks chat"), ...sideSwipes }}
            />
            <Stack.Screen
              name="mail/managed"
              options={{ title: inOwnApp("mail", "Agent", "Mail") }}
            />
            <Stack.Screen name="mail/decisions" options={{ title: "Decisions", ...sideSwipes }} />
            <Stack.Screen name="messages" options={{ title: "Messages", ...sideSwipes }} />
            <Stack.Screen name="agent-chat" options={{ title: "nohmi", ...sideSwipes }} />
            {/* Its own pages leave the swipe to their cards, so the whole of Settings must not take it. */}
            <Stack.Screen name="settings" options={{ headerShown: false, ...sideSwipes }} />
            <Stack.Screen name="calendar-event" options={pictureOptions({ title: "" })} />
            <Stack.Screen name="calendar-event-edit" options={{ title: "Event" }} />
            <Stack.Screen name="calendar-event-blocks" options={{ title: "Block time" }} />
            <Stack.Screen name="memory" options={{ title: "Memory", ...sideSwipes }} />
            <Stack.Screen name="finance-budget-category" options={{ title: "Category budget" }} />
            <Stack.Screen
              name="finance-budget-edit"
              options={{ title: "Edit budget", presentation: "modal" }}
            />
            <Stack.Screen name="finance-notification" options={{ title: "Finance update" }} />
            <Stack.Screen
              name="finance-chat-reference"
              options={financeReferenceOptions({ title: "Finance reference" })}
            />
            <Stack.Screen
              name="finance-account"
              options={pictureOptions({ title: "Account", ...sideSwipes })}
            />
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
            <Stack.Screen name="finance-agent-steps" options={{ title: "" }} />
            <Stack.Screen
              name="finance-automation-new"
              options={{ title: "Register automation" }}
            />
            <Stack.Screen name="task-preferences" options={{ title: "Task preferences" }} />
            <Stack.Screen
              name="task-browser"
              options={taskBrowserOptions({ title: "Tasks", ...sideSwipes })}
            />
            <Stack.Screen name="task-containers" options={{ title: "Tasks", ...sideSwipes }} />
            <Stack.Screen
              name="task-new"
              options={{
                headerShown: false,
                presentation: "formSheet",
                sheetAllowedDetents: "fitToContents",
                sheetCornerRadius: 32,
                contentStyle: { backgroundColor: t.canvas },
              }}
            />
            <Stack.Screen name="task-editor" options={{ title: "Task", presentation: "modal" }} />
            <Stack.Screen
              name="task-container"
              options={newRecordOptions({ title: "Organize", presentation: "modal" })}
            />
            <Stack.Screen
              name="task-habit"
              options={newRecordOptions({ title: "Habit", presentation: "modal" })}
            />
            <Stack.Screen
              name="task-goal"
              options={newRecordOptions({ title: "Goal", presentation: "modal" })}
            />
            <Stack.Screen
              name="task-templates"
              options={{ title: "Templates", presentation: "modal" }}
            />
            <Stack.Screen
              name="project-share"
              options={{ title: "Share", presentation: "modal" }}
            />
            <Stack.Screen name="project-invite" options={{ title: "Invite", ...sideSwipes }} />
            <Stack.Screen name="join" options={{ title: "Invite" }} />
            <Stack.Screen name="reminders" options={{ title: "Reminders" }} />
            <Stack.Screen
              name="profile"
              options={{ title: "Preview settings", presentation: "modal" }}
            />
            <Stack.Screen
              name="monitoring"
              options={{ title: "Monitoring", presentation: "modal" }}
            />
          </Stack.Protected>
        </Stack>
        {state.status === "signedIn" && (
          <>
            <LinkOpener />
            <PermissionPrompt />
            <SetupCover />
          </>
        )}
      </PreviewProvider>
    </MobileDataProvider>
  );
}
