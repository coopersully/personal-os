import type { Calendar, CalendarToday } from "@personal-os/domain";
import { localDateAt, localDateToIso } from "@personal-os/domain";
import { router } from "expo-router";
import { type ReactNode, useEffect, useRef } from "react";
import { View } from "react-native";
import { useWorkspaceHeader } from "../../components/header-page";
import type { PictureProps } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { PictureScreen } from "../../components/picture-screen";
import { Placeholder } from "../../components/placeholder";
import type { RowAction } from "../../components/row-action-button";
import { useAuth } from "../auth/context";
import { DecisionStack } from "../decisions/decision-stack";
import { AttendanceButtons } from "./attendance";
import { shortZoneName, shownIn } from "./away";
import { AwayPicture, awayPalette, awayPictureHeight } from "./away-picture";
import { findClashes, spanWords } from "./clash";
import {
  type useAnsweredEvents,
  useCalendarAnswers,
  useCalendarScope,
  type useCalendarToday,
  useNow,
} from "./data";
import {
  daySky,
  daySkyLabel,
  finishedEvents,
  mayMissRepeating,
  missingRepeating,
  todayHeadline,
} from "./day-sky";
import { DaySkyPicture, daySkyHeight } from "./day-sky-picture";
import { PageRow, Patch, Quiet, RowGroup, solidColor } from "./phone-parts";
import { useQuestionAnswer } from "./question-answers";
import { AwayRows, PairTiles } from "./question-parts";
import { awayQuestion, type CalendarQuestion, clashQuestion, pairQuestion } from "./questions";
import { AddedForYou, MergedForYou, RestOfToday } from "./rest-of-today";
import { maybeSame, withoutEvents } from "./same-event";
import { nextOnYourDay, todayAt } from "./today";
import { currentAnswer } from "./today-view";
import type { CalendarsById } from "./ui";

const soon = 60 * 60_000;
const openCalendars = () => router.push("/settings/calendar");

/**
 * Calendar's opening page on iPhone: today as one sky, the next commitment as its sentence, and
 * the rest of today on the sheet below. What Calendar isn't sure about comes first, as one stack
 * of yes/no cards, and takes the headline unless something is on now or about to start.
 */
export function TodayPage({
  read,
  events,
  eventsFailed,
  calendars,
  shown,
  segments,
  notices,
  menu,
  onRefresh,
}: {
  read: ReturnType<typeof useCalendarToday>;
  /** The coming days' events as the person has answered; `events` is undefined until read. */
  events: ReturnType<typeof useAnsweredEvents>;
  eventsFailed: boolean;
  calendars: CalendarsById;
  /** Shown calendars, or undefined until the list is read. */
  shown: readonly Calendar[] | undefined;
  segments: ReactNode;
  notices: ReactNode;
  /** Rows every Calendar view adds to the header's menu. */
  menu: readonly RowAction[];
  onRefresh: () => Promise<unknown>;
}) {
  const now = useNow(60_000, true);
  const { session, state } = useAuth();
  const epoch = session.epoch();
  const { away } = useCalendarScope();
  const { answers } = useCalendarAnswers();
  const answer = useQuestionAnswer();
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

  const noneShown = !!shown && !shown.length;
  const today =
    data && current && !noneShown
      ? nextOnYourDay(
          withoutEvents(
            shownIn(todayAt(currentAnswer(data, read), now), away?.timeZone ?? data.timeZone, now),
            events.gone,
          ),
          now,
        )
      : null;
  const questions: CalendarQuestion[] = [];
  if (today && answers && events.events) {
    const trip =
      away && answers.away?.zone !== away.timeZone
        ? awayQuestion(events.events, away, state.user?.homeLocation?.label, now)
        : null;
    if (trip) questions.push(trip);
    for (const clash of findClashes(today, now, calendars))
      if (!answers.declined.includes(clash.key))
        questions.push(clashQuestion(clash, today.timeZone));
    for (const pair of maybeSame(events.events, answers.pairs, now))
      questions.push(pairQuestion(pair));
  }
  const headline = today && todayHeadline(today, now);
  useWorkspaceHeader({
    menu: [
      ...(headline?.lead
        ? [
            {
              id: "calendar-lead",
              label: `Open ${headline.lead.event.title}`,
              icon: "info" as const,
              onPress: () =>
                router.push({
                  pathname: "/calendar-event",
                  params: { id: headline.lead?.event.id as string },
                }),
            },
          ]
        : []),
      ...menu,
    ],
  });

  let picture: PictureProps;
  let body: ReactNode;
  if (noneShown) {
    picture = plain(calendars.size ? "Every calendar is hidden" : "No calendars yet", {
      detail: calendars.size
        ? "Choose calendars to see their events."
        : "Connect or create one to see your day.",
    });
    body = (
      <>
        {segments}
        <RowGroup>
          <PageRow
            title="Calendars"
            leading={<Patch icon="calendar" color={picturePalette.calendar.bottom} />}
            value="Open"
            action
            onPress={openCalendars}
          />
        </RowGroup>
      </>
    );
  } else if (today && headline) {
    const [first] = questions;
    picture = questionPicture(first, today, now)
      ? headPicture(first, today)
      : dayPicture({ title: headline.title, detail: headline.detail, lead: true });
    const missing = [
      !events.events && eventsFailed ? "Events from earlier today couldn’t be loaded." : null,
      earlier(today) === "repeating" ? missingRepeating : null,
    ].filter((words) => words !== null);
    const rest = (
      <>
        {segments}
        {notices}
        <RestOfToday today={today} lead={headline.lead} now={now} calendars={calendars} />
        {missing.map((words) => (
          <Quiet key={words} words={words} />
        ))}
        {away && (
          <Quiet
            words={`Times show in ${shortZoneName(away.timeZone, now)}, where your phone is.`}
          />
        )}
      </>
    );
    body = first ? (
      <>
        <DecisionStack
          count={null}
          // The last answer takes the stack away with it; its Undo stays good for this sign-in.
          current={() => session.epoch() === epoch}
          decisions={questions.map((item) => ({
            key: item.key,
            workspace: "calendar" as const,
            question: item.question,
            reason: item.reason,
            yesLabel: item.yes,
            noLabel: item.no,
            body:
              item.kind === "pair" ? (
                <PairTiles events={item.pair.events} calendars={calendars} />
              ) : undefined,
            ...(item.kind !== "away" && { onAsk: () => router.push("/agent-chat") }),
            item,
          }))}
          decide={(decision, side) => answer(decision.item, side)}
        />
        {first.kind === "away" && (
          <AwayRows home={first.events} events={events.events ?? []} calendars={calendars} />
        )}
        {first.kind === "pair" && (
          <MergedForYou groups={events.groups} events={events.events ?? []} calendars={calendars} />
        )}
        <AddedForYou calendars={calendars} />
        {rest}
      </>
    ) : (
      <>
        {rest}
        <AddedForYou calendars={calendars} />
      </>
    );
  } else if (read.isPending || (outdated && read.fetchStatus === "fetching")) {
    picture = { ...plain("Loading your day"), palette: picturePalette.calendar, waiting: true };
    body = (
      <>
        {segments}
        <Placeholder label="Loading today" shape="card" />
      </>
    );
  } else {
    picture = plain("Couldn’t load your day", { detail: "Check your connection, then try again." });
    body = (
      <>
        {segments}
        {notices}
        <RowGroup>
          <PageRow
            title="Try again"
            leading={<Patch icon="disconnected" color={solidColor(picturePalette.fog.bottom)} />}
            onPress={() => void refetch()}
          />
        </RowGroup>
      </>
    );
  }
  return (
    <PictureScreen picture={picture} onRefresh={onRefresh} tabBar={false}>
      <View testID="calendar-next" style={{ gap: 16 }}>
        {body}
      </View>
    </PictureScreen>
  );

  function earlier(day: CalendarToday) {
    return !events.events
      ? "unread"
      : mayMissRepeating(events.events, day, calendars, now)
        ? "repeating"
        : "complete";
  }
  function dayPicture({
    title,
    detail,
    lead = false,
    offer,
  }: {
    title: string;
    detail: string | undefined;
    lead?: boolean;
    offer?: { startsAt: string; endsAt: string; words: string };
  }): PictureProps {
    const day = today as CalendarToday;
    const sky = daySky({
      today: day,
      finished: finishedEvents(events.events ?? [], calendars, now, day.timeZone),
      calendars,
      now,
      offer,
    });
    return {
      palette: picturePalette.calendar,
      title,
      detail,
      actions: lead && headline?.lead && <AttendanceButtons event={headline.lead.event} />,
      art: <DaySkyPicture sky={sky} />,
      artHeight: daySkyHeight,
      artLabel: daySkyLabel(sky, earlier(day)),
    };
  }
  function headPicture(question: CalendarQuestion, day: CalendarToday): PictureProps {
    const { title, detail } = question;
    if (question.kind === "away")
      return {
        palette: awayPalette,
        title,
        detail,
        art: <AwayPicture />,
        artHeight: awayPictureHeight,
      };
    return dayPicture({
      title,
      detail,
      ...(question.kind === "clash" && {
        offer: {
          ...question.clash,
          words: spanWords(question.clash.startsAt, question.clash.endsAt, day.timeZone),
        },
      }),
    });
  }
}

/** A question takes the headline unless something is on now or starts within the hour. */
function questionPicture(
  question: CalendarQuestion | undefined,
  today: CalendarToday,
  now: Date,
): question is CalendarQuestion {
  const next = today.next?.occurrence;
  const onNow = todayHeadline(today, now).lead;
  return (
    !!question &&
    (!onNow || (onNow === next && Date.parse(next?.startsAt ?? "") - now.getTime() > soon))
  );
}

/** A gray sky as tall as the drawing, so the page doesn't move when the day arrives. */
function plain(title: string, words: Pick<PictureProps, "detail"> = {}): PictureProps {
  return { palette: picturePalette.fog, title, ...words, art: null, artHeight: daySkyHeight };
}
