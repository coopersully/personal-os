import type { Calendar, CalendarEvent } from "@personal-os/domain";
import { localDateAt, localDateToIso } from "@personal-os/domain";
import { type PropsWithChildren, type ReactNode, useEffect, useRef } from "react";
import { Icon } from "../../components/icons";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { PictureScreen } from "../../components/picture-screen";
import { Placeholder } from "../../components/placeholder";
import { RecordRow } from "../../components/record-row";
import { useTheme, workspaceColor } from "../../theme";
import { AttendanceButtons } from "./attendance";
import { type useCalendarToday, useNow } from "./data";
import {
  daySky,
  daySkyLabel,
  finishedEvents,
  mayMissRepeating,
  missingRepeating,
  todayHeadline,
} from "./day-sky";
import { DaySkyPicture, daySkyHeight } from "./day-sky-picture";
import { todayAt } from "./today";
import { currentAnswer, TodayAnswer } from "./today-view";
import { type CalendarsById, Copy } from "./ui";

/**
 * Calendar's opening page on iPhone: today as one sky, the next commitment as its sentence, and
 * the rest of today on the sheet below. While there is no answer the sky is plain gray.
 */
export function TodayPage({
  read,
  events,
  eventsFailed,
  calendars,
  shown,
  controls,
  notices,
  onRefresh,
  children,
}: PropsWithChildren<{
  read: ReturnType<typeof useCalendarToday>;
  /** Today's events, for the ones that have already ended; undefined until they are read. */
  events: readonly CalendarEvent[] | undefined;
  eventsFailed: boolean;
  calendars: CalendarsById;
  /** Shown calendars, or undefined until the list is read. */
  shown: readonly Calendar[] | undefined;
  controls: ReactNode;
  notices: ReactNode;
  onRefresh: () => Promise<unknown>;
}>) {
  const t = useTheme();
  const now = useNow(60_000, true);
  const { data, refetch } = read;
  const localDate = data ? localDateToIso(localDateAt(now, data.timeZone)) : null;
  const current = !!data && data.date === localDate;
  // Past midnight the answer is yesterday's. Ask once for the new day; if that fails or the server
  // is still on yesterday, the regular poll and Retry take over.
  const outdated = data && !current ? localDate : null;
  const asked = useRef<string | null>(null);
  const ask = useRef(refetch);
  useEffect(() => {
    ask.current = refetch;
  });
  useEffect(() => {
    if (!outdated || asked.current === outdated) return;
    asked.current = outdated;
    void ask.current();
  }, [outdated]);

  let picture: PictureProps;
  let body: ReactNode = null;
  if (shown && !shown.length) {
    picture = plain(calendars.size ? "Every calendar is hidden" : "No calendars yet", {
      detail: calendars.size
        ? "Choose calendars to see their events."
        : "Connect or create one in Settings.",
    });
  } else if (data && current) {
    const today = todayAt(currentAnswer(data, read), now);
    const { title, detail, lead } = todayHeadline(today, now);
    const earlier = !events
      ? "unread"
      : mayMissRepeating(events, today, calendars, now)
        ? "repeating"
        : "complete";
    const sky = daySky({
      today,
      finished: finishedEvents(events ?? [], calendars, now, today.timeZone),
      calendars,
      now,
    });
    picture = {
      palette: picturePalette.calendar,
      title,
      detail,
      actions: lead && <AttendanceButtons event={lead.event} />,
      art: <DaySkyPicture sky={sky} />,
      artHeight: daySkyHeight,
      artLabel: daySkyLabel(sky, earlier),
    };
    body = (
      <>
        <TodayAnswer today={today} now={now} calendars={calendars} lead={lead} />
        {!events && eventsFailed && <Copy>Events from earlier today couldn’t be loaded.</Copy>}
        {earlier === "repeating" && <Copy>{missingRepeating}</Copy>}
      </>
    );
  } else if (read.isPending || (outdated && read.fetchStatus === "fetching")) {
    picture = plain("Loading your day");
    body = <Placeholder label="Loading today" shape="card" />;
  } else {
    picture = plain("Couldn’t load your day");
    body = (
      <RecordRow
        title="Retry loading"
        leading={<Icon name="disconnected" color={workspaceColor(t, "calendar")} />}
        onPress={() => void refetch()}
      />
    );
  }
  return (
    <PictureScreen picture={picture} onRefresh={onRefresh} tabBar={false}>
      {controls}
      {notices}
      {body}
      {children}
    </PictureScreen>
  );
}

/** A gray sky as tall as the drawing, so the page doesn't move when the day arrives. */
function plain(title: string, words: Pick<PictureProps, "detail"> = {}): PictureProps {
  return { palette: picturePalette.fog, title, ...words, art: null, artHeight: daySkyHeight };
}
