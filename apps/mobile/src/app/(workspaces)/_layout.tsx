import { Stack, useGlobalSearchParams, usePathname } from "expo-router";
import { type RefObject, useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WorkspaceAddButton, WorkspaceAskButton } from "../../components/workspace-add-button";
import { hasWorkspaceDock } from "../../components/workspace-clearance";
import { DockInsets, WorkspaceDock } from "../../components/workspace-dock";
import { WorkspaceHeader } from "../../components/workspace-header";
import {
  type HeroTone,
  WorkspaceHeaderInset,
  WorkspaceHeroTone,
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
  const reportTone = useRef<(owner: string, tone: HeroTone) => void>(() => {});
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
          <WorkspaceChrome report={report} reportTone={reportTone} />
        </View>
        <WorkspaceHeroVisibility.Provider value={report}>
          <WorkspaceHeroTone.Provider value={reportTone}>
            <WorkspaceHeaderInset.Provider value={insets.top + 76}>
              <WorkspacePages localMail={localMail} />
            </WorkspaceHeaderInset.Provider>
          </WorkspaceHeroTone.Provider>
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

function WorkspaceChrome({
  report,
  reportTone,
}: {
  report: RefObject<(visible: boolean) => void>;
  reportTone: RefObject<(owner: string, tone: HeroTone) => void>;
}) {
  const { sky } = useTodaySky();
  const theme = useTheme();
  const today = usePathname() === "/";
  const [visible, setVisible] = useState(true);
  const [picture, setPicture] = useState<{ owner: string; dark: boolean } | null>(null);
  useEffect(() => {
    // Leaving one drawing for another can report in either order; the new page's tone stands.
    reportTone.current = (owner, tone) =>
      setPicture((now) =>
        tone ? { owner, dark: tone === "dark" } : now?.owner === owner ? null : now,
      );
    return () => {
      reportTone.current = () => {};
    };
  }, [reportTone]);
  useEffect(() => {
    report.current = setVisible;
    return () => {
      report.current = () => {};
    };
  }, [report]);
  return (
    <WorkspaceHeader
      chromeDark={today && visible ? sky.chromeDark : (picture?.dark ?? theme.dark)}
    />
  );
}
