import { defaultNotificationPreferences, type NotificationStatus } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { PanResponder, Text, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from "react-native-svg";
import { actionToast } from "../../components/action-toast";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { Icon } from "../../components/icons";
import { pictureWidth } from "../../components/picture";
import { plainReason } from "../../lib/plain-reason";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { useMorningBriefing, useMorningBriefingChange } from "../briefing/setup-data";
import { skyStops } from "../calendar/day-sky";
import { moveEdge } from "../calendar/your-day";
import { PageRow, RowGroup } from "../tasks/page-parts";
import { useSettingsResource, useUserSettings } from "./data";

/** The sky runs from before the earliest briefing to the end of the day. */
export const daySpan = { from: 4 * 60, to: 24 * 60 };
const step = 15;
const height = 168;
const ground = 122;
/** How far in from the edges of the picture a handle may stand, so it is never cut off. */
const inset = 24;
type Day = { briefing: number; start: number; end: number; quiet: number };
type Handle = keyof Day;

/** The day after one handle moves: on the quarter hour, in order, and on the picture. */
export function moveDay(day: Day, handle: Handle, minute: number): Day {
  const near = Math.round(minute / step) * step;
  if (handle === "briefing") return { ...day, briefing: Math.max(5 * 60, Math.min(12 * 60, near)) };
  if (handle === "quiet")
    return { ...day, quiet: Math.max(17 * 60, Math.min(daySpan.to - step, near)) };
  const kept = Math.max(daySpan.from + 60, Math.min(daySpan.to - 60, near));
  return { ...day, ...moveEdge(day, handle, kept) };
}

export function clockTime(minute: number) {
  const at = new Date();
  at.setHours(0, minute, 0, 0);
  return at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

const share = (minute: number) =>
  Math.max(0, Math.min(1, (minute - daySpan.from) / (daySpan.to - daySpan.from)));
/** The path the sun and the moon stand on, low at both ends of the day. */
const arc = (minute: number) => 86 - 50 * Math.sin(share(minute) * Math.PI);

/**
 * The person's day on one line: the sun is the morning briefing, the block is work, the moon is when
 * alerts go quiet. Each one drags, and the rows under it change the same three things without a drag.
 */
export function DayCard() {
  const t = useTheme();
  const { state, session } = useAuth();
  const client = useQueryClient();
  const briefing = useMorningBriefing();
  const change = useMorningBriefingChange();
  const { user, save } = useUserSettings();
  const policy = useSettingsResource("notification-policy", (api) => api.getNotificationStatus());
  const [width, setWidth] = useState(pictureWidth);
  const [held, setHeld] = useState<Handle | null>(null);
  const global = policy.data?.preferences.find((row) => row.scope === "global");
  const rules = global?.preferences ?? defaultNotificationPreferences;
  const saved: Day = {
    briefing: briefing?.minute ?? 450,
    start: user?.workdayStartMinute ?? 540,
    end: user?.workdayEndMinute ?? 1020,
    quiet: rules.quietStartMinute,
  };
  /** What was dragged, shown until the saved value says the same. */
  const [draft, setDraft] = useState<Partial<Day>>({});
  const day = { ...saved, ...draft };
  const latest = useRef(day);
  latest.current = day;
  const settled = `${saved.briefing}:${saved.start}:${saved.end}:${saved.quiet}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a newly saved day replaces the draft
  useEffect(() => setDraft({}), [settled]);

  const quiets = !!policy.data && rules.quietMode === "window";
  const wakes = !!briefing?.enabled;
  const x = (minute: number) => inset + share(minute) * (width - inset * 2);
  const drawnX = (minute: number) => (x(minute) / width) * pictureWidth;

  async function saveQuiet(minute: number) {
    const epoch = session.epoch();
    const key = ["settings", state.user?.id, epoch, "notification-policy"];
    try {
      const next = await session.api().saveNotificationPreferences("global", {
        expectedRevision: global?.revision ?? null,
        preferences: { ...rules, quietStartMinute: minute },
      });
      // The next drag needs the new revision before a reread could bring it.
      client.setQueryData<NotificationStatus>(
        key,
        (status) =>
          status && {
            ...status,
            preferences: [...status.preferences.filter((row) => row.scope !== "global"), next],
          },
      );
    } catch (error) {
      if (session.epoch() !== epoch) return;
      setDraft({});
      actionToast("Quiet hours not saved").error(plainReason(error));
    }
    await client.invalidateQueries({ queryKey: key });
  }
  function drop(handle: Handle) {
    setHeld(null);
    const now = latest.current;
    if (now[handle] === saved[handle]) return setDraft({});
    if (handle === "briefing")
      change.mutate({ minute: now.briefing }, { onError: () => setDraft({}) });
    else if (handle === "quiet") void saveQuiet(now.quiet);
    else
      void save({ workdayStartMinute: now.start, workdayEndMinute: now.end }).then((result) => {
        if (!result.ok) setDraft({});
      });
  }
  const handle = (id: Handle, top: number, picture: ReactNode) => (
    <DragHandle
      id={id}
      left={x(day[id])}
      top={top}
      minute={day[id]}
      perPoint={(daySpan.to - daySpan.from) / (width - inset * 2)}
      onMove={(minute) => {
        setHeld(id);
        const next = moveDay(latest.current, id, minute);
        setDraft((current) => ({ ...current, [id]: next[id] }));
      }}
      onDrop={() => drop(id)}
    >
      {picture}
    </DragHandle>
  );
  const night = drawnX(day.quiet);
  // Quiet hours that end in the morning cover the start of the picture too.
  const dawn = rules.quietEndMinute < 12 * 60 ? drawnX(rules.quietEndMinute) : 0;
  const line = Array.from({ length: 41 }, (_, index) => {
    const minute = daySpan.from + ((daySpan.to - daySpan.from) * index) / 40;
    return `${index ? "L" : "M"}${drawnX(minute).toFixed(1)} ${arc(minute).toFixed(1)}`;
  }).join(" ");
  return (
    <RowGroup>
      <View
        testID="day-card"
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width || pictureWidth)}
        style={{ height, overflow: "hidden" }}
      >
        <View
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Svg
            width="100%"
            height={height}
            viewBox={`0 0 ${pictureWidth} ${height}`}
            preserveAspectRatio="none"
          >
            <Defs>
              <LinearGradient id="settings-day" x1="0" y1="0" x2="1" y2="0">
                {skyStops(daySpan.from, daySpan.to).map(({ offset, color }) => (
                  <Stop key={offset} offset={offset} stopColor={color} />
                ))}
              </LinearGradient>
            </Defs>
            <Rect width={pictureWidth} height={height} fill="url(#settings-day)" />
            <Path
              d={line}
              fill="none"
              stroke="#202024"
              strokeOpacity={0.3}
              strokeWidth={2}
              strokeDasharray="1 7"
              strokeLinecap="round"
            />
            {quiets && (
              <>
                <Rect width={dawn} height={height} fill="#0b1430" opacity={0.45} />
                <Rect
                  x={night}
                  width={Math.max(0, pictureWidth - night)}
                  height={height}
                  fill="#0b1430"
                  opacity={0.45}
                />
                {[0.35, 0.7].map((at, index) => (
                  <Circle
                    key={at}
                    cx={night + (pictureWidth - night) * at}
                    cy={22 + index * 16}
                    r={1.4}
                    fill="#ffffff"
                  />
                ))}
              </>
            )}
          </Svg>
          <View
            style={{
              position: "absolute",
              left: x(day.start),
              width: x(day.end) - x(day.start),
              top: ground,
              height: 34,
              borderRadius: 11,
              borderCurve: "continuous",
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: t.calendar,
            }}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              style={{ color: "#ffffff", fontSize: 13, fontWeight: "600" }}
            >
              {held === "start" || held === "end"
                ? `${clockTime(day.start)} to ${clockTime(day.end)}`
                : "Work"}
            </Text>
          </View>
        </View>
        {wakes &&
          handle(
            "briefing",
            arc(day.briefing),
            <Orb color="#ffb62e" word={held === "briefing" ? clockTime(day.briefing) : undefined}>
              <Icon name="today" size={20} color="#5c3500" />
            </Orb>,
          )}
        {quiets &&
          handle(
            "quiet",
            arc(day.quiet),
            <Orb color="#ffe9b0" word={held === "quiet" ? clockTime(day.quiet) : undefined}>
              <Icon name="moon" size={20} color="#31416e" />
            </Orb>,
          )}
        {handle("start", ground + 17, <Grip />)}
        {handle("end", ground + 17, <Grip />)}
      </View>
      <PageRow
        leading={<RowTile icon="today" color={rowTone.orange} />}
        title="Morning briefing"
        value={briefing && (briefing.enabled ? clockTime(day.briefing) : "Off")}
        action
        onPress={() => router.push("/settings/briefing")}
      />
      <PageRow
        leading={<RowTile icon="briefcase" color={t.calendar} />}
        title="Work"
        value={`${clockTime(day.start)} to ${clockTime(day.end)}`}
        action
        onPress={() => router.push("/settings/calendar/your-day")}
      />
      <PageRow
        leading={<RowTile icon="moon" color={rowTone.night} />}
        title="Quiet"
        value={
          policy.data &&
          (quiets ? `${clockTime(day.quiet)} to ${clockTime(rules.quietEndMinute)}` : "Off")
        }
        action
        onPress={() => router.push("/settings/notifications/global")}
      />
    </RowGroup>
  );
}

function Orb({
  color,
  word,
  children,
}: {
  color: string;
  word?: string | undefined;
  children: ReactNode;
}) {
  return (
    <>
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 18,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: color,
          borderWidth: 3,
          borderColor: "rgba(255,255,255,0.75)",
        }}
      >
        {children}
      </View>
      {word && (
        <View
          style={{
            position: "absolute",
            top: 46,
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 9,
            backgroundColor: "#202024",
          }}
        >
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            style={{ color: "#ffffff", fontSize: 12, fontWeight: "600" }}
          >
            {word}
          </Text>
        </View>
      )}
    </>
  );
}
const Grip = () => (
  <View style={{ width: 4, height: 18, borderRadius: 2, backgroundColor: "#ffffff" }} />
);

/** One thing to drag. VoiceOver skips it: the row under the picture opens the same setting. */
function DragHandle({
  id,
  left,
  top,
  minute,
  perPoint,
  onMove,
  onDrop,
  children,
}: {
  id: Handle;
  left: number;
  top: number;
  minute: number;
  perPoint: number;
  onMove: (minute: number) => void;
  onDrop: () => void;
  children: ReactNode;
}) {
  const latest = useRef({ minute, perPoint, onMove, onDrop });
  latest.current = { minute, perPoint, onMove, onDrop };
  const from = useRef(minute);
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        from.current = latest.current.minute;
      },
      onPanResponderMove: (_, { dx }) =>
        latest.current.onMove(from.current + dx * latest.current.perPoint),
      onPanResponderRelease: () => latest.current.onDrop(),
      onPanResponderTerminate: () => latest.current.onDrop(),
    }),
  );
  // Work's two ends take less room sideways, so a short day still has both.
  const room = id === "start" || id === "end" ? 32 : 48;
  return (
    <View
      {...pan.panHandlers}
      testID={`day-${id}`}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        position: "absolute",
        left: left - room / 2 + (id === "start" ? 7 : id === "end" ? -7 : 0),
        top: top - 24,
        width: room,
        height: 48,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {children}
    </View>
  );
}
