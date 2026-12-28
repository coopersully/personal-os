import type { Calendar, CalendarEvent, CalendarOccurrence, LocalDate } from "@personal-os/domain";
import { localDateAt, sameLocalDate } from "@personal-os/domain";
import { type ReactNode, useContext } from "react";
import { Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formSaveGap, useFormKeyboardOffset } from "../../components/forms/form-save";
import type { IconName } from "../../components/icons";
import { useTheme } from "../../theme";
import { useLooks } from "../appearance/data";
import { lookIcon } from "../appearance/record-icon";
import { PageRow, type PageRowProps, Patch, pageSide } from "../tasks/page-parts";
import { contrast } from "./day-sky";
import { useEventHold } from "./event-actions";
import { dayTitle, eventPlace, eventWhenLabel, formatClock, formatDay } from "./logic";
import { CalendarEventNavigation, type CalendarsById, eventColor } from "./ui";

export {
  PageRow,
  PageTitle,
  Patch,
  pageSide,
  RowButton,
  RowGroup,
} from "../tasks/page-parts";

/*
 * The pieces the iPhone Calendar pages are built from. The browser and the Mac keep the shared
 * rows and segments.
 */

/** Ink-gray patch for what isn't a calendar's own: a routine, a place, another app's copy. */
export const quietColor = "#55555c";

/** A calendar's color, deepened until a white glyph reads on it. */
export function solidColor(color: string) {
  let solid = color;
  while (/^#[0-9a-f]{6}$/i.test(solid) && contrast("#ffffff", solid) < 3)
    solid = `#${[1, 3, 5]
      .map((at) =>
        Math.floor(Number.parseInt(solid.slice(at, at + 2), 16) * 0.9)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;
  return solid;
}

/** "12:30", in a row that already says which day. */
export const clockWord = (instant: string, timeZone: string) =>
  formatClock(instant, timeZone).replace(/ [AP]M$/, "");
export const rangeWords = (span: { startsAt: string; endsAt: string }, timeZone: string) =>
  `${clockWord(span.startsAt, timeZone)} to ${clockWord(span.endsAt, timeZone)}`;

/** "Tomorrow", or "Thu, Dec 24" for any day without a name of its own. */
export function dayWord(day: LocalDate, today: LocalDate) {
  const name = dayTitle(day, today);
  return ["Today", "Tomorrow", "Yesterday"].includes(name) ? name : formatDay(day, "short");
}

/** "2:40 to 4:25 PM", naming both halves of the day only when they differ. */
export function spanLabel(span: { startsAt: string; endsAt: string }, timeZone: string) {
  const [start, end] = [formatClock(span.startsAt, timeZone), formatClock(span.endsAt, timeZone)];
  return `${start.slice(-2) === end.slice(-2) ? start.slice(0, -3) : start} to ${end}`;
}

/** "Tomorrow, 2:40 to 4:25 PM", or the full dates of an event that spans days. */
export function whenWords(
  event: Pick<CalendarEvent, "startsAt" | "endsAt" | "allDay">,
  timeZone: string,
  now: Date,
) {
  const day = localDateAt(new Date(event.startsAt), timeZone);
  const last = localDateAt(new Date(Date.parse(event.endsAt) - 1), timeZone);
  if (event.allDay || !sameLocalDate(day, last))
    return eventWhenLabel(event as CalendarEvent, timeZone);
  return `${dayWord(day, localDateAt(now, timeZone))}, ${spanLabel(event, timeZone)}`;
}

/** "11:30, 2:00 and 5:00". */
export const listWords = (words: readonly string[]) =>
  words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;

/** The icon an event's own name brings to mind, or its calendar's. */
export function useEventIcon() {
  const looks = useLooks();
  return (event: CalendarEvent, calendar: Calendar | undefined): IconName =>
    lookIcon(
      { icon: null, color: null, description: null },
      event.title,
      event.attendees?.length
        ? "people"
        : calendarIcon(calendar, looks("calendar", event.calendarId)),
    );
}
export const calendarIcon = (
  calendar: Pick<Calendar, "name"> | undefined,
  look: Parameters<typeof lookIcon>[0],
) => lookIcon(look, calendar?.name ?? "", "calendar");

/** One event: its icon on its calendar's color, its name and one quiet line. */
export function EventLine({
  event,
  detail,
  calendars,
  color = solidColor(eventColor(event, calendars)),
  ...row
}: {
  event: CalendarEvent;
  detail: string;
  calendars: CalendarsById;
  color?: string;
} & Pick<PageRowProps, "trailing">) {
  const open = useContext(CalendarEventNavigation);
  const icon = useEventIcon()(event, calendars.get(event.calendarId));
  return (
    <PageRow
      title={event.title}
      detail={detail}
      leading={<Patch icon={icon} color={color} />}
      onPress={() => open(event)}
      hold={useEventHold(event)}
      {...row}
    />
  );
}

export type TodayGroup = { key: string; items: CalendarOccurrence[] };

/** Rows of today, with something that repeats through the day folded into one of them. */
export function foldRoutines(items: readonly CalendarOccurrence[]): TodayGroup[] {
  const groups = new Map<string, TodayGroup>();
  for (const item of items) {
    const key = item.repeating
      ? `${item.event.calendarId}-${item.event.title.trim().toLowerCase()}`
      : `${item.event.id}-${item.startsAt}`;
    const group = groups.get(key) ?? { key, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** What one event says under its name: "12:30 to 1:15 · Olmsted". */
export const eventDetail = (
  item: Pick<CalendarOccurrence, "event" | "startsAt" | "endsAt">,
  timeZone: string,
) =>
  [
    item.event.allDay ? "All day" : rangeWords(item, timeZone),
    item.event.status === "tentative" ? "Tentative" : null,
    eventPlace(item.event),
  ]
    .filter(Boolean)
    .join(" · ");

/** The switch between Calendar's views. */
export function ViewSegments<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        minHeight: 40,
        padding: 3,
        borderRadius: 20,
        backgroundColor: t.surface,
      }}
    >
      {options.map((option) => {
        const selected = option === value;
        return (
          <Pressable
            key={option}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(option)}
            hitSlop={{ top: 5, bottom: 5 }}
            style={{
              flex: 1,
              minHeight: 34,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 17,
              backgroundColor: selected ? t.canvas : "transparent",
            }}
          >
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.4}
              style={{ color: t.ink, fontSize: 15, fontWeight: selected ? "600" : "400" }}
            >
              {option}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A section's name with an optional quiet fact across from it. */
export function SheetHeading({ title, fact }: { title: string; fact?: string | undefined }) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "baseline",
        justifyContent: "space-between",
        columnGap: 12,
        marginTop: 6,
      }}
    >
      <Text accessibilityRole="header" style={{ color: t.ink, fontSize: 20, fontWeight: "700" }}>
        {title}
      </Text>
      {!!fact && <Text style={{ color: t.secondary, fontSize: 15 }}>{fact}</Text>}
    </View>
  );
}

/** Quiet words on the page. */
export function Quiet({ words }: { words: string }) {
  return <Text style={{ color: useTheme().secondary, fontSize: 15 }}>{words}</Text>;
}

/** The page's one filled button, in Calendar's blue. */
export function CalendarPill({
  label,
  disabled = false,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 52,
        paddingHorizontal: 24,
        borderRadius: 26,
        justifyContent: "center",
        backgroundColor: t.calendar,
        opacity: disabled ? 0.4 : pressed ? 0.8 : 1,
      })}
    >
      <Text maxFontSizeMultiplier={1.4} style={{ color: t.white, fontSize: 17, fontWeight: "600" }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Holds the page's buttons at the bottom right, above the keyboard while it is open. */
export function BottomRight({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const keyboard = useFormKeyboardOffset();
  return (
    <View
      pointerEvents="box-none"
      style={{
        position: "absolute",
        right: pageSide,
        bottom: keyboard ? keyboard + formSaveGap : Math.max(insets.bottom, 18),
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
      }}
    >
      {children}
    </View>
  );
}
