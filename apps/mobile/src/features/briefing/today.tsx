import {
  type CloudQuestion,
  type CloudStorage,
  type ComputerOverview,
  type ComputerQuestion,
  type ConnectionProblem,
  cloudProviderNames,
  dateIn,
  shortClock,
  type TodayGlance,
  type TodayGlanceItem,
  type TodayGlanceNextEvent,
  theComputer,
  todayGreeting,
  todayHeadline,
  todaySourceAlerts,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, useWindowDimensions, View } from "react-native";
import { ConnectionAlert } from "../../components/connection-alert";
import { useConnectionProblems } from "../../components/connection-problems";
import { PageProblems } from "../../components/feedback-places";
import { Icon } from "../../components/icons";
import { KeyElement } from "../../components/motion";
import { pictureWidth, summaryArtHeight } from "../../components/picture";
import { usePictureSummary } from "../../components/picture-summary";
import { RecordRow } from "../../components/record-row";
import { Screen } from "../../components/screen";
import { captureGap, captureSize } from "../../components/workspace-clearance";
import {
  useWorkspaceHeaderInset,
  WorkspaceHeroVisibility,
} from "../../components/workspace-header-inset";
import { spacing, useTheme } from "../../theme";
import { lookIcon } from "../appearance/record-icon";
import { useAuth } from "../auth/context";
import { RestOfToday } from "../calendar/rest-of-today";
import { type DecisionSide, DecisionStack, type OwnDecision } from "../decisions/decision-stack";
import { useReadyReplies } from "../decisions/ready-replies";
import { scheduleFace } from "../decisions/schedule-card";
import { openMonths, useMonthFinished } from "../finances/months-data";
import { usePaydayGoals } from "../finances/payday";
import { useAnswerCloud, useCloudStorage } from "../settings/cloud-data";
import { cloudCard } from "../settings/cloud-storage";
import { useAnswerComputer, useComputers } from "../settings/computers-data";
import { computerCard } from "../settings/devices";
import { PageRow, Patch, pageSide, RowGroup } from "../tasks/page-parts";
import { BriefingBoard } from "./board";
import { HandledForYou, handledKeys } from "./handled";
import {
  distinctChecklist,
  openGlancePath,
  setupRoute,
  useTodayData,
  workspaceName,
} from "./live-data";
import { supportsLocalWeather } from "./location-support";
import { DailyChecklist, NeedsYou, TomorrowTasks, todayDecisions } from "./needs-you";
import { TodayRitualCard } from "./ritual-card";
import { useTodaySetup } from "./setup-data";
import { useSetupDecisions, useTodaySetupFlow } from "./setup-panel";
import { useTodaySky } from "./sky-context";
import { TodayAlert } from "./today-alert";
import { TodayArc } from "./today-arc";
import { TodayHeroBackdrop } from "./today-hero";
import { TodayRow, TodaySection, workspaceIcon } from "./today-list";
import { EventsLoading, TodayLoading } from "./today-loading";
import { type TodaySchedule, useTodaySchedule } from "./today-schedule";

type Data = ReturnType<typeof useTodayData>;

/** A choice from the day's queue. The first part of its context asks the same thing again. */
export function scheduleQuestion(item: TodayGlanceItem, timeZone: string) {
  const [ask, ...rest] = item.context?.split(" · ") ?? [];
  if (!item.at || (item.workspace !== "calendar" && item.workspace !== "tasks"))
    return {
      question: item.title,
      detail: ask,
      reason: item.reason,
      yesLabel: "Accept",
      noLabel: "Leave as is",
    };
  return {
    ...scheduleFace({ workspace: item.workspace, title: item.title, at: item.at, timeZone }),
    // When to decide and what is due follow the agent's reason.
    reason: [item.reason, rest.join(" · ")].filter(Boolean).join(" ") || null,
  };
}

/** The one row that says a paycheck arrived, which its own questions replace. */
export const paydayRowPrefix = "finance_review:payday:";

/**
 * Everything that waits for a yes or no, in one stack: setup, times to move, replies that are ready,
 * what a paycheck is for, then computers and storage. Its section header has no panel so waiting
 * cards can peek out behind the top one.
 */
function Decisions({
  glance,
  data,
  setup,
  replies,
  payday,
  computers,
  cloud,
}: {
  glance: TodayGlance;
  data: Data;
  setup: readonly OwnDecision[];
  /** Mail replies that are written and only wait to be sent. */
  replies: readonly OwnDecision[];
  payday: readonly OwnDecision[];
  /** The one question about the person's own computers, after what their workspaces ask. */
  computers: ComputerOverview | undefined;
  /** What nohmi or an agent asks about their cloud storage, last. */
  cloud: CloudStorage | undefined;
}) {
  const answerComputer = useAnswerComputer();
  const answerCloud = useAnswerCloud();
  const asked = todayDecisions(glance).map((item) => ({
    key: JSON.stringify([
      data.owner,
      item.workspace,
      item.id,
      item.recordId,
      item.decisionRevision ?? "1",
    ]),
    workspace: item.workspace,
    ...scheduleQuestion(item, glance.timeZone),
    decide: (side: DecisionSide) => data.decide(item, side === "yes" ? "accept" : "decline"),
  }));
  const computer = computers?.question;
  const decisions: OwnDecision[] = [
    ...setup,
    ...asked,
    ...replies,
    ...payday,
    ...(computer
      ? [
          {
            ...computerCard(computer, computers.computers),
            decide: (side: DecisionSide) => answerComputer(computer, side),
          },
        ]
      : []),
    ...(cloud?.questions ?? []).map((question) => ({
      ...cloudCard(question, cloud?.accounts),
      decide: (side: DecisionSide) => answerCloud(question, side),
    })),
  ];
  const keys = decisions.map((card) => card.key).join("\n");
  // A gesture may finish after a refresh has removed or reopened this choice.
  const offered = useRef<Set<string>>(new Set());
  useLayoutEffect(() => {
    offered.current = new Set(keys.split("\n"));
    return () => {
      offered.current.clear();
    };
  }, [keys]);
  // A refresh can empty the queue or lose agent access while a human answer settles.
  // Hide all offers but keep the same account's Undo alive.
  return (
    <View style={decisions.length ? undefined : { display: "none" }}>
      <TodaySection plain title={decisions.length ? "Decisions" : ""}>
        <DecisionStack
          key={`board-${data.owner}`}
          decisions={decisions}
          decide={async (card, side) => {
            if (!offered.current.has(card.key)) return { outcome: "abandoned" };
            return card.decide(side);
          }}
        />
      </TodaySection>
    </View>
  );
}

/** "52 min", "1 hr", "2 hr 15 min": how long until something starts. */
export function untilStart(at: string, now: Date) {
  const minutes = Math.max(0, Math.round((Date.parse(at) - now.getTime()) / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours && `${hours} hr`, (rest || !hours) && `${rest} min`].filter(Boolean).join(" ");
}

function EventRow({ event, timeZone }: { event: TodayGlanceNextEvent; timeZone: string }) {
  const t = useTheme();
  if (Platform.OS !== "web")
    return (
      <TodayRow
        icon="calendar"
        color={t.calendar}
        title={event.title || "Untitled event"}
        context={`${shortClock(event.startsAt, timeZone)}${event.location ? ` at ${event.location}` : ""}${
          event.leaveBy ? ` · leave by ${shortClock(event.leaveBy, timeZone)}` : ""
        }`}
        value={untilStart(event.startsAt, new Date())}
        onPress={() => openGlancePath(event.path)}
      />
    );
  return (
    <TodayRow
      icon="calendar"
      color={t.calendar}
      title={event.title || "Untitled event"}
      context={
        [event.location, event.leaveBy ? `leave by ${shortClock(event.leaveBy, timeZone)}` : null]
          .filter(Boolean)
          .join(" · ") || null
      }
      value={shortClock(event.startsAt, timeZone)}
      onPress={() => openGlancePath(event.path)}
    />
  );
}

/** The evening's look ahead: tomorrow's first few events, then its tasks. */
function Tomorrow({ glance, data }: { glance: TodayGlance; data: Data }) {
  const t = useTheme();
  const { tomorrow, tomorrowEvent, timeZone } = glance;
  if (Platform.OS === "web" || !tomorrow)
    return tomorrowEvent ? (
      <TodaySection title="Tomorrow">
        <TodayRow
          icon="calendar"
          color={t.calendar}
          title={tomorrowEvent.title || "Untitled event"}
          context={tomorrowEvent.location}
          value={shortClock(tomorrowEvent.startsAt, timeZone)}
          onPress={() => openGlancePath(tomorrowEvent.path)}
        />
      </TodaySection>
    ) : null;
  const events = tomorrow.filter((item) => item.kind === "event");
  const tasks = tomorrow.filter((item) => item.kind !== "event");
  return (
    <TodaySection title="Tomorrow" plain>
      {events.length > 0 && (
        <RowGroup>
          {events.map((item) => {
            const title = item.title || "Untitled event";
            const detail = [shortClock(item.at, timeZone), item.location]
              .filter(Boolean)
              .join(" · ");
            return (
              <PageRow
                key={`${item.recordId}-${item.at}`}
                title={title}
                detail={detail}
                accessibilityLabel={`${title}, ${detail}`}
                leading={<Patch icon={lookIcon(plainLook, title, "calendar")} color={t.calendar} />}
                onPress={() => openGlancePath(item.path)}
              />
            );
          })}
        </RowGroup>
      )}
      {tasks.length > 0 && <TomorrowTasks items={tasks} timeZone={timeZone} data={data} />}
    </TodaySection>
  );
}
const plainLook = { icon: null, color: null, description: null };

/** The month that just finished, in one sentence, once. */
function MonthNews({ glance, grouped = false }: { glance: TodayGlance; grouped?: boolean }) {
  const t = useTheme();
  const news = useMonthFinished(glance.sources.some(({ workspace }) => workspace === "finances"));
  const [opened, setOpened] = useState<string | null>(null);
  if (!news || opened === news.month) return null;
  const row = (
    <TodayRow
      icon="finances"
      color={t.finances}
      title={news.title}
      context={news.line}
      onPress={() => {
        news.seen();
        setOpened(news.month);
        openMonths({ month: news.month });
      }}
    />
  );
  return grouped ? (
    <RowGroup>{row}</RowGroup>
  ) : (
    <TodaySection title="Last month">{row}</TodaySection>
  );
}

/** The browser's schedule card: the next event with its leave-by time, then the money line. */
function ComingUp({ glance }: { glance: TodayGlance }) {
  const t = useTheme();
  const { nextEvent: event, money } = glance;
  if (!event && !money) return null;
  return (
    <TodaySection title="Coming up">
      {event && <EventRow event={event} timeZone={glance.timeZone} />}
      {money && (
        <TodayRow
          icon="finances"
          color={t.finances}
          title={money.text}
          onPress={() => openGlancePath(money.path)}
        />
      )}
    </TodaySection>
  );
}

/**
 * What the day still holds on iPhone: Calendar's own rows, then the money line. When only the
 * calendar could not be read, the next event the glance knows of stands in.
 */
function RestOfDay({ glance, schedule }: { glance: TodayGlance; schedule: TodaySchedule }) {
  const t = useTheme();
  const { nextEvent, money } = glance;
  const { today } = schedule;
  return (
    <>
      {today ? (
        <RestOfToday
          eventsOnly
          today={today}
          lead={null}
          now={schedule.now}
          calendars={schedule.calendars}
        />
      ) : (
        nextEvent &&
        (schedule.pending ? (
          <EventsLoading />
        ) : (
          <TodaySection title="Next">
            <EventRow event={nextEvent} timeZone={glance.timeZone} />
          </TodaySection>
        ))
      )}
      {money && (
        <RowGroup>
          <TodayRow
            icon="finances"
            color={t.finances}
            title={money.daily || money.text}
            context={money.verdict}
            onPress={() => openGlancePath(money.path)}
          />
        </RowGroup>
      )}
      <MonthNews glance={glance} grouped />
    </>
  );
}

/** Alerts the person put away, for as long as the app runs. New trouble has a new key. */
const dismissedAlerts = new Set<string>();

/** One source that fell behind at a time, until the person puts it away or it recovers. */
function useSourceAlert(
  glance: TodayGlance | null | undefined,
  owner: Data["owner"],
  /** Broken connections have the page's own alert, which says more. */
  broken: readonly ConnectionProblem[],
) {
  const [, redraw] = useState(0);
  const sources = glance?.sources;
  // Once a source recovers, its next failure is new trouble even if it was never checked before.
  useEffect(() => {
    for (const { workspace, coverage } of sources ?? [])
      if (coverage === "covered")
        for (const key of dismissedAlerts)
          if (key.startsWith(`${owner}:${workspace}:`)) dismissedAlerts.delete(key);
  }, [sources, owner]);
  const alert =
    glance &&
    todaySourceAlerts(glance.sources, glance.timeZone, new Date()).find(
      ({ key, workspace }) =>
        !dismissedAlerts.has(`${owner}:${key}`) &&
        !broken.some(({ workspaces }) => workspaces.some((name) => name === workspace)),
    );
  if (!alert) return null;
  return {
    ...alert,
    dismiss: () => {
      dismissedAlerts.add(`${owner}:${alert.key}`);
      redraw((count) => count + 1);
    },
  };
}

/** That source as an alert with its own repair. */
function SourceAlert({
  alert,
  data,
}: {
  alert: NonNullable<ReturnType<typeof useSourceAlert>>;
  data: Data;
}) {
  return (
    <TodayAlert
      title={alert.title}
      detail={alert.detail}
      onDismiss={alert.dismiss}
      secondary={{
        label: `Open ${workspaceName[alert.workspace]}`,
        onPress: () => router.navigate(`/${alert.workspace}`),
      }}
      primary={{ label: "Try again", onPress: () => void data.retrySource(alert.workspace) }}
    />
  );
}

/** During setup only: the workspaces that are not connected yet, one tap each. */
function AddWorkspaces({ glance }: { glance: TodayGlance }) {
  const t = useTheme();
  const missing = glance.sources.filter((source) => source.coverage === "not_connected");
  if (!missing.length) return null;
  return (
    <TodaySection title="Add to today">
      {missing.map(({ workspace }) => (
        <TodayRow
          key={workspace}
          icon={workspaceIcon[workspace]}
          color={t[workspace]}
          title={`Add ${workspaceName[workspace]}`}
          onPress={() => router.push(setupRoute[workspace])}
        />
      ))}
    </TodaySection>
  );
}

/** The page width from which Today has room for two columns of cards. */
const wideTodayWidth = 640;

/** What is asked outside the workspaces, for a day that would otherwise read as an all-clear. */
function otherQuestions(computer: ComputerQuestion | null, cloud: readonly CloudQuestion[]) {
  const [first] = cloud;
  if (computer)
    return first
      ? "A few questions, about your computer and storage."
      : `One question, about ${theComputer(computer.computerName)}.`;
  if (!first) return null;
  return cloud.length === 1
    ? `One question, about ${cloudProviderNames[first.provider]}.`
    : `${cloud.length} questions, about your storage.`;
}

/**
 * Today on iPhone, read from the shared glance: the day in a sentence, then the day itself or the due
 * ritual at the foot of the sky, then decisions, alerts, needs, what is left and what was handled. A
 * section with nothing in it is left out. Today owns no records; every row opens or writes its
 * workspace record.
 */
export default function TodayHome() {
  const t = useTheme();
  const user = useAuth().state.user;
  const timezone = user?.planningTimezone;
  const atmosphere = useTodaySky();
  const headerInset = useWorkspaceHeaderInset();
  const heroHeight = useRef(400);
  const reportHero = useContext(WorkspaceHeroVisibility);
  useEffect(() => {
    reportHero.current(true);
    return () => reportHero.current(true);
  }, [reportHero]);
  const [heroVisible, setLocalHeroVisible] = useState(true);
  // A wide browser page sets the sky in a rounded panel and its cards in two columns.
  const [pageWidth, setPageWidth] = useState(0);
  const wide = Platform.OS === "web" && pageWidth >= wideTodayWidth;
  const client = useQueryClient();
  const data = useTodayData();
  const glance = data.glance;
  const computers = useComputers();
  const computer = computers.data?.question ?? null;
  const storage = useCloudStorage();
  const cloud = storage.data?.questions ?? [];
  const calendar = glance?.sources.find((source) => source.workspace === "calendar")?.coverage;
  // Only the phone draws the day and lists Calendar's rows, so only there is Calendar read.
  const schedule = useTodaySchedule(
    Platform.OS !== "web" && calendar !== "not_connected" && calendar !== "no_access",
  );
  const setupFlow = useTodaySetupFlow(glance ?? null);
  const { problems: broken } = useConnectionProblems();
  const sourceAlert = useSourceAlert(glance, data.owner, broken);
  const setupDecisions = useSetupDecisions(glance ?? null, {
    ...setupFlow,
    // An order made while a source is behind isn't worth asking about yet.
    askOrder: setupFlow.askOrder && !sourceAlert && !broken.length,
  });
  const setupRead = useTodaySetup();
  // Finances says when a paycheck has goals waiting; only then are its questions read.
  const payday = usePaydayGoals(
    !!glance?.needsYou.some(({ id }) => id.startsWith(paydayRowPrefix)),
  );
  const ready = useReadyReplies(glance ?? undefined);
  // Refreshing the page also rereads setup, so a workspace signal that was unknown can recover.
  const refresh = async () => {
    void setupRead.refetch();
    // A failed pull ends here with its one error; what was handled then reports on its own.
    await Promise.all([
      data.pull(),
      schedule.refetch(),
      computers.isEnabled && computers.refetch({ throwOnError: true }),
    ]);
    await Promise.all(
      handledKeys(data.owner).map((queryKey) => client.invalidateQueries({ queryKey })),
    );
  };
  const { width } = useWindowDimensions();
  const phone = Platform.OS !== "web";
  const localWeather = supportsLocalWeather();
  const zone = glance?.timeZone ?? timezone ?? "UTC";
  // Nothing is blurred here: the day under the two lines is what the page is for. The words below
  // follow the day, so only its date says which summary was dismissed.
  const summary = usePictureSummary({
    workspace: "today",
    words: phone && timezone ? { id: dateIn(zone, new Date()), title: "Today" } : null,
    menu:
      phone && atmosphere.sky.source === "time"
        ? [
            {
              id: "weather",
              label: "Use local weather",
              icon: "location",
              disabled: atmosphere.busy,
              onPress: () => void atmosphere.requestLocation(),
            },
          ]
        : [],
  });
  if (!timezone)
    return (
      <Screen chrome>
        <RecordRow
          title="Set your timezone"
          subtitle="Today uses your timezone for what is due and what is next."
          leading={<Icon name="clock" color={t.secondary} />}
          onPress={() => router.push("/settings")}
        />
      </Screen>
    );
  const headline = glance
    ? todayHeadline(
        // Computers or storage that couldn't be read may be asking something, and a broken
        // connection may be hiding something, so there is no all-clear.
        (computers.isError || storage.isError || broken.length > 0) &&
          glance.verdict.kind === "clear"
          ? { ...glance, verdict: { ...glance.verdict, kind: "stale" } }
          : glance,
        new Date(),
        otherQuestions(computer, cloud),
      )
    : {
        // The page is itself from the first frame; only what it says about the day is missing.
        title: todayGreeting(user?.displayName, new Date(), timezone),
        detail: data.loadFailed ? "nohmi couldn’t check your day yet." : null,
      };
  const checklist = glance ? distinctChecklist(glance) : [];
  const { weather, sky } = atmosphere;
  const outside =
    weather && `${Math.round(weather.temperatureF)}° and ${weather.condition.toLowerCase()}`;
  const today = [
    !phone && !wide
      ? null
      : new Intl.DateTimeFormat("en-US", {
          timeZone: glance?.timeZone ?? timezone,
          weekday: "long",
          month: "long",
          day: "numeric",
        }).format(new Date()),
    outside,
  ];
  return (
    <Screen
      chrome
      edgeToEdge
      fadingScrollbar
      onRefresh={refresh}
      onScroll={({ nativeEvent }) => {
        const { y } = nativeEvent.contentOffset;
        summary.atTop.current = y <= 8;
        const visible = y < heroHeight.current - headerInset;
        setLocalHeroVisible(visible);
        reportHero.current(visible, y > 8);
      }}
    >
      <Stack.Screen
        options={{
          statusBarStyle: (heroVisible ? atmosphere.sky.chromeDark : t.dark) ? "light" : "dark",
          // The header draws its own blur, in the color of the page or of the sky.
          scrollEdgeEffects: { top: "hidden" },
        }}
      />
      <View
        onLayout={({ nativeEvent }) => setPageWidth(nativeEvent.layout.width)}
        style={[
          { flexGrow: 1 },
          wide && {
            width: "100%",
            maxWidth: 1040,
            alignSelf: "center",
            paddingHorizontal: spacing.lg,
            paddingTop: headerInset + spacing.xs,
          },
        ]}
      >
        <View
          onLayout={({ nativeEvent }) => {
            heroHeight.current = nativeEvent.layout.height;
          }}
          style={{
            gap: spacing.lg,
            paddingHorizontal: 18,
            paddingTop: (wide ? 0 : headerInset) + spacing.lg,
            paddingBottom: wide ? spacing.lg : 44,
            // As much sky as the drawings at the top of the other workspaces.
            ...(phone && {
              minHeight: headerInset + 64 + summaryArtHeight * Math.min(width / pictureWidth, 1.4),
              justifyContent: "space-between" as const,
            }),
            ...(wide ? { borderRadius: spacing.lg, overflow: "hidden" as const } : {}),
          }}
        >
          <TodayHeroBackdrop />
          {phone ? (
            <Text
              accessibilityRole="header"
              accessibilityLabel={today[0] || undefined}
              maxFontSizeMultiplier={1.6}
              style={{
                color: sky.ink,
                fontSize: 33,
                lineHeight: 36,
                fontWeight: "700",
                letterSpacing: -0.9,
              }}
            >
              {new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long" }).format(
                new Date(),
              )}
            </Text>
          ) : (
            <View>
              {sky.source === "time" ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    localWeather
                      ? "Use current location for the Today sky"
                      : "Edit saved city for weather"
                  }
                  accessibilityHint={
                    localWeather
                      ? "Requests foreground location for local weather."
                      : "Opens Profile to change your saved location."
                  }
                  disabled={localWeather && atmosphere.busy}
                  onPress={() =>
                    localWeather
                      ? void atmosphere.requestLocation()
                      : router.push("/settings/profile")
                  }
                  hitSlop={{ top: 14, bottom: 12 }}
                >
                  <Text
                    maxFontSizeMultiplier={1.6}
                    style={{ color: sky.secondary, fontSize: 14, fontWeight: "500" }}
                  >
                    {[...today, localWeather ? "Use local weather" : "Edit saved city"]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </Pressable>
              ) : (
                <Text
                  maxFontSizeMultiplier={1.6}
                  style={{ color: sky.secondary, fontSize: 14, fontWeight: "500" }}
                >
                  {today.filter(Boolean).join(" · ")}
                </Text>
              )}
              {/* The day's answer pops in; the rows below it only fade. */}
              <KeyElement
                ready={!!glance || data.loadFailed}
                // Room for the sentence to come, so the page below barely moves when it does.
                style={glance || data.loadFailed ? undefined : { minHeight: 96 }}
              >
                <Text
                  accessibilityRole="header"
                  maxFontSizeMultiplier={1.6}
                  style={{
                    color: sky.ink,
                    fontSize: 28,
                    fontWeight: "700",
                    letterSpacing: -0.7,
                    lineHeight: 32,
                    marginTop: 4,
                  }}
                >
                  {headline.title}
                </Text>
                {!!headline.detail && (
                  <Text
                    maxFontSizeMultiplier={1.6}
                    style={{ color: sky.secondary, fontSize: 16, lineHeight: 22, marginTop: 6 }}
                  >
                    {headline.detail}
                  </Text>
                )}
              </KeyElement>
            </View>
          )}
          {/* The due ritual closes the header. It does not depend on the glance, so it still shows
              when the glance could not load, and it renders nothing when no ritual is due. */}
          <TodayRitualCard
            otherwise={
              Platform.OS === "web" ? null : (
                <TodayArc
                  events={schedule.arc}
                  timeZone={schedule.today?.timeZone ?? glance?.timeZone ?? timezone}
                  night={sky.phase === "night"}
                  ink={sky.ink}
                  now={schedule.now}
                />
              )
            }
          />
        </View>
        <View
          style={{
            flexGrow: 1,
            backgroundColor: t.canvas,
            marginTop: wide ? 0 : -26,
            borderTopLeftRadius: 26,
            borderTopRightRadius: 26,
            paddingHorizontal: wide ? 0 : 18,
            paddingTop: 30,
            // The last row scrolls clear of the round Ask button.
            paddingBottom: wide ? spacing.xl : captureSize + captureGap * 2,
            gap: 22,
          }}
        >
          <PageProblems />
          <ConnectionAlert />
          {summary.open && (
            // The day's answer pops in; the rows below it only fade.
            <KeyElement
              ready={!!glance || data.loadFailed}
              // Room for the sentence to come, so the page below barely moves when it does.
              style={glance || data.loadFailed ? undefined : { minHeight: 50 }}
            >
              <Text
                accessibilityRole="header"
                style={{
                  color: t.ink,
                  fontSize: 20,
                  lineHeight: 25,
                  fontWeight: "600",
                  letterSpacing: -0.3,
                }}
              >
                {headline.title}
              </Text>
              {(outside || headline.detail) && (
                <Text style={{ color: t.secondary, fontSize: 16, lineHeight: 22, marginTop: 3 }}>
                  {[outside && `${outside}.`, headline.detail].filter(Boolean).join(" ")}
                </Text>
              )}
            </KeyElement>
          )}
          {!glance && !data.loadFailed && <TodayLoading />}
          {data.loadFailed && !glance && (
            <TodayAlert
              title="Today couldn’t load"
              detail="Check your connection. This doesn’t mean you’re clear."
              primary={{ label: "Try again", onPress: () => void data.retryLoad() }}
            />
          )}
          {glance && (
            <>
              <Decisions
                glance={glance}
                data={data}
                setup={setupDecisions}
                replies={ready.replies}
                payday={payday}
                computers={computers.data}
                cloud={storage.data}
              />
              {/* What couldn't be read is not a question, so it never sits above one. */}
              {!setupFlow.step && sourceAlert && (
                <SourceAlert key={sourceAlert.key} alert={sourceAlert} data={data} />
              )}
              <NeedsYou
                key={`needs-${data.owner}`}
                glance={glance}
                data={data}
                bleed={wide ? 0 : pageSide}
                asked={[...(payday.length ? [paydayRowPrefix] : []), ...ready.asked]}
              />
              {Platform.OS === "web" ? (
                <BriefingBoard
                  key={`board-${data.owner}`}
                  columns={wide}
                  tasks={checklist.length ? <DailyChecklist items={checklist} data={data} /> : null}
                  schedule={
                    glance.nextEvent || glance.money ? (
                      <>
                        <ComingUp glance={glance} />
                        <MonthNews glance={glance} />
                      </>
                    ) : null
                  }
                />
              ) : (
                <>
                  <RestOfDay glance={glance} schedule={schedule} />
                  <DailyChecklist items={checklist} data={data} />
                </>
              )}
              <Tomorrow glance={glance} data={data} />
              <HandledForYou key={`handled-${data.owner}`} glance={glance} />
              {(setupFlow.step || glance.verdict.kind === "not_set_up") && (
                <AddWorkspaces glance={glance} />
              )}
            </>
          )}
        </View>
      </View>
    </Screen>
  );
}
