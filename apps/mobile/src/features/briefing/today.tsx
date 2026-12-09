import { taskEditorRoute } from "@personal-os/client-features/tasks";
import {
  type CalendarEvent,
  localDateAt,
  localDateTimeToUtc,
  type MailThreadSummary,
  parseLocalDate,
  type TaskWorkspaceItem,
} from "@personal-os/domain";
import { type Href, router, Stack, useFocusEffect } from "expo-router";
import { type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { SecondaryItem } from "../../components/dashboard-ui";
import { DecisionPeek } from "../../components/decision-peek";
import { Icon, type IconName } from "../../components/icons";
import { RecordRow } from "../../components/record-row";
import { Screen } from "../../components/screen";
import {
  useWorkspaceHeaderInset,
  WorkspaceHeroVisibility,
} from "../../components/workspace-header-inset";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { eventOccursOnDay, eventTimeLabel } from "../calendar/logic";
import { FinanceDecisions } from "../decisions/finance-decisions";
import { expectedAmount, financeLabel, formatLocalDate } from "../finances/presentation";
import { MailReader } from "../mail/reader";
import { TaskRow } from "../tasks/task-row";
import { BriefCard, BriefText, GoalProgressCard } from "./brief-card";
import { TodayCards } from "./dashboard-cards";
import { useTodayData } from "./live-data";
import { useTodaySky } from "./sky-context";
import { TodayHeroBackdrop } from "./today-hero";
import { TodaySpending } from "./today-spending";
import { WeeklyCheckIn } from "./weekly-check-in";

type Row = {
  id: string;
  title: string;
  subtitle: string;
  value?: string;
  tone?: "attention" | "incorrect";
  needsAttention?: boolean;
  icon: IconName;
  workspace: "tasks" | "finances" | "calendar" | "mail";
  href: Href;
  /** Replaces navigation for rows whose detail is not a route, such as a conversation. */
  onPress?: () => void;
  at?: string;
};
function clothingSuggestion(temperatureF: number, condition: string) {
  const layers =
    temperatureF < 32
      ? "Winter coat, hat and gloves"
      : temperatureF < 50
        ? "Sweater and jacket"
        : temperatureF < 65
          ? "Light jacket"
          : temperatureF < 80
            ? "Short sleeves"
            : "Light, breathable clothing";
  if (/snow|sleet|ice|freezing/i.test(condition)) return layers + " · waterproof boots";
  if (/rain|drizzle|shower|storm/i.test(condition)) return layers + " · rain shell";
  return layers;
}
const clip = (text: string) => (text.length > 140 ? `${text.slice(0, 137).trimEnd()}…` : text);
/** What is left of today: events still running or ahead by start time, then all-day events. */
function remainingEvents(events: CalendarEvent[], timezone: string, now: Date) {
  const today = localDateAt(now, timezone);
  return events
    .filter(
      (event) =>
        event.status !== "cancelled" &&
        eventOccursOnDay(event, today, timezone) &&
        (event.allDay || Date.parse(event.endsAt) > now.getTime()),
    )
    .sort(
      (a, b) =>
        Number(a.allDay) - Number(b.allDay) ||
        Date.parse(a.startsAt) - Date.parse(b.startsAt) ||
        a.title.localeCompare(b.title),
    );
}
function BriefSection({
  title,
  subsection = false,
  color,
  caption,
  rows,
  empty,
  footer,
}: {
  title: string;
  subsection?: boolean;
  color: string;
  caption?: string;
  rows: Row[];
  empty: string;
  footer?: ReactNode;
}) {
  const t = useTheme();
  const renderRow = (row: Row) => (
    <SecondaryItem
      key={row.id}
      attention={row.needsAttention ?? !!row.tone}
      onPress={row.onPress ?? (() => router.push(row.href))}
    >
      <RecordRow
        compact
        title={row.title}
        subtitle={row.subtitle}
        subtitleLines={2}
        value={row.value}
        valueTone={row.tone}
        onPress={row.onPress ?? (() => router.push(row.href))}
        interactive={false}
        leading={
          <Icon
            name={row.needsAttention || row.tone ? "attention" : row.icon}
            color={row.needsAttention || row.tone ? t.warning : color}
            size={16}
          />
        }
      />
    </SecondaryItem>
  );
  return (
    <BriefCard
      title={title}
      subsection={subsection}
      moreCount={rows.length - 2}
      caption={caption ?? (rows.length > 2 ? String(rows.length) : undefined)}
      footer={footer}
      details={
        rows.length > 2 ? (
          <View style={{ gap: spacing.xs }}>{rows.slice(2).map(renderRow)}</View>
        ) : undefined
      }
    >
      {rows.length ? rows.slice(0, 2).map(renderRow) : <BriefText text={empty} />}
    </BriefCard>
  );
}
export default function TodayHome() {
  const t = useTheme();
  const [decisionsEmpty, setDecisionsEmpty] = useState(false);
  const atmosphere = useTodaySky();
  const headerInset = useWorkspaceHeaderInset();
  const heroHeight = useRef(400);
  const reportHero = useContext(WorkspaceHeroVisibility);
  useEffect(() => {
    reportHero.current(true);
    return () => reportHero.current(true);
  }, [reportHero]);
  const [heroVisible, setLocalHeroVisible] = useState(true);
  const data = useTodayData();
  const { timezone, now } = data;
  const [conversation, setConversation] = useState<MailThreadSummary | null>(null);
  // In the browser, returning from a task editor puts keyboard focus back on the row that
  // opened it, or on the row now in its place when that task left Today.
  const openRows = useRef(new Map<string, unknown>());
  const taskKeys = useRef<string[]>([]);
  const returnFocus = useRef<{ key: string; index: number } | null>(null);
  useFocusEffect(
    useCallback(() => {
      const target = returnFocus.current;
      if (Platform.OS !== "web" || !target) return;
      returnFocus.current = null;
      const frame = requestAnimationFrame(() => {
        const keys = taskKeys.current;
        const key = keys.includes(target.key)
          ? target.key
          : keys[Math.min(target.index, keys.length - 1)];
        const row = key ? openRows.current.get(key) : null;
        (row as { focus?: () => void } | undefined)?.focus?.();
      });
      return () => cancelAnimationFrame(frame);
    }, []),
  );
  if (!timezone)
    return (
      <Screen chrome>
        <RecordRow
          title="Set your timezone"
          subtitle="Today uses your timezone for tasks and expected payments."
          leading={<Icon name="clock" color={t.secondary} />}
          onPress={() => router.push("/settings")}
        />
      </Screen>
    );
  const tasks = data.tasks.data?.items ?? [];
  taskKeys.current = tasks.map((item) => item.kind + item.record.id);
  function checklistItem(item: TaskWorkspaceItem) {
    const key = item.kind + item.record.id;
    return (
      <TaskRow
        compact
        key={key}
        openRef={(row) => {
          if (row) openRows.current.set(key, row);
          else openRows.current.delete(key);
        }}
        item={item}
        marked={false}
        selecting={false}
        first={false}
        last={false}
        pending={data.completing}
        onOpen={() => {
          returnFocus.current = { key, index: taskKeys.current.indexOf(key) };
          router.push(
            taskEditorRoute(
              { kind: item.kind, id: item.record.id, origin: { view: "today" } },
              { readOnly: item.readOnly },
            ),
          );
        }}
        onSelect={() => {}}
        onComplete={() => void data.complete(item)}
      />
    );
  }
  const end = new Date(`${data.range?.from}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 6);
  const through = end.toISOString().slice(0, 10);
  const occurrences = (data.upcoming.data?.occurrences ?? []).filter(
    (item) =>
      item.inCurrentSchedule &&
      ["expected", "partially_matched"].includes(item.matchState) &&
      item.localDate >= (data.range?.from ?? "") &&
      item.localDate <= through,
  );
  const upcomingMoney: Row[] = occurrences
    .map(
      (item): Row => ({
        id: item.key,
        title: item.displayName,
        subtitle: `${formatLocalDate(item.localDate)} · ${item.source.kind === "income" ? "Income" : "Payment"} expected`,
        value: expectedAmount(item),
        icon: item.source.kind === "income" ? "categoryDollar" : "calendar",
        workspace: "finances",
        at: localDateTimeToUtc(parseLocalDate(item.localDate), 0, timezone).toISOString(),
        href: { pathname: "/finances/plan", params: { view: "Cash flow" } },
      }),
    )
    .sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""))
    .slice(0, 3);
  const handled: Row[] = (data.activity.data?.entries ?? [])
    .filter(
      (entry) =>
        entry.kind === "financial_action" &&
        entry.actor?.type === "agent" &&
        entry.status === "applied" &&
        entry.occurredAt >= (data.start ?? ""),
    )
    .slice(0, 3)
    .map((entry) => {
      const transaction = entry.targets.find((target) => target.kind === "transaction");
      return {
        id: entry.id,
        title: financeLabel(entry.action),
        subtitle: clip(entry.explanation),
        icon: "check",
        workspace: "finances",
        href: transaction
          ? { pathname: "/finance-transaction", params: { id: transaction.id } }
          : { pathname: "/finance-activity" },
      };
    });
  const today = localDateAt(now, timezone);
  const sundayCheckIn =
    data.board?.data?.weeklyReviewEnabled &&
    new Date(Date.UTC(today.year, today.month - 1, today.day)).getUTCDay() === 0;
  const events = remainingEvents(data.events.data ?? [], timezone, now);
  const calendars = data.calendars.data;
  const noCalendars = calendars?.length === 0;
  const calendarsHidden = !!calendars?.length && !calendars.some((calendar) => calendar.isSelected);
  const schedule: Row[] = noCalendars
    ? [
        {
          id: "calendar-setup",
          title: "Add a calendar",
          subtitle: "Connect or create a calendar in Settings to see today’s events here.",
          icon: "calendar",
          workspace: "calendar",
          href: "/settings",
        },
      ]
    : calendarsHidden
      ? [
          {
            id: "calendar-hidden",
            title: "Every calendar is hidden",
            subtitle: "Choose calendars in Calendar to see their events here.",
            icon: "calendar",
            workspace: "calendar",
            href: "/calendar",
          },
        ]
      : events.slice(0, 3).map((event): Row => {
          const ongoing = !event.allDay && Date.parse(event.startsAt) <= now.getTime();
          return {
            id: `event:${event.id}`,
            title: event.title || "Untitled event",
            subtitle: [
              eventTimeLabel(event, today, timezone),
              event.status === "tentative" ? "Tentative" : null,
              event.location,
            ]
              .filter(Boolean)
              .join(" · "),
            value: ongoing ? "Now" : undefined,
            icon: "calendar",
            workspace: "calendar",
            href: { pathname: "/calendar-event", params: { id: event.id } },
          };
        });
  const mailItems = data.mail.data ?? [];
  const noMailAccounts = data.mailAccounts.data?.length === 0;
  // Without the calendar or account list the screen cannot tell an empty day or a clear inbox
  // from a workspace that is not set up, so the section says the read failed instead.
  const calendarUnknown = data.events.isError || (data.calendars.isError && !calendars);
  const mailUnknown = data.mail.isError || (data.mailAccounts.isError && !data.mailAccounts.data);
  const mail: Row[] =
    noMailAccounts && !mailItems.length
      ? [
          {
            id: "mail-setup",
            title: "Connect a mail account",
            subtitle: "Mail that needs you appears here once an account is connected in Settings.",
            icon: "mail",
            workspace: "mail",
            href: "/settings",
          },
        ]
      : mailItems.map(
          (thread): Row => ({
            id: thread.id,
            title: thread.subject || "No subject",
            subtitle: [thread.from.name || thread.from.address, thread.snippet]
              .filter(Boolean)
              .join(" · "),
            icon: "mail",
            workspace: "mail",
            href: "/mail",
            onPress: () => setConversation(thread),
          }),
        );
  const unread = (data.mailAccounts.data ?? [])
    .flatMap((account) => account.mailboxes)
    .filter((mailbox) => mailbox.role === "inbox")
    .reduce((total, mailbox) => total + mailbox.unreadCount, 0);
  const coverage = ["Tasks", noCalendars ? null : "Calendar", noMailAccounts ? null : "Mail"]
    .filter(Boolean)
    .join(", ");
  const upcomingUnavailable =
    data.upcoming.isError || !!data.upcoming.data?.unavailableSources.length;
  const bills = occurrences.filter((item) => item.source.kind === "obligation").length;
  const chips: { icon: IconName; label: string; href: Href; tone?: "incorrect" }[] = [
    {
      icon: "tasks",
      label: data.tasks.data
        ? `${data.tasks.data.total} to-do${data.tasks.isError ? " · cached" : ""}`
        : data.tasks.isPending
          ? "Loading to-do…"
          : "To-do unavailable",
      href: "/tasks",
    },
    ...(data.overdue.data?.total
      ? [
          {
            icon: "attention" as const,
            label: `${data.overdue.data.total} overdue`,
            tone: "incorrect" as const,
            href: {
              pathname: "/task-browser" as const,
              params: { view: "today", due: "overdue", title: "Overdue", status: "open" },
            },
          },
        ]
      : []),
    {
      icon: "calendar",
      label: data.events.data
        ? `${events.length} ${events.length === 1 ? "event" : "events"} left${data.events.isError ? " · cached" : ""}`
        : data.events.isPending
          ? "Loading events…"
          : "Events unavailable",
      href: "/calendar",
    },
    ...(unread
      ? [{ icon: "mail" as const, label: `${unread} unread`, href: "/mail" as const }]
      : []),
    {
      icon: "wallet",
      label: data.upcoming.data?.unavailableSources.length
        ? "Payments incomplete"
        : data.upcoming.data
          ? `${bills} ${bills === 1 ? "payment" : "payments"}${data.upcoming.isError ? " · cached" : ""}`
          : data.upcoming.isPending
            ? "Loading payments…"
            : "Payments unavailable",
      href: { pathname: "/finances/plan", params: { view: "Cash flow" } },
    },
    ...(data.financeLoop.data?.state === "stalled"
      ? [
          {
            icon: "attention" as const,
            label: "Finance upkeep stalled",
            tone: "incorrect" as const,
            href: "/finances" as const,
          },
        ]
      : []),
  ];
  return (
    <Screen
      chrome
      edgeToEdge
      fadingScrollbar
      bounces={false}
      onScroll={({ nativeEvent }) => {
        const visible = nativeEvent.contentOffset.y < heroHeight.current - headerInset;
        setLocalHeroVisible(visible);
        reportHero.current(visible);
      }}
    >
      <Stack.Screen
        options={{
          statusBarStyle: (heroVisible ? atmosphere.sky.chromeDark : t.dark) ? "light" : "dark",
        }}
      />
      <View style={{ flexGrow: 1 }}>
        <View
          onLayout={({ nativeEvent }) => {
            heroHeight.current = nativeEvent.layout.height;
          }}
          style={{
            gap: spacing.xs,
            paddingHorizontal: spacing.lg,
            paddingTop: headerInset + spacing.lg,
            paddingBottom: spacing.xl + spacing.md,
          }}
        >
          <TodayHeroBackdrop />
          {Platform.OS !== "web" && (
            <Text style={{ color: atmosphere.sky.secondary, fontSize: 13 }}>
              {new Intl.DateTimeFormat("en-US", {
                timeZone: timezone,
                weekday: "long",
                month: "long",
                day: "numeric",
              }).format(now)}
            </Text>
          )}
          <Text
            accessibilityRole="header"
            style={{
              color: atmosphere.sky.ink,
              fontSize: 34,
              fontWeight: "600",
              letterSpacing: -1.1,
              lineHeight: 39,
            }}
          >
            Your day, at a glance.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Use current location for the Today sky"
            accessibilityHint="Requests foreground location for local weather; saved-location weather or a time-based sky remains available."
            disabled={atmosphere.busy}
            onPress={() => void atmosphere.requestLocation()}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: atmosphere.sky.secondary, fontSize: 12 }}>
              {atmosphere.label}
              {atmosphere.sky.source === "time" ? " · Use local weather" : ""}
            </Text>
          </Pressable>
        </View>
        <View
          style={{
            flexGrow: 1,
            backgroundColor: t.canvas,
            marginTop: -spacing.lg,
            borderTopLeftRadius: spacing.lg,
            borderTopRightRadius: spacing.lg,
            paddingHorizontal: spacing.lg,
            paddingTop: spacing.lg,
            paddingBottom: spacing.xl,
            gap: spacing.md,
          }}
        >
          {/* One scrolling row, bled to the screen edges, so the glance never grows taller. */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            accessibilityLabel="Today at a glance"
            style={{ marginHorizontal: -spacing.lg, flexGrow: 0 }}
            contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.sm }}
          >
            {chips.map((chip) => (
              <Pressable
                key={chip.label}
                accessibilityRole="button"
                onPress={() => router.push(chip.href)}
                style={{ minHeight: 44, justifyContent: "center" }}
              >
                <View
                  style={{
                    minHeight: 28,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 5,
                    paddingHorizontal: spacing.md,
                    backgroundColor: t.surface,
                    borderRadius: 99,
                  }}
                >
                  <Icon
                    name={chip.icon}
                    size={14}
                    color={chip.tone ? t.destructive : t.secondary}
                  />
                  <Text
                    style={{
                      color: chip.tone === "incorrect" ? t.destructive : t.ink,
                      fontSize: 13,
                    }}
                  >
                    {chip.label}
                  </Text>
                </View>
              </Pressable>
            ))}
          </ScrollView>
          <TodayCards
            status={
              <View
                style={{
                  flex: 1,
                  minWidth: 0,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: spacing.xs,
                }}
              >
                {/* Refresh progress and failures belong to the one Sonner toast `refresh` owns;
                    this line only carries the always-present source timestamp. */}
                <Text style={{ color: t.secondary, fontSize: 12, flexShrink: 1 }}>
                  {data.loading
                    ? "Loading your day…"
                    : data.updatedAt > 0
                      ? `Updated ${new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", minute: "2-digit" }).format(data.updatedAt)}`
                      : null}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Refresh Today"
                  accessibilityHint={`Refresh ${coverage} & Finances`}
                  disabled={data.refreshing}
                  onPress={() => void data.refresh()}
                  style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
                >
                  <Icon name="refresh" color={t.secondary} size={15} />
                </Pressable>
              </View>
            }
            emptyCards={{
              upcomingMoney: !!data.upcoming.data && !upcomingMoney.length && !upcomingUnavailable,
              decisions: decisionsEmpty,
              schedule: !schedule.length && !calendarUnknown && !!data.events.data,
              mail: !mail.length && !mailUnknown && !!data.mail.data,
              tasks: !tasks.length && !!data.tasks.data && !data.tasks.isError,
              goals:
                !!data.goals?.data && !data.goals.data.some((goal) => goal.status === "active"),
              note: !data.board?.data?.composition.summaries.note,
              weather: atmosphere.sky.source === "time",
              review:
                !sundayCheckIn && !!data.activity.data && !handled.length && !data.activity.isError,
            }}
            board={data.board?.data}
            busy={data.savingCard}
            save={data.saveCard}
            saveMorningHour={data.saveMorningHour}
            saveWeeklyPreference={data.saveWeeklyPreference}
            timezone={timezone}
          >
            {{
              decisions: decisionsEmpty ? (
                <FinanceDecisions onEmptyChange={setDecisionsEmpty} />
              ) : (
                <DecisionPeek
                  label="Decisions waiting"
                  hint="Opens the decision in agent chat"
                  height={150}
                  onPress={() =>
                    router.push({ pathname: "/agent-chat", params: { decision: "open" } })
                  }
                >
                  <FinanceDecisions onEmptyChange={setDecisionsEmpty} />
                </DecisionPeek>
              ),
              schedule: (
                <BriefSection
                  title="Today’s events"
                  color={workspaceColor(t, "calendar")}
                  caption={
                    data.events.isError || data.calendars.isError
                      ? "Partial"
                      : events.length > 3 && schedule.length === 3
                        ? `3 of ${events.length}`
                        : undefined
                  }
                  rows={data.events.data || noCalendars ? schedule : []}
                  empty={
                    calendarUnknown
                      ? "Calendar is unavailable. Tap Refresh to try again."
                      : data.events.isPending
                        ? "Loading today’s events…"
                        : data.events.data?.some(
                              (event) =>
                                event.status !== "cancelled" &&
                                eventOccursOnDay(event, today, timezone),
                            )
                          ? "Nothing else scheduled today."
                          : "Nothing scheduled today."
                  }
                />
              ),
              mail: (
                <BriefSection
                  title="Mail"
                  color={workspaceColor(t, "mail")}
                  caption={data.mail.isError ? "Partial" : "Unread inbox"}
                  rows={data.mail.data ? mail : []}
                  empty={
                    mailUnknown
                      ? "Mail is unavailable. Tap Refresh to try again."
                      : data.mail.isPending
                        ? "Loading mail that needs you…"
                        : "No unread inbox messages."
                  }
                />
              ),
              tasks: (
                <BriefCard
                  title="Tasks & reminders"
                  moreCount={Math.max(0, tasks.length - 3)}
                  details={
                    tasks.length > 3 ? <View>{tasks.slice(3).map(checklistItem)}</View> : undefined
                  }
                  footer={
                    data.tasks.data?.nextCursor ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          router.push({
                            pathname: "/task-browser",
                            params: { view: "today", status: "open" },
                          })
                        }
                      >
                        <Text style={{ color: t.secondary }}>All tasks for today</Text>
                      </Pressable>
                    ) : undefined
                  }
                >
                  {tasks.length ? (
                    tasks.slice(0, 3).map(checklistItem)
                  ) : (
                    <BriefText
                      text={
                        data.tasks.isError
                          ? "Tasks unavailable."
                          : data.tasks.isPending
                            ? "Loading tasks…"
                            : "No tasks due today."
                      }
                    />
                  )}
                </BriefCard>
              ),
              review: (
                <BriefSection
                  title="Handled for you"
                  color={workspaceColor(t, "finances")}
                  caption="Finance · today"
                  rows={handled}
                  footer={<WeeklyCheckIn />}
                  empty={
                    data.activity.isError
                      ? "Activity is unavailable."
                      : data.activity.isPending
                        ? "Loading confirmed activity…"
                        : data.activity.data?.nextCursor
                          ? "No confirmed actions in recent activity. Open Finance activity for more."
                          : "No confirmed agent actions today."
                  }
                />
              ),
              money: <TodaySpending data={data} timezone={timezone} />,
              upcomingMoney: (
                <BriefSection
                  title="Coming up"
                  color={workspaceColor(t, "finances")}
                  caption={
                    data.upcoming.isError
                      ? "Refresh needed"
                      : upcomingUnavailable
                        ? "Confirmed · next 7 days"
                        : "Next 7 days"
                  }
                  rows={upcomingMoney}
                  empty={
                    upcomingUnavailable
                      ? "Some upcoming payments are unavailable."
                      : data.upcoming.isPending
                        ? "Loading expected payments…"
                        : "No expected payments in the next 7 days."
                  }
                />
              ),
              weather: (
                <View style={{ borderRadius: 16, overflow: "hidden" }}>
                  {atmosphere.weather && atmosphere.sky.source === "weather" && (
                    <TodayHeroBackdrop />
                  )}
                  <BriefCard
                    title="Weather"
                    headerColor={
                      atmosphere.sky.source === "weather" ? atmosphere.sky.ink : t.secondary
                    }
                  >
                    {atmosphere.weather && atmosphere.sky.source === "weather" ? (
                      <View
                        style={{
                          overflow: "hidden",
                          paddingVertical: spacing.sm,
                          flexDirection: "row",
                          flexWrap: "wrap",
                          alignItems: "center",
                          gap: spacing.md,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 48,
                            fontWeight: "500",
                            letterSpacing: -2,
                            color: atmosphere.sky.ink,
                          }}
                        >
                          {Math.round(atmosphere.weather.temperatureF)}°F
                        </Text>
                        <View style={{ flexGrow: 1, flexShrink: 1, gap: 2 }}>
                          <Text
                            style={{ fontSize: 16, fontWeight: "600", color: atmosphere.sky.ink }}
                          >
                            {atmosphere.weather.location.shortLabel}
                          </Text>
                          <Text style={{ fontSize: 14, color: atmosphere.sky.ink }}>
                            {atmosphere.weather.condition}
                          </Text>
                        </View>
                        <Text style={{ width: "100%", fontSize: 14, color: atmosphere.sky.ink }}>
                          Wear ·{" "}
                          {clothingSuggestion(
                            atmosphere.weather.temperatureF,
                            atmosphere.weather.condition,
                          )}
                        </Text>
                      </View>
                    ) : (
                      <BriefText text="Local weather is unavailable." />
                    )}
                  </BriefCard>
                </View>
              ),
              goals: (
                <GoalProgressCard
                  goals={data.goals?.data?.filter((goal) => goal.status === "active") ?? []}
                  empty={
                    data.goals?.isError
                      ? "Goals unavailable."
                      : data.goals?.isPending
                        ? "Loading goals…"
                        : "No active goals."
                  }
                />
              ),
              time: (
                <BriefCard title="Available time">
                  {data.brief?.data ? (
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "baseline",
                        gap: spacing.sm,
                        flexWrap: "wrap",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 30,
                          fontWeight: "600",
                          color: t.ink,
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {data.brief.data.capacity.availableMinutes}
                      </Text>
                      <Text style={{ color: t.secondary }}>min available today</Text>
                    </View>
                  ) : (
                    <BriefText
                      text={
                        data.brief?.isPending
                          ? "Loading availability…"
                          : "Calendar availability unavailable."
                      }
                    />
                  )}
                </BriefCard>
              ),
              note: (
                <View style={{ padding: spacing.lg, gap: spacing.sm }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      marginRight: 40,
                      minHeight: 24,
                    }}
                  >
                    <Text accessibilityRole="header" style={{ fontSize: 12, color: t.secondary }}>
                      Manager note
                    </Text>
                  </View>
                  <BriefText
                    prominent
                    text={data.board?.data?.composition.summaries.note ?? "No note yet today."}
                  />
                </View>
              ),
            }}
          </TodayCards>
        </View>
      </View>
      {conversation && (
        <MailReader
          thread={conversation}
          close={() => {
            setConversation(null);
          }}
        />
      )}
    </Screen>
  );
}
