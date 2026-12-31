import { useQuery } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { useRef, useState } from "react";
import { PanResponder, View } from "react-native";
import Svg, { G } from "react-native-svg";
import { editorDismissOptions } from "../../components/editor-header";
import { pictureWidth, Sky } from "../../components/picture";
import { picturePalette } from "../../components/picture-palette";
import { useTheme } from "../../theme";
import { useUserSettings } from "../settings/data";
import { PhonePage } from "../settings/phone-page";
import { CalendarTimePicker } from "./calendar-time-picker";
import { useCalendarScope } from "./data";
import { DaySkyPicture, roomAbove } from "./day-sky-picture";
import { minuteWord } from "./day-timeline";
import { CalendarPill, PageRow, PageTitle, Patch, RowButton, RowGroup } from "./phone-parts";

const sky = { from: 7 * 60, to: 23 * 60, height: 150 };
const step = 15;
const shortest = 60;

/** Work hours after one edge moves, kept in order, on the quarter hour and inside the day. */
export function moveEdge(
  hours: { start: number; end: number },
  edge: "start" | "end",
  minute: number,
) {
  const near = Math.round(minute / step) * step;
  return edge === "start"
    ? { ...hours, start: Math.max(0, Math.min(near, hours.end - shortest)) }
    : { ...hours, end: Math.min(24 * 60, Math.max(near, hours.start + shortest)) };
}

const wall = (minute: number) =>
  `${String(Math.floor(Math.min(minute, 1439) / 60)).padStart(2, "0")}:${String(Math.min(minute, 1439) % 60).padStart(2, "0")}`;
const minuteOf = (time: string) => {
  const [hour = Number.NaN, minute = Number.NaN] = time.split(":").map(Number);
  return hour * 60 + minute;
};
/** "7:00 AM" for a saved "07:00". */
const clock = (time: string) =>
  `${minuteWord(minuteOf(time))} ${minuteOf(time) < 720 ? "AM" : "PM"}`;

const ritualLooks = {
  morning: { icon: "today", color: "#a87400" },
  evening: { icon: "moon", color: "#31416e" },
} as const;

/** What a normal day looks like: work hours as a block on the sky, with edges to drag. */
export function YourDayScreen() {
  const t = useTheme();
  const { user, save, pending } = useUserSettings();
  const { api, owner } = useCalendarScope();
  const [hours, setHours] = useState({
    start: user?.workdayStartMinute ?? 540,
    end: user?.workdayEndMinute ?? 1020,
  });
  const [picking, setPicking] = useState(false);
  const [width, setWidth] = useState(pictureWidth);
  const rituals = useQuery({
    // The Rituals page's own read, so a check-in moved there is moved here too.
    queryKey: ["personal-rituals", owner, "definitions"],
    queryFn: () => api.listRituals(),
    enabled: !!owner,
    // The page is about work hours; the check-ins beside them are a bonus.
    meta: { scopedReadFeedback: true },
  });
  const checkIns = (["morning", "evening"] as const).flatMap((template) => {
    const ritual = rituals.data?.rituals.find((one) => one.template === template && one.enabled);
    return ritual ? [{ ...ritualLooks[template], ritual }] : [];
  });
  const x = (minute: number) =>
    Math.max(0, Math.min(1, (minute - sky.from) / (sky.to - sky.from))) * width;
  const row = ({ ritual, icon, color }: (typeof checkIns)[number]) => (
    <PageRow
      key={ritual.id}
      title={ritual.title}
      leading={<Patch icon={icon} color={color} />}
      value={clock(ritual.time)}
      action
      onPress={() => router.push("/settings/rituals")}
    />
  );
  return (
    <PhonePage
      footer={
        <>
          <RowButton label="Skip" accessibilityLabel="Skip" onPress={() => router.back()} />
          <CalendarPill
            label="Continue"
            disabled={pending}
            onPress={() =>
              void save(
                { workdayStartMinute: hours.start, workdayEndMinute: hours.end },
                "Your day is saved",
              ).then((result) => {
                if (result.ok) router.back();
              })
            }
          />
        </>
      }
    >
      <Stack.Screen
        options={{
          title: "Your day",
          ...editorDismissOptions({ label: "Close", onPress: () => router.back() }),
        }}
      />
      <PageTitle title="What does a normal day look like?" />
      <View
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        style={{ height: sky.height, borderRadius: 24, overflow: "hidden" }}
      >
        <Sky palette={picturePalette.calendar} />
        <View accessible={false} importantForAccessibility="no-hide-descendants">
          <Svg
            width="100%"
            height={sky.height}
            viewBox={`0 0 ${pictureWidth} ${sky.height}`}
            preserveAspectRatio="none"
          >
            {/* The card has no title, so it starts at the day itself. */}
            <G transform={`translate(0 ${-roomAbove})`}>
              <DaySkyPicture
                sky={{
                  ...sky,
                  now: 13 * 60,
                  free: [],
                  blocks: [{ ...hours, color: t.calendar, lane: 0, lanes: 1, finished: false }],
                }}
              />
            </G>
          </Svg>
        </View>
        {(["start", "end"] as const).map((edge) => (
          <Edge
            key={edge}
            left={x(hours[edge])}
            minute={hours[edge]}
            perPoint={(sky.to - sky.from) / width}
            onMove={(minute) => setHours((current) => moveEdge(current, edge, minute))}
          />
        ))}
      </View>
      <RowGroup>
        {checkIns.filter(({ ritual }) => ritual.template === "morning").map(row)}
        <PageRow
          title="Work"
          leading={<Patch icon="briefcase" color={t.calendar} />}
          value={`${minuteWord(hours.start)} to ${minuteWord(hours.end)}`}
          action
          onPress={() => setPicking(!picking)}
        />
        {picking && (
          <View>
            {(["start", "end"] as const).map((edge) => (
              <CalendarTimePicker
                key={edge}
                label={edge === "start" ? "Work starts" : "Work ends"}
                value={wall(hours[edge])}
                onChange={(time) => {
                  const minute = minuteOf(time);
                  if (Number.isFinite(minute))
                    setHours((current) => moveEdge(current, edge, minute));
                }}
              />
            ))}
          </View>
        )}
        {checkIns.filter(({ ritual }) => ritual.template === "evening").map(row)}
      </RowGroup>
    </PhonePage>
  );
}

/** One end of the work block. The Work row below changes the same time without dragging. */
function Edge({
  left,
  minute,
  perPoint,
  onMove,
}: {
  left: number;
  minute: number;
  perPoint: number;
  onMove: (minute: number) => void;
}) {
  const t = useTheme();
  const latest = useRef({ minute, perPoint, onMove });
  latest.current = { minute, perPoint, onMove };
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
    }),
  );
  return (
    <View
      {...pan.panHandlers}
      testID="day-edge"
      accessible={false}
      style={{
        position: "absolute",
        left: left - 22,
        top: 96,
        width: 44,
        bottom: 0,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View style={{ width: 4, height: 20, borderRadius: 2, backgroundColor: t.white }} />
    </View>
  );
}
