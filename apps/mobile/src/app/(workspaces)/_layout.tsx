import { Stack, useGlobalSearchParams, usePathname } from "expo-router";
import { type RefObject, useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WorkspaceAddButton, WorkspaceAskButton } from "../../components/workspace-add-button";
import { hasWorkspaceDock } from "../../components/workspace-clearance";
import { DockInsets, WorkspaceDock } from "../../components/workspace-dock";
import { WorkspaceHeader } from "../../components/workspace-header";
import {
  WorkspaceHeaderInset,
  WorkspaceHeroVisibility,
} from "../../components/workspace-header-inset";
import { TodaySkyProvider, useTodaySky } from "../../features/briefing/sky-context";
import { grantedScreens } from "../../navigation/access";
import { WorkspaceMotion } from "../../navigation/workspace-motion";
import { useTheme } from "../../theme";

const screenLayout = grantedScreens();

export default function WorkspaceLayout() {
  const isToday = usePathname() === "/";
  const { skyPreview } = useGlobalSearchParams<{ skyPreview?: string }>();
  return (
    <TodaySkyProvider enabled={isToday} preview={skyPreview}>
      <WorkspaceFrame />
    </TodaySkyProvider>
  );
}
function WorkspaceFrame() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  // iPhone Mail owns its dock alongside the selected inboxes and Compose action.
  const localMail = usePathname().split("/")[1] === "mail" && Platform.OS === "ios";
  const report = useRef<(visible: boolean) => void>(() => {});
  return (
    <WorkspaceMotion>
      <View
        style={{
          flex: 1,
          backgroundColor: theme.canvas,
        }}
      >
        <View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            paddingTop: insets.top,
            zIndex: 20,
          }}
        >
          <WorkspaceChrome report={report} />
        </View>
        <WorkspaceHeroVisibility.Provider value={report}>
          <WorkspaceHeaderInset.Provider value={insets.top + 76}>
            <WorkspacePages localMail={localMail} />
          </WorkspaceHeaderInset.Provider>
        </WorkspaceHeroVisibility.Provider>
        {!localMail && <WorkspaceDock />}
      </View>
    </WorkspaceMotion>
  );
}

function WorkspacePages({ localMail }: { localMail: boolean }) {
  const theme = useTheme();
  const docked = hasWorkspaceDock(usePathname());
  return (
    <DockInsets enabled={docked && !localMail}>
      <View style={{ flex: 1, overflow: "hidden" }}>
        <Stack
          screenLayout={screenLayout}
          screenOptions={{
            headerShown: false,
            animation: "none",
            gestureEnabled: false,
            contentStyle: { backgroundColor: theme.canvas },
          }}
        />
      </View>
      <WorkspaceAddButton browserOwnsTaskCapture={Platform.OS === "web"} />
      <WorkspaceAskButton />
    </DockInsets>
  );
}

function WorkspaceChrome({ report }: { report: RefObject<(visible: boolean) => void> }) {
  const { sky } = useTodaySky();
  const theme = useTheme();
  const today = usePathname() === "/";
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    report.current = setVisible;
    return () => {
      report.current = () => {};
    };
  }, [report]);
  return <WorkspaceHeader chromeDark={today && visible ? sky.chromeDark : theme.dark} />;
}
