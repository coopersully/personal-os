import type { Calendar } from "@personal-os/domain";
import { localDateAt } from "@personal-os/domain";
import { type ReactNode, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { Dropdown } from "../../components/dropdown";
import { MoreOptions } from "../../components/forms/more-options";
import { useTheme, withAlpha } from "../../theme";
import { calendarChoice, useCalendarOptions } from "./calendar-options";
import { useEventsDuring } from "./data";
import { shorten } from "./day-sky";
import { overlapping } from "./event-blocks";
import { useEditorTimeCheck } from "./event-conflicts";
import type { EventDraft } from "./event-draft";
import { calendarSourceLabel, formatDay } from "./logic";
import {
  clockWord,
  dayWord,
  PageRow,
  Patch,
  quietColor,
  RowButton,
  RowGroup,
  rangeWords,
  spanLabel,
  whenWords,
} from "./phone-parts";
import { isFlight } from "./same-event";
import type { TitleSuggestion } from "./title-suggestion";

type Span = { startsAt: string; endsAt: string };

/**
 * A new event on iPhone: say what it is, and check when, which calendar and where. A clash is
 * named while it can still be changed.
 */
export function NewEventFields({
  draft,
  span,
  timeZone,
  calendars,
  locked,
  suggestion,
  onSuggestion,
  onChange,
  when,
  more,
  moreOpen,
}: {
  draft: EventDraft;
  /** The drafted time, or null while it isn't a real one. */
  span: Span | null;
  timeZone: string;
  calendars: readonly Calendar[];
  locked: boolean;
  suggestion: TitleSuggestion | null;
  onSuggestion: () => void;
  onChange: (change: Partial<EventDraft>) => void;
  /** The date and time controls, shown by Change. */
  when: ReactNode;
  /** What few events need. */
  more: ReactNode;
  moreOpen: boolean;
}) {
  const t = useTheme();
  const options = useCalendarOptions(calendars);
  const [timing, setTiming] = useState(false);
  const [placing, setPlacing] = useState(false);
  const calendar = calendars.find(({ id }) => id === draft.calendarId);
  const calendarName = calendarChoice(options, draft.calendarId);
  const patch = (id: string) => {
    const option = options.find(({ value }) => value === id);
    return option && <Patch round icon={option.icon} color={option.tile as string} />;
  };
  const chosen = calendar && (
    <PageRow
      title={calendarName}
      leading={patch(calendar.id)}
      value="Calendar"
      action
      disabled={locked}
      accessibilityLabel={`Calendar, ${calendarName}`}
    />
  );
  const day = span && localDateAt(new Date(span.startsAt), timeZone);
  const today = localDateAt(new Date(), timeZone);
  const oneDay = !!span && !draft.allDay && draft.startDate === draft.endDate;
  const named = day && dayWord(day, today);
  const date = day && formatDay(day, "short").replace(/^\w+, /, "");
  return (
    <View style={{ gap: 12, paddingBottom: 72 }}>
      <TextInput
        accessibilityLabel="Event title"
        value={draft.title}
        onChangeText={(title) => onChange({ title })}
        placeholder="What’s happening?"
        placeholderTextColor={t.secondary}
        selectionColor={t.calendar}
        maxLength={500}
        editable={!locked}
        autoFocus
        multiline
        scrollEnabled={false}
        maxFontSizeMultiplier={1.6}
        style={{ color: t.ink, fontSize: 28, fontWeight: "700", minHeight: 40, padding: 0 }}
      />
      {suggestion && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Use ${suggestion.label}`}
          onPress={onSuggestion}
          hitSlop={{ top: 6, bottom: 6 }}
          style={({ pressed }) => ({
            alignSelf: "flex-start",
            minHeight: 32,
            justifyContent: "center",
            paddingHorizontal: 12,
            borderRadius: 16,
            backgroundColor: t.ink,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Text style={{ color: t.canvas, fontSize: 14 }}>{suggestion.label}</Text>
        </Pressable>
      )}
      <RowGroup>
        <PageRow
          title={
            !span
              ? "Choose a time"
              : oneDay
                ? named?.includes(date as string)
                  ? named
                  : `${named}, ${date}`
                : whenWords({ ...span, allDay: draft.allDay }, timeZone, new Date())
          }
          detail={oneDay ? spanLabel(span, timeZone) : undefined}
          leading={<Patch icon="clock" color={t.calendar} />}
          trailing={
            <RowButton
              label={timing ? "Done" : "Change"}
              accessibilityLabel={timing ? "Done changing the time" : "Change the time"}
              disabled={locked}
              onPress={() => setTiming(!timing)}
            />
          }
        />
        {timing && <View>{when}</View>}
        {chosen && calendars.length > 1 ? (
          <Dropdown
            label={`Calendar, ${calendarName}`}
            menuLabel="Calendar"
            end
            disabled={locked}
            groups={[
              {
                id: "calendars",
                items: options.map(({ value, ...option }) => ({
                  ...option,
                  id: value,
                  choice: "radio",
                  selected: value === draft.calendarId,
                  onPress: () => onChange({ calendarId: value }),
                })),
              },
            ]}
          >
            {/* The menu's control owns the touch and the name. */}
            <View pointerEvents="none" aria-hidden>
              {chosen}
            </View>
          </Dropdown>
        ) : (
          chosen
        )}
        {!calendar &&
          calendars.map((row) => (
            <PageRow
              key={row.id}
              title={row.name}
              detail={calendarSourceLabel(row)}
              leading={patch(row.id)}
              accessibilityLabel={`Use ${row.name}`}
              onPress={() => onChange({ calendarId: row.id })}
            />
          ))}
        {placing || draft.location ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              minHeight: 60,
              paddingHorizontal: 16,
              paddingVertical: 12,
            }}
          >
            <Patch icon="location" color={quietColor} />
            <TextInput
              accessibilityLabel="Place"
              value={draft.location}
              onChangeText={(location) => onChange({ location })}
              placeholder="Add place"
              placeholderTextColor={t.secondary}
              maxLength={1000}
              editable={!locked}
              autoFocus={placing}
              style={{ flex: 1, color: t.ink, fontSize: 16, minHeight: 36, padding: 0 }}
            />
          </View>
        ) : (
          <PageRow
            title="Add place"
            leading={<Patch icon="location" color={quietColor} />}
            disabled={locked}
            onPress={() => setPlacing(true)}
          />
        )}
      </RowGroup>
      <ClashNote span={draft.allDay ? null : span} timeZone={timeZone} />
      <MoreOptions open={moreOpen}>{more}</MoreOptions>
    </View>
  );
}

/** What already has the drafted time, by name when it is on a calendar the person shows. */
function ClashNote({ span, timeZone }: { span: Span | null; timeZone: string }) {
  const t = useTheme();
  const events = useEventsDuring(span);
  const check = useEditorTimeCheck(span, undefined, timeZone);
  const found = span ? overlapping(span, events.data ?? []) : [];
  const flight = found.find(({ title }) => isFlight(title));
  const other = flight ?? found[0];
  if (!span || (!other && check.state !== "busy")) return null;
  const [lead, rest] = flight
    ? ["You’ll be flying.", `Your flight leaves at ${clockWord(flight.startsAt, timeZone)}.`]
    : other
      ? [`You have ${shorten(other.title, 60)}.`, `It’s ${rangeWords(other, timeZone)}.`]
      : ["You’re busy then.", "Another of your calendars has this time."];
  return (
    <View
      accessibilityRole="alert"
      style={{
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderRadius: 20,
        backgroundColor: withAlpha("#a85a12", 0.15),
      }}
    >
      <Text style={{ color: t.ink, fontSize: 15, lineHeight: 20 }}>
        <Text style={{ fontWeight: "700" }}>{lead}</Text>
        {` ${rest}`}
      </Text>
    </View>
  );
}
