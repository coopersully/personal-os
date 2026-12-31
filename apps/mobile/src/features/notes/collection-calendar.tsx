import { formatDateOnly, type NoteField, type NoteSummary } from "@personal-os/domain";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { Icon } from "../../components/icons";
import { tabular, touchTarget, useTheme, withAlpha } from "../../theme";
import { RowGroup } from "../tasks/page-parts";
import { useDayOf, useToday } from "./days";
import { useNoteTint } from "./look";
import { NoteRow } from "./note-rows";
import { newNote, openNote, wantsBeside } from "./open";
import { noteTitle } from "./queries";
import { byDay, monthAfter, monthDays } from "./view-logic";

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const fits = 3;

/** Every page on its day, a month at a time. */
export function CollectionCalendar({
  collection,
  pages,
  field,
  narrow,
  readOnly,
}: {
  collection: string;
  pages: readonly NoteSummary[];
  field: NoteField;
  narrow: boolean;
  readOnly: boolean;
}) {
  const t = useTheme();
  const today = useToday();
  const dayOf = useDayOf();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [chose, setPicked] = useState<string | null>();
  // A phone lists the pages of a day under the month, starting with today.
  const picked = chose === undefined ? (narrow ? today : null) : chose;
  const days = byDay(pages, field.id, dayOf);
  const without = pages.length - [...days.values()].reduce((sum, some) => sum + some.length, 0);
  const all = monthDays(month);
  const go = (by: 1 | -1) => {
    setMonth(monthAfter(month, by));
    setPicked(null);
  };
  const arrow = (label: string, direction: "left" | "right", by: 1 | -1) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => go(by)}
      style={({ pressed }) => ({
        width: touchTarget,
        height: touchTarget,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.5 : 1,
      })}
    >
      <Chevron direction={direction} />
    </Pressable>
  );
  const tint = useNoteTint(null);
  const own = field.id !== "created" && field.id !== "edited";
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Text
          accessibilityRole="header"
          style={{ flex: 1, color: t.ink, fontSize: 18, fontWeight: "600" }}
        >
          {formatDateOnly(`${month}-01`, { month: "long", year: "numeric" })}
        </Text>
        {month !== today.slice(0, 7) && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setMonth(today.slice(0, 7));
              setPicked(undefined);
            }}
            hitSlop={12}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, marginRight: 8 })}
          >
            <Text style={{ color: t.ink, fontSize: 15, fontWeight: "600" }}>Today</Text>
          </Pressable>
        )}
        {arrow("Month before", "left", -1)}
        {arrow("Month after", "right", 1)}
      </View>
      <View style={{ flexDirection: "row" }}>
        {weekdays.map((name) => (
          <Text
            key={name}
            maxFontSizeMultiplier={1.3}
            style={{ flex: 1, color: t.secondary, fontSize: 12, textAlign: "center" }}
          >
            {name}
          </Text>
        ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
        {all.map((day) => {
          const here = days.get(day) ?? [];
          const inMonth = day.startsWith(month);
          const chosen = picked === day;
          const date = formatDateOnly(day, { month: "long", day: "numeric" });
          return (
            <View
              key={day}
              style={{
                width: `${100 / 7}%`,
                minHeight: narrow ? 52 : 104,
                borderTopWidth: 1,
                borderTopColor: withAlpha(t.ink, 0.1),
                paddingHorizontal: narrow ? 0 : 3,
                paddingVertical: 4,
                gap: 2,
                opacity: inMonth ? 1 : 0.45,
              }}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${date}, ${here.length === 1 ? "1 page" : `${here.length} pages`}`}
                accessibilityState={{ selected: chosen }}
                aria-current={day === today ? "date" : undefined}
                onPress={() => setPicked(chosen && !narrow ? null : day)}
                style={{ alignItems: "center", gap: 3, minHeight: narrow ? 44 : 26 }}
              >
                <View
                  style={{
                    minWidth: 26,
                    height: 26,
                    borderRadius: 13,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: chosen
                      ? withAlpha(t.notes, t.dark ? 0.4 : 0.24)
                      : "transparent",
                  }}
                >
                  <Text
                    maxFontSizeMultiplier={1.2}
                    style={{
                      color: day === today ? tint : t.ink,
                      fontSize: 14,
                      fontWeight: day === today ? "700" : "400",
                      ...tabular,
                    }}
                  >
                    {Number(day.slice(8))}
                  </Text>
                </View>
                {narrow && here.length > 0 && (
                  <View style={{ flexDirection: "row", gap: 3 }}>
                    {here.slice(0, fits).map((page) => (
                      <Dot key={page.id} page={page} />
                    ))}
                  </View>
                )}
              </Pressable>
              {!narrow && here.slice(0, fits).map((page) => <DayPage key={page.id} page={page} />)}
              {!narrow && here.length > fits && (
                <Text style={{ color: t.secondary, fontSize: 12, paddingHorizontal: 5 }}>
                  {here.length - fits} more
                </Text>
              )}
            </View>
          );
        })}
      </View>
      {picked && (
        <View style={{ gap: 6, marginTop: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", minHeight: touchTarget }}>
            <Text
              accessibilityRole="header"
              style={{ flex: 1, color: t.ink, fontSize: 17, fontWeight: "600" }}
            >
              {formatDateOnly(picked, { weekday: "long", month: "long", day: "numeric" })}
            </Text>
            {!readOnly && own && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="New page on this day"
                onPress={() =>
                  newNote({ parentId: collection, value: { field: field.id, option: picked } })
                }
                style={({ pressed }) => ({
                  width: touchTarget,
                  height: touchTarget,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: pressed ? 0.5 : 1,
                })}
              >
                <Icon name="add" size={20} color={t.ink} />
              </Pressable>
            )}
          </View>
          {(days.get(picked) ?? []).length ? (
            <RowGroup plain>
              {(days.get(picked) ?? []).map((page) => (
                <NoteRow key={page.id} page={page} />
              ))}
            </RowGroup>
          ) : (
            <Text style={{ color: t.secondary, fontSize: 15 }}>Nothing on this day.</Text>
          )}
        </View>
      )}
      {without > 0 && (
        <Text style={{ color: t.secondary, fontSize: 14, marginTop: 6 }}>
          {without === 1 ? "1 page has" : `${without.toLocaleString("en-US")} pages have`} nothing
          under {field.name}.
        </Text>
      )}
    </View>
  );
}

function Dot({ page }: { page: NoteSummary }) {
  const tint = useNoteTint(page.color);
  return <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: tint }} />;
}
function DayPage({ page }: { page: NoteSummary }) {
  const t = useTheme();
  const tint = useNoteTint(page.color);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${noteTitle(page)}`}
      onPress={(event) => openNote(page.id, wantsBeside(event))}
      style={({ pressed }) => ({
        borderRadius: 7,
        paddingHorizontal: 6,
        paddingVertical: 2,
        backgroundColor: withAlpha(tint, t.dark ? 0.3 : 0.16),
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text numberOfLines={1} style={{ color: t.ink, fontSize: 12.5, lineHeight: 17 }}>
        {noteTitle(page)}
      </Text>
    </Pressable>
  );
}
