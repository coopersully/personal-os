import type { ReactNode } from "react";
import { type DimensionValue, Text, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { Icon, type IconName } from "../../components/icons";
import { spacing, tabular, useTheme, withAlpha } from "../../theme";
import type { DecisionWorkspace } from "./decision-card";
import { dayParts, rulerFor } from "./decision-picture-logic";

/*
 * The small drawings on decision cards (docs/design/system.md, "Decisions"). Each one shows the
 * thing being decided from real data, on the same white strip, so a card can be read at a glance.
 * They never say anything the record doesn't; what isn't known is left out.
 */

const pictureHeight = 88;
/** The drawings are sized to their strip, so their words grow only a little with the text size. */
const scale = { maxFontSizeMultiplier: 1.25 };

/** The strip every drawing sits on: paper on a light card, a lighter gray on a dark one. */
export function PictureStrip({ children, pad = 14 }: { children: ReactNode; pad?: number }) {
  const t = useTheme();
  return (
    <View
      style={{
        minHeight: pictureHeight,
        borderRadius: 18,
        borderCurve: "continuous",
        overflow: "hidden",
        justifyContent: "center",
        paddingHorizontal: pad,
        paddingVertical: spacing.sm,
        backgroundColor: stripColor(t),
      }}
    >
      {children}
    </View>
  );
}
const stripColor = (t: ReturnType<typeof useTheme>) =>
  t.dark ? withAlpha(t.white, 0.09) : t.canvas;

/** The thing itself: its mark, its name, one line about it and its amount. */
export function ThingPicture({
  icon,
  workspace,
  leading,
  title,
  sub,
  value,
}: {
  icon?: IconName;
  workspace?: DecisionWorkspace | undefined;
  /** Its own picture, such as a person's photo, in place of the icon. */
  leading?: ReactNode;
  title: string;
  sub?: string | null | undefined;
  value?: string | undefined;
}) {
  const t = useTheme();
  const tint = workspace ? t[workspace] : t.ink;
  return (
    <PictureStrip>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        {leading ??
          (icon && (
            <View
              style={{
                width: 42,
                height: 42,
                borderRadius: 13,
                borderCurve: "continuous",
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: withAlpha(tint, t.dark ? 0.3 : 0.12),
              }}
            >
              <Icon name={icon} color={t.dark ? t.ink : tint} size={21} />
            </View>
          ))}
        <View style={{ flex: 1, gap: 1 }}>
          <Text
            {...scale}
            numberOfLines={sub ? 1 : 2}
            style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}
          >
            {title}
          </Text>
          {!!sub && (
            <Text {...scale} numberOfLines={2} style={{ color: t.secondary, fontSize: 13 }}>
              {sub}
            </Text>
          )}
        </View>
        {!!value && (
          <Text {...scale} style={{ ...tabular, color: t.ink, fontSize: 20, fontWeight: "700" }}>
            {value}
          </Text>
        )}
      </View>
    </PictureStrip>
  );
}

/** A leaf from the calendar: the weekday over the day of the month. */
function DayLeaf({ at, timeZone, color }: { at: string; timeZone: string; color: string }) {
  const t = useTheme();
  const { weekday, day } = dayParts(at, timeZone);
  return (
    <View
      style={{
        width: 48,
        borderRadius: 13,
        borderCurve: "continuous",
        overflow: "hidden",
        alignItems: "center",
        backgroundColor: withAlpha(color, t.dark ? 0.3 : 0.12),
      }}
    >
      <Text
        {...scale}
        style={{
          alignSelf: "stretch",
          textAlign: "center",
          paddingVertical: 2,
          color: t.white,
          backgroundColor: color,
          fontSize: 11,
          fontWeight: "700",
        }}
      >
        {weekday}
      </Text>
      <Text
        {...scale}
        style={{ ...tabular, color: t.ink, fontSize: 21, fontWeight: "700", paddingVertical: 3 }}
      >
        {day}
      </Text>
    </View>
  );
}

/** A day something is due, with the thing itself. */
export function DayPicture({
  at,
  timeZone,
  workspace,
  title,
  sub,
}: {
  at: string;
  timeZone: string;
  workspace: DecisionWorkspace;
  title: string;
  sub?: string | undefined;
}) {
  const color = useTheme()[workspace];
  return (
    <ThingPicture
      leading={<DayLeaf at={at} timeZone={timeZone} color={color} />}
      title={title}
      sub={sub}
    />
  );
}

/** How full something is, for a question about room. */
export function RoomPicture({
  title,
  used,
  sub,
}: {
  title: string;
  /** From 0 to 1. */
  used: number;
  sub: string;
}) {
  const t = useTheme();
  return (
    <PictureStrip>
      <View style={{ gap: 9 }}>
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          <Text
            {...scale}
            numberOfLines={1}
            style={{ flex: 1, color: t.ink, fontSize: 15, fontWeight: "600" }}
          >
            {title}
          </Text>
          <Text {...scale} style={{ ...tabular, color: t.secondary, fontSize: 14 }}>
            {sub}
          </Text>
        </View>
        <View
          style={{
            height: 14,
            borderRadius: 7,
            overflow: "hidden",
            backgroundColor: withAlpha(t.ink, 0.1),
          }}
        >
          <View
            style={{
              width: `${Math.min(1, Math.max(0.02, used)) * 100}%`,
              height: 14,
              borderRadius: 7,
              backgroundColor: t.ink,
            }}
          />
        </View>
      </View>
    </PictureStrip>
  );
}

/** When something would happen: its day, and the time beside it. */
export function WhenPicture({
  at,
  endsAt,
  timeZone,
  workspace,
  title,
}: {
  at: string;
  endsAt?: string | null | undefined;
  timeZone: string;
  workspace: DecisionWorkspace;
  title: string;
}) {
  const color = useTheme()[workspace];
  const start = dayParts(at, timeZone).time;
  return (
    <ThingPicture
      leading={<DayLeaf at={at} timeZone={timeZone} color={color} />}
      title={endsAt ? `${start} to ${dayParts(endsAt, timeZone).time}` : start}
      sub={title}
    />
  );
}

function Moment({
  at,
  timeZone,
  color,
  quiet = false,
}: {
  at: string;
  timeZone: string;
  color: string;
  quiet?: boolean;
}) {
  const t = useTheme();
  const { weekday, day, time } = dayParts(at, timeZone);
  return (
    <View
      style={{
        flex: 1,
        borderRadius: 13,
        borderCurve: "continuous",
        paddingHorizontal: spacing.sm,
        paddingVertical: 10,
        alignItems: "center",
        backgroundColor: quiet ? "transparent" : withAlpha(color, t.dark ? 0.32 : 0.13),
        ...(quiet && { borderWidth: 1.5, borderStyle: "dashed", borderColor: t.line }),
      }}
    >
      <Text {...scale} style={{ color: t.secondary, fontSize: 13 }}>{`${weekday} ${day}`}</Text>
      <Text
        {...scale}
        style={{
          ...tabular,
          color: quiet ? t.secondary : t.ink,
          fontSize: 17,
          fontWeight: "700",
        }}
      >
        {time}
      </Text>
    </View>
  );
}

/**
 * A time that would change. On the same day it is a stretch of that day, with the old time in
 * dashes and the new one filled in; across days it is one moment beside the other.
 */
export function MovePicture({
  from,
  to,
  endsAt,
  timeZone,
  workspace,
}: {
  from: string;
  to: string;
  endsAt?: string | null | undefined;
  timeZone: string;
  workspace: DecisionWorkspace;
}) {
  const t = useTheme();
  const color = t[workspace];
  const ruler = rulerFor({ from, to, endsAt, timeZone });
  if (!ruler)
    return (
      <PictureStrip>
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
          <Moment at={from} timeZone={timeZone} color={color} quiet />
          <Chevron color={t.secondary} />
          <Moment at={to} timeZone={timeZone} color={color} />
        </View>
      </PictureStrip>
    );
  const percent = (part: number): DimensionValue => `${part * 100}%`;
  return (
    <PictureStrip>
      <View style={{ height: 66 }}>
        {ruler.hours.map((hour) => (
          <View
            key={hour.at}
            style={{ position: "absolute", left: percent(hour.at), top: 0, bottom: 0, width: 1 }}
          >
            <View style={{ width: 1, height: 46, backgroundColor: t.line }} />
            <Text
              {...scale}
              numberOfLines={1}
              style={{
                ...tabular,
                position: "absolute",
                top: 49,
                left: -24,
                width: 48,
                textAlign: "center",
                color: t.secondary,
                fontSize: 12,
              }}
            >
              {hour.label}
            </Text>
          </View>
        ))}
        {(["from", "to"] as const).map((side) => (
          <View
            key={side}
            style={{
              position: "absolute",
              left: percent(ruler[side].at),
              width: percent(ruler[side].width),
              top: 6,
              height: 34,
              borderRadius: 10,
              borderCurve: "continuous",
              alignItems: "center",
              justifyContent: "center",
              ...(side === "to"
                ? { backgroundColor: color }
                : {
                    backgroundColor: stripColor(t),
                    borderWidth: 1.5,
                    borderStyle: "dashed",
                    borderColor: t.secondary,
                  }),
            }}
          >
            <Text
              {...scale}
              numberOfLines={1}
              style={{
                ...tabular,
                color: side === "to" ? t.white : t.secondary,
                fontSize: 13,
                fontWeight: "700",
              }}
            >
              {ruler[side].label}
            </Text>
          </View>
        ))}
      </View>
    </PictureStrip>
  );
}

/** Two things side by side, for whether they are one, or for an amount beside the usual one. */
export function PairPicture({
  items,
}: {
  items: readonly { key: string; title: string; sub?: string | undefined; color?: string }[];
}) {
  const t = useTheme();
  return (
    <PictureStrip pad={10}>
      <View style={{ flexDirection: "row", gap: spacing.sm }}>
        {items.map((item) => {
          const tint = item.color ?? t.ink;
          return (
            <View
              key={item.key}
              style={{
                flex: 1,
                minHeight: 66,
                justifyContent: "center",
                gap: 1,
                paddingHorizontal: 10,
                borderRadius: 13,
                borderCurve: "continuous",
                backgroundColor: withAlpha(tint, t.dark ? 0.28 : 0.09),
              }}
            >
              <Text
                {...scale}
                numberOfLines={2}
                style={{ ...tabular, color: t.ink, fontSize: 15, fontWeight: "600" }}
              >
                {item.title}
              </Text>
              {!!item.sub && (
                <Text {...scale} numberOfLines={1} style={{ color: t.secondary, fontSize: 12 }}>
                  {item.sub}
                </Text>
              )}
            </View>
          );
        })}
      </View>
    </PictureStrip>
  );
}

/** A reply as a sheet of paper: who it goes to, and how it starts. */
export function LetterPicture({
  leading,
  to,
  from,
  words,
}: {
  leading: ReactNode;
  /** Who a reply goes to, or `from` for mail that came in. */
  to?: string;
  from?: string;
  words: string;
}) {
  const t = useTheme();
  return (
    <PictureStrip>
      <View style={{ gap: 5 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
          {leading}
          <Text
            {...scale}
            numberOfLines={1}
            style={{ flex: 1, color: t.secondary, fontSize: 13, fontWeight: "600" }}
          >
            {from ?? `To ${to}`}
          </Text>
        </View>
        <Text {...scale} numberOfLines={2} style={{ color: t.ink, fontSize: 14, lineHeight: 19 }}>
          {words}
        </Text>
      </View>
    </PictureStrip>
  );
}

/** Mail going where a rule would send it. */
export function FilingPicture({
  who,
  where,
  icon,
}: {
  who: string;
  where: string;
  icon: IconName;
}) {
  const t = useTheme();
  const color = t.mail;
  const end = (name: IconName, words: string, filled: boolean) => (
    <View style={{ flex: 1, alignItems: "center", gap: 5 }}>
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 13,
          borderCurve: "continuous",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: filled ? color : withAlpha(color, t.dark ? 0.32 : 0.13),
        }}
      >
        <Icon name={name} color={filled || t.dark ? t.white : color} size={20} />
      </View>
      <Text
        {...scale}
        numberOfLines={1}
        style={{ color: t.ink, fontSize: 13, fontWeight: "600", textAlign: "center" }}
      >
        {words}
      </Text>
    </View>
  );
  return (
    <PictureStrip>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        {end("mail", who, false)}
        <Chevron color={t.secondary} />
        {end(icon, where, true)}
      </View>
    </PictureStrip>
  );
}

/** A habit's week: the days it was done, and the one being offered. */
export function WeekPicture({
  days,
}: {
  days: readonly { key: string; letter: string; done: boolean; offered: boolean }[];
}) {
  const t = useTheme();
  const color = t.tasks;
  return (
    <PictureStrip>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        {days.map((day) => (
          <View key={day.key} style={{ alignItems: "center", gap: 6 }}>
            <Text
              {...scale}
              style={{
                color: day.offered ? t.ink : t.secondary,
                fontSize: 13,
                fontWeight: day.offered ? "700" : "500",
              }}
            >
              {day.letter}
            </Text>
            <View
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: day.done ? color : t.dark ? withAlpha(t.white, 0.08) : t.surface,
                ...(day.offered && {
                  backgroundColor: "transparent",
                  borderWidth: 2,
                  borderStyle: "dashed",
                  borderColor: color,
                }),
              }}
            >
              {day.done && <Icon name="save" color={t.white} size={15} />}
            </View>
          </View>
        ))}
      </View>
    </PictureStrip>
  );
}

/** An order to look over: the first few names, each with its place. */
export function OrderPicture({ names }: { names: readonly string[] }) {
  const t = useTheme();
  return (
    <PictureStrip>
      <View style={{ gap: 3 }}>
        {names.slice(0, 3).map((name, index) => (
          <View key={name} style={{ flexDirection: "row", alignItems: "baseline", gap: 10 }}>
            <Text
              {...scale}
              style={{ ...tabular, color: t.secondary, fontSize: 14, fontWeight: "700", width: 12 }}
            >
              {index + 1}
            </Text>
            <Text
              {...scale}
              numberOfLines={1}
              style={{ flex: 1, color: t.ink, fontSize: 15, fontWeight: index ? "500" : "700" }}
            >
              {name}
            </Text>
          </View>
        ))}
      </View>
    </PictureStrip>
  );
}
