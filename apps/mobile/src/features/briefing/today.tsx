import {
  TODAY_GLANCE_CHECKLIST_LIMIT,
  TODAY_GLANCE_NEEDS_YOU_LIMIT,
  type TodayGlance,
  type TodayGlanceChecklistItem,
  type TodayGlanceItem,
  type TodayGlanceSource,
  todayGlanceVerdictLine,
} from "@personal-os/domain";
import { router, Stack } from "expo-router";
import {
  type PropsWithChildren,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { Platform, Pressable, Text, View } from "react-native";
import { Icon, type IconName } from "../../components/icons";
import { RecordRow } from "../../components/record-row";
import { Screen } from "../../components/screen";
import {
  useWorkspaceHeaderInset,
  WorkspaceHeroVisibility,
} from "../../components/workspace-header-inset";
import { radius, spacing, useTheme, workspaceColor } from "../../theme";
import { useAuth } from "../auth/context";
import { CompletionRow, DailyChecklist } from "./daily-checklist";
import {
  distinctChecklist,
  glanceClock,
  openGlancePath,
  setupRoute,
  stillSyncingLine,
  useTodayData,
  workspaceName,
} from "./live-data";
import { TodayRitualCard } from "./ritual-card";
import { useTodaySky } from "./sky-context";
import { TodayHeroBackdrop } from "./today-hero";

type Data = ReturnType<typeof useTodayData>;

const workspaceIcon: Record<TodayGlanceItem["workspace"], IconName> = {
  tasks: "tasks",
  calendar: "calendar",
  mail: "mail",
  finances: "finances",
};

const time = (at: string, timeZone: string) =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(
    new Date(at),
  );

function Section({ title, children }: PropsWithChildren<{ title: string }>) {
  const t = useTheme();
  return (
    <View style={{ gap: spacing.xs }}>
      <Text accessibilityRole="header" style={{ color: t.secondary, fontSize: 13 }}>
        {title}
      </Text>
      <View style={{ backgroundColor: t.surface, borderRadius: radius.panel, overflow: "hidden" }}>
        {children}
      </View>
    </View>
  );
}

/** One briefing line: title, one line of context, the workspace mark, one tap to the record. */
function Row({
  icon,
  color,
  title,
  context,
  reason,
  onPress,
  check,
}: {
  icon: IconName;
  color: string;
  title: string;
  context?: string | null;
  reason?: string | null;
  onPress: () => void;
  check?: ReactNode;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.xs,
        gap: spacing.sm,
      }}
    >
      {check}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[title, context].filter(Boolean).join(", ")}
        {...(reason ? { accessibilityHint: reason } : {})}
        onPress={onPress}
        style={{ flex: 1, minWidth: 0 }}
      >
        <RecordRow
          compact
          interactive={false}
          title={title}
          subtitle={[context, reason].filter(Boolean).join("\n") || undefined}
          subtitleLines={reason ? 2 : 1}
          leading={<Icon name={icon} color={color} size={16} />}
        />
      </Pressable>
    </View>
  );
}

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
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={8}
      style={{ width: 32, height: 44, alignItems: "center", justifyContent: "center" }}
    >
      <View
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
      </View>
    </Pressable>
  );
}

function NeedsYou({ glance, data }: { glance: TodayGlance; data: Data }) {
  const t = useTheme();
  // The server orders rows; agent-only decision rows live in their own stack.
  const rows = glance.needsYou
    .filter((item) => item.kind !== "decision")
    .slice(0, TODAY_GLANCE_NEEDS_YOU_LIMIT);
  if (!rows.length) return null;
  const more =
    glance.verdict.count -
    glance.needsYou.length -
    distinctChecklist(glance).filter((row) => !row.done).length;
  return (
    <Section title="Needs you">
      {rows.map((item) => {
        const row = (check?: () => void) => (
          <Row
            key={item.id}
            icon={workspaceIcon[item.workspace]}
            color={workspaceColor(t, item.workspace)}
            title={item.title}
            context={item.context}
            reason={glance.agentConnected ? item.reason : null}
            onPress={() => openGlancePath(item.path)}
            check={
              check ? (
                <CheckButton
                  label={`Complete ${item.title}`}
                  checked={false}
                  disabled={data.pending}
                  onPress={check}
                />
              ) : undefined
            }
          />
        );
        return item.action === "complete" ? (
          <CompletionRow key={item.id} complete={() => data.complete(item)}>
            {row}
          </CompletionRow>
        ) : (
          row()
        );
      })}
      {more > 0 && (
        <Text style={{ color: t.secondary, fontSize: 13, padding: spacing.md, paddingTop: 0 }}>
          {more} more in your workspaces
        </Text>
      )}
    </Section>
  );
}

/** Agent-only: the single yes/no decision stack, one card at a time. */
function DecisionStack({ glance, data }: { glance: TodayGlance; data: Data }) {
  const t = useTheme();
  const decisions = glance.needsYou.filter((item) => item.action === "yes_no");
  const top = decisions[0];
  if (!glance.agentConnected || !top) return null;
  return (
    <Section title={decisions.length > 1 ? `Decide · 1 of ${decisions.length}` : "Decide"}>
      <View style={{ padding: spacing.md, gap: spacing.sm }}>
        <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{top.title}</Text>
        {!!top.context && <Text style={{ color: t.ink }}>{top.context}</Text>}
        {!!top.reason && <Text style={{ color: t.secondary }}>{top.reason}</Text>}
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          {(["accept", "decline"] as const).map((side) => (
            <Pressable
              key={side}
              accessibilityRole="button"
              accessibilityLabel={`${side === "accept" ? "Yes" : "No"}: ${top.title}`}
              disabled={data.deciding}
              onPress={() => void data.decide(top, side)}
              style={{
                minHeight: 44,
                paddingHorizontal: spacing.lg,
                justifyContent: "center",
                borderRadius: 99,
                backgroundColor: side === "accept" ? t.ink : t.canvas,
              }}
            >
              <Text style={{ color: side === "accept" ? t.canvas : t.ink, fontWeight: "600" }}>
                {side === "accept" ? "Yes" : "No"}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
    </Section>
  );
}

/** The Tasks daily checklist, minus any record already shown under Needs you. */
function Checklist({ items, data }: { items: TodayGlanceChecklistItem[]; data: Data }) {
  const t = useTheme();
  const open = items.filter((item) => !item.done).slice(0, TODAY_GLANCE_CHECKLIST_LIMIT);
  const done = items.filter((item) => item.done);
  for (const item of data.doneToday ?? []) {
    if (
      !items.some((row) => row.recordId === item.recordId) &&
      !data.glance?.needsYou.some((row) => row.recordId === item.recordId)
    )
      done.push(item);
  }
  if (!open.length && !done.length) return null;
  const covered = data.glance?.sources.some(
    (source) => source.workspace === "tasks" && source.coverage === "covered",
  );
  return (
    <Section title="Daily checklist">
      <DailyChecklist
        open={open}
        done={done}
        cleared={
          !!covered &&
          !data.staleGlance &&
          !data.glance?.needsYou.some((row) => row.action === "complete")
        }
        complete={data.toggleChecklist}
        renderRow={(item, check) => (
          <Row
            key={item.id}
            icon={item.kind === "reminder" ? "notification" : "tasks"}
            color={workspaceColor(t, "tasks")}
            title={item.title}
            context={item.late ? "Late" : null}
            onPress={() => openGlancePath(item.path)}
            check={
              <CheckButton
                label={`${item.done ? "Reopen" : "Complete"} ${item.title}`}
                checked={item.done}
                disabled={data.pending}
                onPress={check}
              />
            }
          />
        )}
      />
    </Section>
  );
}

/** Only the next event, with its leave-by time (or start time without one). No timeline. */
function ComingUp({ glance }: { glance: TodayGlance }) {
  const t = useTheme();
  const event = glance.nextEvent;
  const money = glance.money;
  if (!event && !money) return null;
  return (
    <Section title="Coming up">
      {event && (
        <Row
          icon="calendar"
          color={workspaceColor(t, "calendar")}
          title={event.title || "Untitled event"}
          context={[
            event.leaveBy
              ? `Leave by ${time(event.leaveBy, glance.timeZone)}`
              : `Starts ${time(event.startsAt, glance.timeZone)}`,
            event.location,
          ]
            .filter(Boolean)
            .join(" · ")}
          onPress={() => openGlancePath(event.path)}
        />
      )}
      {money && (
        <Row
          icon="finances"
          color={workspaceColor(t, "finances")}
          title={money.text}
          onPress={() => openGlancePath(money.path)}
        />
      )}
    </Section>
  );
}

/** What a source's coverage line says, and the one repair it offers. */
function sourceStatus(source: TodayGlanceSource, timeZone: string) {
  switch (source.coverage) {
    case "covered":
      return {
        status: source.checkedAt ? `Checked ${glanceClock(source.checkedAt, timeZone)}` : "Checked",
      };
    case "stale":
      return { status: stillSyncingLine(source, timeZone), action: "Retry" };
    case "failed":
      return { status: "Couldn’t check", action: "Retry" };
    case "not_connected":
      return { status: "Not connected", action: `Add ${workspaceName[source.workspace]}` };
    case "no_access":
      return { status: "No access" };
  }
}

/** Every source says when it was checked; unconnected and lagging sources offer their repair. */
function Coverage({ glance, data }: { glance: TodayGlance; data: Data }) {
  const t = useTheme();
  if (!glance.sources.length) return null;
  return (
    <View accessibilityLabel="Coverage" style={{ gap: 0 }}>
      {glance.sources.map((source) => {
        const name = workspaceName[source.workspace];
        const { status, action } = sourceStatus(source, glance.timeZone);
        const line = `${name} · ${[status, action].filter(Boolean).join(" · ")}`;
        const text = (
          <Text key="line" style={{ color: t.secondary, fontSize: 12 }}>
            {line}
          </Text>
        );
        if (!action)
          return (
            <View key={source.workspace} style={{ minHeight: 28, justifyContent: "center" }}>
              {text}
            </View>
          );
        const run =
          source.coverage === "not_connected"
            ? () => router.push(setupRoute[source.workspace])
            : () => void data.retrySource(source.workspace);
        // VoiceOver reads the full line first; the repair is the hint, not the whole label.
        return (
          <Pressable
            key={source.workspace}
            accessibilityRole="button"
            accessibilityLabel={`${name}, ${status.replaceAll(" · ", ", ")}`}
            accessibilityHint={action}
            onPress={run}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            {text}
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Today on iPhone: a verdict-first briefing read from the shared glance. Verdict, needs you,
 * the Tasks daily checklist, the next event, handled for you, a resting ritual card and honest
 * per-source coverage. Today owns no records; every row opens or writes its workspace record.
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
  const data = useTodayData();
  const glance = data.glance;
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
  const verdict =
    glance && data.staleGlance && glance.verdict.kind === "clear"
      ? "Today needs a refresh"
      : glance
        ? todayGlanceVerdictLine(glance.verdict, glance.timeZone, new Date())
        : data.loadFailed
          ? "Today couldn’t load"
          : "Checking your day…";
  return (
    <Screen
      chrome
      edgeToEdge
      fadingScrollbar
      onRefresh={data.pull}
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
                timeZone: glance?.timeZone ?? timezone,
                weekday: "long",
                month: "long",
                day: "numeric",
              }).format(new Date())}
            </Text>
          )}
          {/* A due ritual rests directly above the verdict line (today.md layout), below the
              date. It does not depend on the glance, so it still shows when the glance could
              not load, and it renders nothing when no ritual is due. */}
          <TodayRitualCard style={{ marginVertical: spacing.sm }} />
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
            {verdict}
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
            gap: spacing.lg,
          }}
        >
          {data.loadFailed && !glance && (
            <View style={{ gap: spacing.sm, alignItems: "flex-start" }}>
              <Text style={{ color: t.secondary }}>
                nohmi couldn’t check your workspaces, so this is not an all-clear.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void data.retryLoad()}
                style={{ minHeight: 44, justifyContent: "center" }}
              >
                <Text style={{ color: t.ink, fontWeight: "600" }}>Try again</Text>
              </Pressable>
            </View>
          )}
          {glance && (
            <>
              <DecisionStack glance={glance} data={data} />
              <NeedsYou glance={glance} data={data} />
              <Checklist items={distinctChecklist(glance)} data={data} />
              <ComingUp glance={glance} />
              {glance.handledCount > 0 && (
                <Text style={{ color: t.secondary, fontSize: 13 }}>
                  Handled for you · {glance.handledCount} today
                </Text>
              )}
              <Coverage glance={glance} data={data} />
            </>
          )}
        </View>
      </View>
    </Screen>
  );
}
