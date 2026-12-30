import { useGlobalSearchParams, usePathname } from "expo-router";
import { Platform, View } from "react-native";
import { WorkspaceAddButton, WorkspaceAskButton } from "../../components/workspace-add-button";
import { WorkspaceChrome } from "../../components/workspace-chrome";
import { hasWorkspaceDock } from "../../components/workspace-clearance";
import { DockInsets, WorkspaceDock } from "../../components/workspace-dock";
import { WorkspaceStage } from "../../components/workspace-stage";
import { TodaySkyProvider } from "../../features/briefing/sky-context";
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
  );
}

function WorkspacePages({ localMail }: { localMail: boolean }) {
  const docked = hasWorkspaceDock(useHeldPath());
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
