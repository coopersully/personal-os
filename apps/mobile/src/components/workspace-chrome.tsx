import { Stack, useIsFocused, usePathname } from "expo-router";
import { type PropsWithChildren, type RefObject, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTodaySky } from "../features/briefing/sky-context";
import { goTo, startAt, type Trip, tripSlides } from "../navigation/bar-trip";
import { useHeldPath } from "../navigation/held-path";
import { selectedPage, slidesBetween } from "../navigation/workspace-pages";
import { useTheme } from "../theme";
import type { HeaderPlace } from "./header-places";
import { Arrived, motionIsStill } from "./motion";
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

/** What a page asks of the header: buttons for a dark or a light sky, or its own, and a blur. */
type Look = { dark: boolean | null; color: string | undefined };
type Slide = { path: string; trip: Trip; since: number; left: Look; arriving: Look };

/**
 * The header during a slide, when two pages pass under it. Its buttons are the ones that can be read
 * on both. A blur leaves with its page, and the next one comes once its page has arrived: both pages
 * are under the header until then, and a blur would lie over the two of them. A page
 * tapped during a slide waits for it, so the one that is arriving has its turn first.
 */
function useSlidLook(look: Look) {
  const path = useHeldPath();
  const [slide, setSlide] = useState<Slide>(() => ({
    path,
    trip: startAt(selectedPage(path)),
    since: 0,
    left: look,
    arriving: look,
  }));
  // Moved on by the timers below, so a slide always ends.
  const [clock, setClock] = useState(0);
  const last = useRef(look);
  if (slide.path !== path) {
    const now = Date.now();
    const place = selectedPage(path);
    const slides = slidesBetween(slide.path, path) && !motionIsStill();
    const trip = slides ? goTo(place, slide.trip, now) : startAt(place);
    // The page tapped before this one is the one sliding in, or it was skipped as well.
    const arriving = trip.sliding === slide.trip.place ? last.current : slide.arriving;
    // The page that moves out: of the slide that is still on, or of the one that starts now.
    const next = trip.sliding === place ? last.current : slide.arriving;
    const left = trip.until === slide.trip.until ? slide.left : next;
    setSlide({ path, trip, since: now, left, arriving });
    setClock(now);
  }
  const { trip, since, left } = slide;
  useEffect(() => {
    const now = Date.now();
    const timers = tripSlides(trip)
      .flatMap(({ start, covered, arrived, end }) => [start, covered, arrived, end])
      .flatMap((at) => (at > since ? [setTimeout(() => setClock(at), at - now)] : []));
    return () => timers.forEach(clearTimeout);
  }, [trip, since]);
  useEffect(() => {
    last.current = look;
  });
  const [first, second] = tripSlides(trip);
  const waits = second && clock < second.start;
  const { covered, arrived } = second && !waits ? second : first;
  // The two pages of the slide that is on.
  const from = second && !waits ? slide.arriving : left;
  const to = waits ? slide.arriving : look;
  const sliding = clock < (second ?? first).end;
  const alike = [left, ...(second ? [slide.arriving] : [])].every(({ dark }) => dark === look.dark);
  return {
    sliding,
    /** The buttons, and the status bar, which has no shape of its own to be read on. */
    ink: sliding && !alike ? null : look.dark,
    status: (clock < covered ? from : to).dark,
    blur: clock < arrived && from.color !== to.color ? { ...from, color: undefined } : to,
  };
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
  const color = dark === null ? theme.canvas : focused ? backdrop : heldBackdrop;
  const { ink, status, blur, sliding } = useSlidLook({ dark, color });
  const behind = ink === null ? null : ink ? "dark" : "light";
  const height = insets.top + workspaceHeaderHeight;
  return (
    <>
      {/* Under a sheet, iOS asks this screen for the status bar instead of the page inside it. */}
      <Stack.Screen
        options={{
          statusBarStyle: (status ?? theme.dark) ? "light" : "dark",
          ...((place || detail) && { headerShown: false }),
        }}
      />
      {!!blur.color && (
        <Arrived
          key={blur.color}
          plays={sliding}
          uncut
          pointerEvents="none"
          style={{ position: "absolute", top: 0, left: 0, right: 0, height }}
        >
          <PageBarBackdrop
            edge="top"
            color={blur.color}
            dark={blur.dark ?? theme.dark}
            solidFrom={headerFade / height}
          />
        </Arrived>
      )}
      {detail ? (
        <DetailBar sky={behind} {...detail} />
      ) : (
        <WorkspaceBar sky={behind} place={place} />
      )}
    </>
  );
}
