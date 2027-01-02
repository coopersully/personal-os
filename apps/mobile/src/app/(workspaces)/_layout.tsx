import { useGlobalSearchParams, useNavigation, usePathname, useRoute } from "expo-router";
import { type PropsWithChildren, useState } from "react";
import { Platform, View } from "react-native";
import { initialWindowMetrics, SafeAreaProvider } from "react-native-safe-area-context";
import { WorkspaceAddButton, WorkspaceAskButton } from "../../components/workspace-add-button";
import { WorkspaceChrome } from "../../components/workspace-chrome";
import { hasWorkspaceDock } from "../../components/workspace-clearance";
import { DockInsets, WorkspaceDock } from "../../components/workspace-dock";
import { WorkspaceStage } from "../../components/workspace-stage";
import { TodaySkyProvider } from "../../features/briefing/sky-context";
import { useChatInBar } from "../../features/manager/chat-in-bar";
import { useHeldPath } from "../../navigation/held-path";
import { workspaceApp } from "../../navigation/workspace-app";
import { WorkspaceMotion } from "../../navigation/workspace-motion";
import { useTheme } from "../../theme";

export default function WorkspaceLayout() {
  const isToday = usePathname() === "/" && !workspaceApp;
  const { skyPreview } = useGlobalSearchParams<{ skyPreview?: string }>();
  return (
    <TodaySkyProvider enabled={isToday} preview={skyPreview}>
      <WorkspaceFrame />
    </TodaySkyProvider>
  );
}
function WorkspaceFrame() {
  const theme = useTheme();
  // iPhone Mail owns its dock alongside the selected inboxes and Compose action.
  const localMail = usePathname().split("/")[1] === "mail" && Platform.OS === "ios";
  return (
    <OwnInsets>
      <WorkspaceMotion>
        <View
          style={{
            flex: 1,
            backgroundColor: theme.canvas,
          }}
        >
          <WorkspaceChrome>
            <WorkspacePages localMail={localMail} />
          </WorkspaceChrome>
          {!localMail && <WorkspaceDock />}
        </View>
      </WorkspaceMotion>
    </OwnInsets>
  );
}
/**
 * Opened from inside a sheet, such as a note from a task, a workspace page sits below the status bar
 * and has no room to leave for it. It measures its own edges there instead of the window's.
 */
function OwnInsets({ children }: PropsWithChildren) {
  const navigation = useNavigation();
  const { key } = useRoute();
  // Settled once: a change would mount every workspace again and lose what is open in it.
  const [above] = useState(() => {
    const base = navigation.getState()?.routes[0]?.key;
    return Platform.OS === "ios" && !!base && base !== key;
  });
  return above ? (
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>{children}</SafeAreaProvider>
  ) : (
    children
  );
}

function WorkspacePages({ localMail }: { localMail: boolean }) {
  const path = useHeldPath();
  // Without an agent Calendar is one page, which needs no bar.
  const calendar = path.split("/")[1] === "calendar";
  const calendarChat = useChatInBar("calendar", calendar);
  const docked = hasWorkspaceDock(path) && (!calendar || calendarChat);
  return (
    <DockInsets enabled={docked && !localMail}>
      <View style={{ flex: 1, overflow: "hidden" }}>
        <WorkspaceStage />
      </View>
      <WorkspaceAddButton browserOwnsTaskCapture={Platform.OS === "web"} />
      <WorkspaceAskButton />
    </DockInsets>
  );
}
