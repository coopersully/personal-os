import type { Calendar } from "@personal-os/domain";
import { router, Stack } from "expo-router";
import { useState } from "react";
import { Switch, View } from "react-native";
import { editorActionsOptions } from "../../components/editor-header";
import { MoreOptions } from "../../components/forms/more-options";
import { useSwitchColors } from "../../components/switch-colors";
import { leaveTo } from "../../navigation/leave-to";
import { useTheme } from "../../theme";
import { useLooks } from "../appearance/data";
import { LoadState, PhonePage } from "../settings/phone-page";
import { CalendarPicker } from "./calendar-picker";
import { useCalendarSetApply } from "./calendar-set-data";
import { useCalendarScope, useCalendars, useEventCopies, useToday } from "./data";
import { agendaDayCount, calendarFreshness, fallbackEventColor } from "./logic";
import {
  CalendarPill,
  calendarIcon,
  PageRow,
  Patch,
  Quiet,
  quietColor,
  RowGroup,
  SheetHeading,
  solidColor,
} from "./phone-parts";
import { mergedRows } from "./same-event";

/** Calendars under the account they come from, with the ones kept only in nohmi last. */
export function calendarAccounts(calendars: readonly Calendar[]) {
  const accounts = new Map<string, Calendar[]>();
  for (const calendar of calendars) {
    const name =
      calendar.provider === "local"
        ? "nohmi"
        : (calendar.source?.accountLabel ?? "Other calendars");
    accounts.set(name, [...(accounts.get(name) ?? []), calendar]);
  }
  const own = accounts.get("nohmi");
  accounts.delete("nohmi");
  if (own) accounts.set("nohmi", own);
  return [...accounts];
}

/** Every calendar on iPhone, by account, with one switch each for whether it shows. */
export function CalendarsPage() {
  const t = useTheme();
  const switchColors = useSwitchColors("#23784f");
  const { timeZone = "UTC" } = useCalendarScope();
  const calendars = useCalendars();
  const selection = useCalendarSetApply();
  const looks = useLooks();
  const today = useToday(timeZone);
  const copies = useEventCopies(today, agendaDayCount);
  const [wanted, setWanted] = useState<string[] | null>(null);
  const [sets, setSets] = useState(false);
  const records = calendars.data ?? [];
  const shown = wanted ?? records.filter((row) => row.isSelected).map((row) => row.id);
  const busyCopies = new Set(
    records
      .filter((calendar) =>
        mergedRows(
          (copies.data ?? []).map((group) => ({
            ...group,
            copies: group.copies.filter((copy) => copy.calendarId === calendar.id),
          })),
          new Map(),
        ).some(({ title }) => title.includes("“Busy”")),
      )
      .map(({ id }) => id),
  );
  const about = (calendar: Calendar) => {
    const freshness = calendarFreshness(calendar, timeZone);
    if (freshness.attention) return freshness.label;
    if (calendar.provider === "local") return "Only here";
    if (busyCopies.has(calendar.id)) return "“Busy” copies are folded";
    return calendar.isPrimary || calendar.isWritable ? "Counts as busy" : "Never blocks time";
  };
  const show = async (calendar: Calendar, on: boolean) => {
    const next = on ? [...shown, calendar.id] : shown.filter((id) => id !== calendar.id);
    setWanted(next);
    await selection.apply(records, next);
    setWanted(null);
  };
  return (
    <PhonePage
      refreshScope={["settings", "calendar"]}
      footer={
        <CalendarPill label="New calendar" onPress={() => router.push("/settings/calendar/new")} />
      }
    >
      <Stack.Screen
        options={{
          title: "Calendars",
          ...editorActionsOptions(
            "Close",
            [
              {
                id: "close",
                label: "Close",
                icon: "cancel",
                onPress: () => leaveTo("/calendar"),
              },
            ],
            t,
          ),
        }}
      />
      {!calendars.data ? (
        <LoadState query={calendars} label="Loading calendars" />
      ) : !records.length ? (
        <Quiet words="No calendars yet. Connect an account, or make one that lives in nohmi." />
      ) : (
        calendarAccounts(records).map(([account, rows]) => (
          <View key={account} style={{ gap: 12 }}>
            <SheetHeading title={account} />
            <RowGroup>
              {rows.map((calendar) => {
                const look = looks("calendar", calendar.id);
                return (
                  <PageRow
                    key={calendar.id}
                    title={calendar.name}
                    detail={about(calendar)}
                    leading={
                      <Patch
                        icon={calendarIcon(calendar, look)}
                        color={solidColor(calendar.color ?? look.color ?? fallbackEventColor)}
                      />
                    }
                    trailing={
                      <View style={{ paddingHorizontal: 16 }}>
                        <Switch
                          accessibilityLabel={`Show ${calendar.name}`}
                          value={shown.includes(calendar.id)}
                          disabled={selection.pending}
                          {...switchColors}
                          onValueChange={(on) => void show(calendar, on)}
                        />
                      </View>
                    }
                    onPress={() =>
                      router.push({
                        pathname: "/settings/calendar/source",
                        params: { id: calendar.id },
                      })
                    }
                  />
                );
              })}
            </RowGroup>
          </View>
        ))
      )}
      <MoreOptions>
        <RowGroup>
          <PageRow
            title="Your day"
            detail="When you work, so free time is right"
            leading={<Patch icon="today" color="#a87400" />}
            onPress={() => router.push("/settings/calendar/your-day")}
          />
          <PageRow
            title="Saved sets"
            detail="Switch between groups of calendars"
            leading={<Patch icon="categoryLayers" color={quietColor} />}
            onPress={() => setSets(true)}
          />
          <PageRow
            title="Accounts"
            detail="Connect or reconnect Google, Notion and others"
            leading={<Patch icon="globe" color={quietColor} />}
            onPress={() => router.push("/settings/connections")}
          />
          <PageRow
            title="Preferences"
            detail="Week start, new events, widgets and guidance"
            leading={<Patch icon="settings" color={quietColor} />}
            onPress={() => router.push("/settings/calendar/preferences")}
          />
        </RowGroup>
      </MoreOptions>
      {sets && <CalendarPicker onClose={() => setSets(false)} />}
    </PhonePage>
  );
}
