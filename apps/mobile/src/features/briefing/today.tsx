import {
  isLocalToday,
  shortClock,
  TODAY_GLANCE_CHECKLIST_LIMIT,
  TODAY_GLANCE_NEEDS_YOU_LIMIT,
  type TodayGlance,
  type TodayGlanceChecklistItem,
  type TodayGlanceItem,
  type TodayGlanceNextEvent,
  type TodayGlanceTomorrowItem,
  todayHeadline,
  todaySourceAlerts,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { PageProblems } from "../../components/feedback-places";
import { Icon, type IconName } from "../../components/icons";
import { Arrive, Pop } from "../../components/motion";
import { Placeholder } from "../../components/placeholder";
import { RecordRow } from "../../components/record-row";
import { Screen } from "../../components/screen";
import { captureGap, captureSize } from "../../components/workspace-clearance";
import {
  useWorkspaceHeaderInset,
  WorkspaceHeroVisibility,
} from "../../components/workspace-header-inset";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { DecisionStack } from "../decisions/decision-stack";
import { scheduleAnswers } from "../decisions/schedule-answers";
import { BriefingBoard } from "./board";
import { HandledForYou, handledKeys } from "./handled";
import {
  distinctChecklist,
  openGlancePath,
  setupRoute,
  useTodayData,
  workspaceName,
} from "./live-data";
import { TodayRitualCard } from "./ritual-card";
import { useTodaySetup } from "./setup-data";
import { AgentOrderQuestion, TodaySetupPanel, useTodaySetupFlow } from "./setup-panel";
import { useTodaySky } from "./sky-context";
import { TodayAlert } from "./today-alert";
import { TodayHeroBackdrop } from "./today-hero";
import { TodayMark, TodayRow, TodaySection } from "./today-list";

type Data = ReturnType<typeof useTodayData>;

const workspaceIcon: Record<TodayGlanceItem["workspace"], IconName> = {
  tasks: "tasks",
  calendar: "calendar",
  mail: "mail",
  finances: "finances",
};

function CheckButton({
  label,
  checked,
  disabled,
  onPress,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  // On iPhone every row starts with its workspace's mark, and a task's mark is its check.
  const phone = Platform.OS !== "web";
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      style={{ width: phone ? 36 : 34, height: 44, alignItems: "center", justifyContent: "center" }}
    >
      {phone ? (
        <Pop on={checked}>
          <TodayMark icon={checked ? "check" : "tasks"} color={t.tasks} />
        </Pop>
      ) : (
        <Pop
          on={checked}
          style={{
            width: 22,
            height: 22,
            borderRadius: 11,
            borderWidth: 1.5,
            borderColor: checked ? t.tasks : t.secondary,
            backgroundColor: checked ? t.tasks : "transparent",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {checked && <Icon name="save" color={t.white} size={12} />}
        </Pop>
      )}
    </Pressable>
  );
}

/**
 * On iPhone a row says what to do on one line and why on the next: "Reply to Dana Kim", "Lease
 * renewal, due today". An agent's reason takes the place of the plain context.
 */
function needWords(item: TodayGlanceItem, agentConnected: boolean, timeZone: string) {
  const reason = agentConnected ? item.reason : null;
  if (Platform.OS === "web") return { title: item.title, context: item.context, reason };
  if (item.kind !== "mail_thread" || !item.person)
    return { title: item.title, context: reason || item.context };
  const today = item.actBy && isLocalToday(item.actBy, new Date(), timeZone);
  return {
    title: `Reply to ${item.person}`,
    context: today ? `${item.title}, due today` : item.title,
  };
}

function NeedsYou({ glance, data }: { glance: TodayGlance; data: Data }) {
  const t = useTheme();
  // The server orders rows; agent-only decision rows live in their own stack.
  const rows = glance.needsYou
    .filter((item) => item.kind !== "decision")
    .slice(0, TODAY_GLANCE_NEEDS_YOU_LIMIT);
  const more = glance.more ?? [];
  if (!rows.length && !more.length) return null;
  // Older servers send only a total, which cannot say where the rest are.
  const uncounted = glance.more
    ? 0
    : glance.verdict.count - rows.length - todayDecisions(glance).length;
  return (
    <TodaySection title="Needs you">
      {rows.map((item) => (
        <TodayRow
          key={item.id}
          icon={item.action === "complete" ? undefined : workspaceIcon[item.workspace]}
          color={t[item.workspace]}
          {...needWords(item, glance.agentConnected, glance.timeZone)}
          onPress={() => openGlancePath(item.path)}
          leading={
            item.action === "complete" ? (
              <CheckButton
                label={`Complete ${item.title}`}
                checked={false}
                disabled={data.pending}
                onPress={() => void data.complete(item)}
              />
            ) : undefined
          }
        />
      ))}
      {more.map(({ workspace, count }) => (
        <TodayRow
          key={workspace}
          icon={workspaceIcon[workspace]}
          color={t[workspace]}
          title={`${count} more in ${workspaceName[workspace]}`}
          onPress={() => router.navigate(`/${workspace}`)}
        />
      ))}
      {uncounted > 0 && <TodayRow title={`${uncounted} more in your workspaces`} />}
    </TodaySection>
  );
}

/** The whole queue, not only the choices that reached the first five needs. */
function todayDecisions(glance: TodayGlance): TodayGlanceItem[] {
  if (!glance.agentConnected) return [];
  return (glance.decisions ?? glance.needsYou).filter(
    (item) =>
      item.action === "yes_no" &&
      item.kind === "decision" &&
      (item.workspace === "calendar" || item.workspace === "tasks") &&
      item.path === "/reviews",
  );
}

/** "Move “Pack” to 11:00?": the whole choice in one question, so Yes and No can answer it. */
export function scheduleQuestion(item: TodayGlanceItem, timeZone: string) {
  // The first part of the context asks the same thing; the rest says when to decide and what's due.
  const [ask, ...rest] = item.context?.split(" · ") ?? [];
  const now = new Date();
  const day = item.at && !isLocalToday(item.at, now, timeZone);
  const when =
    item.at &&
    `${day ? `${new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone }).format(new Date(item.at))} at ` : ""}${shortClock(item.at, timeZone)}`;
  const title = `“${item.title}”`;
  return {
    question: !when
      ? item.title
      : item.workspace === "calendar"
        ? `Move ${title} to ${when}?`
        : `Do ${title} ${day ? "on" : "at"} ${when}?`,
    detail: when ? item.reason || null : ask,
    reason: when ? rest.join(" · ") || null : item.reason,
  };
}

/**
 * Agent-only: the single yes/no decision stack, one card at a time through the shared
 * DecisionStack. Its section header has no panel so waiting cards can peek out behind the top one.
 */
function Decisions({ glance, data }: { glance: TodayGlance; data: Data }) {
  const decisions = todayDecisions(glance).map((item) => ({
    key: JSON.stringify([
      data.owner,
      item.workspace,
      item.id,
      item.recordId,
      item.decisionRevision ?? "1",
    ]),
    workspace: item.workspace,
    ...(Platform.OS === "web"
      ? {
          question: item.title,
          detail: item.context,
          reason: item.reason,
          ...scheduleAnswers(item.workspace),
        }
      : scheduleQuestion(item, glance.timeZone)),
    item,
  }));
  // A gesture may finish after a refresh has removed or reopened this choice.
  const offered = useRef<Set<string>>(new Set());
  useLayoutEffect(() => {
    offered.current = new Set(decisions.map((card) => card.key));
    return () => {
      offered.current.clear();
    };
  }, [decisions]);
  // A refresh can empty the queue or lose agent access while a human answer settles.
  // Hide all offers but keep the same account's Undo alive.
  const stack = (
    <DecisionStack
      key={`board-${data.owner}`}
      count={null}
      decisions={decisions}
      decide={async (card, side) => {
        if (!offered.current.has(card.key)) return { outcome: "abandoned" };
        return data.decide(card.item, side === "yes" ? "accept" : "decline");
      }}
    />
  );
  return (
    <View style={decisions.length ? undefined : { display: "none" }}>
      <TodaySection
        plain
        title={decisions.length ? "Decide" : ""}
        aside={decisions.length > 1 ? `1 of ${decisions.length}` : null}
      >
        {stack}
      </TodaySection>
    </View>
  );
}

function checklistRows(items: TodayGlanceChecklistItem[], data: Data) {
  return items
    .slice(0, TODAY_GLANCE_CHECKLIST_LIMIT)
    .map((item) => (
      <TodayRow
        key={item.id}
        title={item.title}
        onPress={() => openGlancePath(item.path)}
        leading={
          <CheckButton
            label={`${item.done ? "Reopen" : "Complete"} ${item.title}`}
            checked={item.done}
            disabled={data.pending}
            onPress={() => void data.toggleChecklist(item)}
          />
        }
      />
    ));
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

const tomorrowWhen = {
  event: ({ location }: TodayGlanceTomorrowItem, at: string) =>
    location ? `${at} at ${location}` : at,
  planned: (_: TodayGlanceTomorrowItem, at: string) => `Planned for ${at}`,
  due: (_: TodayGlanceTomorrowItem, at: string) => `Due ${at}`,
};

/** The evening's look ahead: tomorrow's first few events and tasks. */
function Tomorrow({ glance }: { glance: TodayGlance }) {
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
  return (
    <TodaySection title="Tomorrow">
      {tomorrow.map((item) => {
        const workspace = item.kind === "event" ? "calendar" : "tasks";
        return (
          <TodayRow
            key={`${workspace}:${item.recordId}`}
            icon={workspace}
            color={t[workspace]}
            title={item.title || "Untitled event"}
            context={tomorrowWhen[item.kind](item, shortClock(item.at, timeZone))}
            onPress={() => openGlancePath(item.path)}
          />
        );
      })}
    </TodaySection>
  );
}

/** The next event with its leave-by time, then what is left to check off. No timeline. */
function ComingUp({
  glance,
  data,
  items,
}: {
  glance: TodayGlance;
  data: Data;
  items: TodayGlanceChecklistItem[];
}) {
  const t = useTheme();
  const { nextEvent: event, money } = glance;
  if (!event && !money && !items.length) return null;
  return (
    <TodaySection title="Coming up">
      {event && <EventRow event={event} timeZone={glance.timeZone} />}
      {checklistRows(items, data)}
      {money && (
        <TodayRow
          icon="finances"
          color={t.finances}
          title={(Platform.OS !== "web" && money.daily) || money.text}
          context={Platform.OS === "web" ? null : money.verdict}
          onPress={() => openGlancePath(money.path)}
        />
      )}
    </TodaySection>
  );
}

/** Alerts the person put away, for as long as the app runs. New trouble has a new key. */
const dismissedAlerts = new Set<string>();

/**
 * One source that fell behind at a time, as an alert with its own repair. Today shows one alert at
 * a time, so `otherwise` waits until every source is fine or put away.
 */
function SourceAlert({
  glance,
  data,
  otherwise,
}: {
  glance: TodayGlance;
  data: Data;
  otherwise: ReactNode;
}) {
  const [, redraw] = useState(0);
  // Once a source recovers, its next failure is new trouble even if it was never checked before.
  useEffect(() => {
    for (const { workspace, coverage } of glance.sources)
      if (coverage === "covered")
        for (const key of dismissedAlerts)
          if (key.startsWith(`${data.owner}:${workspace}:`)) dismissedAlerts.delete(key);
  }, [glance.sources, data.owner]);
  const alert = todaySourceAlerts(glance.sources, glance.timeZone, new Date()).find(
    ({ key }) => !dismissedAlerts.has(`${data.owner}:${key}`),
  );
  if (!alert) return otherwise;
  return (
    <TodayAlert
      key={alert.key}
      title={alert.title}
      detail={alert.detail}
      onDismiss={() => {
        dismissedAlerts.add(`${data.owner}:${alert.key}`);
        redraw((count) => count + 1);
      }}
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

/**
 * Today on iPhone, read from the shared glance: what the day needs as the title, the due ritual at
 * the foot of the sky, then alerts, decisions, needs, what is coming up and what was handled. A
 * section with nothing in it is left out. Today owns no records; every row opens or writes its
 * workspace record.
 */
export default function TodayHome() {
  const t = useTheme();
  const timezone = useAuth().state.user?.planningTimezone;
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
  const setupFlow = useTodaySetupFlow(glance ?? null);
  const setupRead = useTodaySetup();
  // Refreshing the page also rereads setup, so a workspace signal that was unknown can recover.
  const refresh = async () => {
    void setupRead.refetch();
    // A failed pull ends here with its one error; what was handled then reports on its own.
    await data.pull();
    await Promise.all(
      handledKeys(data.owner).map((queryKey) => client.invalidateQueries({ queryKey })),
    );
  };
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
    ? todayHeadline(glance, new Date())
    : { title: data.loadFailed ? "Today couldn’t load" : "Checking your day…", detail: null };
  const checklist = glance ? distinctChecklist(glance) : [];
  const { weather, sky } = atmosphere;
  // The sky's own quiet color is a shade light for small words on the brightest part of a day.
  const quiet = sky.inkOnDark || Platform.OS === "web" ? sky.secondary : "#393c49";
  const today = [
    Platform.OS === "web" && !wide
      ? null
      : new Intl.DateTimeFormat("en-US", {
          timeZone: glance?.timeZone ?? timezone,
          weekday: "long",
          month: "long",
          day: "numeric",
        }).format(new Date()),
    weather && `${Math.round(weather.temperatureF)}° and ${weather.condition.toLowerCase()}`,
  ];
  return (
    <Screen
      chrome
      edgeToEdge
      fadingScrollbar
      onRefresh={refresh}
      onScroll={({ nativeEvent }) => {
        const visible = nativeEvent.contentOffset.y < heroHeight.current - headerInset;
        setLocalHeroVisible(visible);
        reportHero.current(visible);
      }}
    >
      <Stack.Screen
        options={{
          statusBarStyle: (heroVisible ? atmosphere.sky.chromeDark : t.dark) ? "light" : "dark",
          // iOS shades the top edge in the app's appearance, a dark smudge on a daytime sky.
          scrollEdgeEffects: { top: heroVisible ? "hidden" : "automatic" },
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
            ...(wide ? { borderRadius: spacing.lg, overflow: "hidden" as const } : {}),
          }}
        >
          <TodayHeroBackdrop />
          <View>
            {sky.source === "time" ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Use current location for the Today sky"
                accessibilityHint="Requests foreground location for local weather; saved-location weather or a time-based sky remains available."
                disabled={atmosphere.busy}
                onPress={() => void atmosphere.requestLocation()}
                hitSlop={{ top: 14, bottom: 12 }}
              >
                <Text
                  maxFontSizeMultiplier={1.6}
                  style={{ color: quiet, fontSize: 14, fontWeight: "500" }}
                >
                  {[...today, "Use local weather"].filter(Boolean).join(" · ")}
                </Text>
              </Pressable>
            ) : (
              <Text
                maxFontSizeMultiplier={1.6}
                style={{ color: quiet, fontSize: 14, fontWeight: "500" }}
              >
                {today.filter(Boolean).join(" · ")}
              </Text>
            )}
            {/* The day's answer arrives with the rows below it. */}
            <Arrive key={glance ? "answer" : "waiting"}>
              <Text
                accessibilityRole="header"
                maxFontSizeMultiplier={1.6}
                style={{
                  color: sky.ink,
                  fontSize: 34,
                  fontWeight: "700",
                  letterSpacing: -0.9,
                  lineHeight: 37,
                  marginTop: 4,
                }}
              >
                {headline.title}
              </Text>
              {!!headline.detail && (
                <Text
                  maxFontSizeMultiplier={1.6}
                  style={{ color: quiet, fontSize: 16, lineHeight: 22, marginTop: 6 }}
                >
                  {headline.detail}
                </Text>
              )}
            </Arrive>
          </View>
          {/* The due ritual closes the header. It does not depend on the glance, so it still shows
              when the glance could not load, and it renders nothing when no ritual is due. */}
          <TodayRitualCard />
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
          {!glance && !data.loadFailed && <Placeholder label="Loading today" shape="card" />}
          {data.loadFailed && !glance && (
            <TodayAlert
              title="nohmi couldn’t check your workspaces"
              detail="This is not an all-clear."
              primary={{ label: "Try again", onPress: () => void data.retryLoad() }}
            />
          )}
          {glance && (
            <>
              {setupFlow.step && setupFlow.setup ? (
                <TodaySetupPanel
                  glance={glance}
                  setup={setupFlow.setup}
                  step={setupFlow.step}
                  onStep={setupFlow.onStep}
                />
              ) : (
                <SourceAlert
                  glance={glance}
                  data={data}
                  otherwise={
                    setupFlow.askOrder ? (
                      <AgentOrderQuestion
                        first={glance.needsYou.find((item) => item.kind !== "decision")?.title}
                        onAnswer={setupFlow.answerOrder}
                      />
                    ) : null
                  }
                />
              )}
              <Decisions glance={glance} data={data} />
              <NeedsYou glance={glance} data={data} />
              {Platform.OS === "web" ? (
                <BriefingBoard
                  key={`board-${data.owner}`}
                  columns={wide}
                  tasks={
                    checklist.length ? (
                      <TodaySection title="Daily checklist">
                        {checklistRows(checklist, data)}
                      </TodaySection>
                    ) : null
                  }
                  schedule={
                    glance.nextEvent || glance.money ? (
                      <ComingUp glance={glance} data={data} items={[]} />
                    ) : null
                  }
                />
              ) : (
                <ComingUp glance={glance} data={data} items={checklist} />
              )}
              <Tomorrow glance={glance} />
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
