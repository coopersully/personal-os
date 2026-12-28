import { Stack, useIsFocused, usePathname } from "expo-router";
import { type PropsWithChildren, type RefObject, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTodaySky } from "../features/briefing/sky-context";
import { useTheme } from "../theme";
import type { HeaderPlace } from "./header-places";
import { PageBarBackdrop } from "./page-bar-backdrop";
import { headerFade } from "./page-bar-fade";
import { DetailBar, type DetailBarProps, WorkspaceBar } from "./workspace-bar";
import {
  type HeroTone,
  WorkspaceHeaderInset,
  WorkspaceHeroTone,
  WorkspaceHeroVisibility,
  workspaceHeaderHeight,
} from "./workspace-header-inset";

type ReportTone = (owner: string, tone: HeroTone, backdrop?: string) => void;

/**
 * The iPhone header over a page, and what the page tells it: the room it takes, and the sky behind
 * it. The workspaces share one. A page outside them that has the same header, such as Memory, wraps
 * itself in one with its `place`, and a page opened above them says its `detail`: its title, its way
 * back and its "…".
 */
export function WorkspaceChrome({
  place,
  detail,
  children,
}: PropsWithChildren<{ place?: HeaderPlace; detail?: DetailBarProps }>) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const report = useRef<(visible: boolean, scrolled?: boolean) => void>(() => {});
  const reportTone = useRef<ReportTone>(() => {});
  return (
    <View style={{ flex: 1, backgroundColor: theme.canvas }}>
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
        <Header place={place} detail={detail} report={report} reportTone={reportTone} />
      </View>
      <WorkspaceHeroVisibility.Provider value={report}>
        <WorkspaceHeroTone.Provider value={reportTone}>
          <WorkspaceHeaderInset.Provider value={insets.top + workspaceHeaderHeight}>
            {children}
          </WorkspaceHeaderInset.Provider>
        </WorkspaceHeroTone.Provider>
      </WorkspaceHeroVisibility.Provider>
    </View>
  );
}

function Header({
  place,
  detail,
  report,
  reportTone,
}: {
  place: HeaderPlace | undefined;
  detail: DetailBarProps | undefined;
  report: RefObject<(visible: boolean, scrolled?: boolean) => void>;
  reportTone: RefObject<ReportTone>;
}) {
  const { sky } = useTodaySky();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const today = usePathname() === "/" && !place && !detail;
  const [visible, setVisible] = useState(true);
  const [scrolled, setScrolled] = useState(false);
  const [picture, setPicture] = useState<{
    owner: string;
    dark: boolean;
    backdrop: string | undefined;
  } | null>(null);
  useEffect(() => {
    // Leaving one drawing for another can report in either order; the new page's tone stands.
    reportTone.current = (owner, tone, backdrop) =>
      setPicture((now) =>
        tone ? { owner, dark: tone === "dark", backdrop } : now?.owner === owner ? null : now,
      );
    return () => {
      reportTone.current = () => {};
    };
  }, [reportTone]);
  useEffect(() => {
    report.current = (shown, moved = false) => {
      setVisible(shown);
      setScrolled(moved);
    };
    return () => {
      report.current = () => {};
    };
  }, [report]);
  const current = today && visible ? sky.chromeDark : (picture?.dark ?? null);
  const backdrop = (today && visible ? scrolled && sky.topColor : picture?.backdrop) || undefined;
  // A sheet takes the focus and the path, but the same page still shows above it.
  const focused = useIsFocused();
  const [held, hold] = useState(current);
  const [heldBackdrop, holdBackdrop] = useState(backdrop);
  useEffect(() => {
    if (!focused) return;
    hold(current);
    holdBackdrop(backdrop);
  }, [focused, current, backdrop]);
  const dark = focused ? current : held;
  // What passes under the header is blurred, in the color of the page or of the sky behind it.
  const behind = dark === null ? null : dark ? "dark" : "light";
  const color = dark === null ? theme.canvas : focused ? backdrop : heldBackdrop;
  const height = insets.top + workspaceHeaderHeight;
  return (
    <>
      {/* Under a sheet, iOS asks this screen for the status bar instead of the page inside it. */}
      <Stack.Screen
        options={{
          statusBarStyle: (dark ?? theme.dark) ? "light" : "dark",
          ...((place || detail) && { headerShown: false }),
        }}
      />
      {!!color && (
        <View
          pointerEvents="none"
          style={{ position: "absolute", top: 0, left: 0, right: 0, height }}
        >
          <PageBarBackdrop
            edge="top"
            color={color}
            dark={dark ?? theme.dark}
            solidFrom={headerFade / height}
          />
        </View>
      )}
      {detail ? (
        <DetailBar sky={behind} {...detail} />
      ) : (
        <WorkspaceBar sky={behind} place={place} />
      )}
    </>
  );
}
