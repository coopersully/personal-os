import { type PropsWithChildren, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { actionToast, dismissToast } from "../../components/action-toast";
import { EnumChoice } from "../../components/forms/enum-choice";
import { Action, formRow, Group, Section } from "../../components/forms/form-rows";
import { Icon } from "../../components/icons";
import { Modal } from "../../components/modal";
import { RowPressable } from "../../components/row-pressable";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { useLooks, useRecordLook } from "../appearance/data";
import { LookButton } from "../appearance/look-editor";
import { useCalendarSetApply } from "./calendar-set-data";
import {
  calendarSetNames,
  readCalendarSets,
  type SavedCalendarSet,
  saveCalendarSet,
} from "./calendar-set-store";
import { useCalendarScope, useCalendars } from "./data";
import { calendarFreshness, calendarSourceLabel, fallbackEventColor } from "./logic";
import { Copy } from "./ui";

/** The calendar's icon in its own color. The icon and description stay in nohmi. */
function CalendarLook({
  calendar,
}: {
  calendar: { id: string; name: string; color: string | null };
}) {
  return (
    <LookButton
      record={useRecordLook("calendar", calendar.id)}
      name={calendar.name}
      fallback="calendar"
      shape="round"
      standard={{ color: calendar.color ?? fallbackEventColor }}
      describe="Practices and matches."
      colorless
    />
  );
}
/** An action as tall as the rows around it, its label starting where theirs do. */
function ActionRow({ children }: PropsWithChildren) {
  return (
    <View
      testID="calendar-set-action"
      style={{
        minHeight: formRow.minHeight,
        justifyContent: "center",
        // The action pads its own label by this much.
        paddingHorizontal: formRow.paddingHorizontal - spacing.md,
      }}
    >
      {children}
    </View>
  );
}
function CalendarDescription({ id }: { id: string }) {
  const t = useTheme();
  const { description } = useLooks()("calendar", id);
  return description ? (
    <Text style={{ color: t.secondary, fontSize: 14 }}>{description}</Text>
  ) : null;
}

/**
 * Which calendars Calendar shows. A tap saves at once; it is an account choice shared with web and
 * Settings, not a local filter.
 */
export function CalendarPicker({ onClose }: { onClose: () => void }) {
  const { owner, epoch } = useCalendarScope();
  return <CalendarPickerSession key={`${owner ?? "signed-out"}/${epoch}`} onClose={onClose} />;
}

function CalendarPickerSession({ onClose }: { onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { timeZone, owner } = useCalendarScope();
  const calendars = useCalendars();
  const selection = useCalendarSetApply();
  // What the person has tapped but the server has not confirmed; null once they agree.
  const [desired, setDesired] = useState<string[] | null>(null);
  const wanted = useRef<string[] | null>(null);
  const saving = useRef(false);
  const closing = useRef(false);
  const [sets, setSets] = useState<SavedCalendarSet[]>([]);
  const [name, setName] = useState<string>("Everyday");
  const saveLock = useRef(false);
  const generation = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    let active = true;
    const current = generation.current;
    if (owner)
      void readCalendarSets(owner)
        .then((value) => {
          if (active && current === generation.current) setSets(value);
        })
        .catch(() => {
          if (active && current === generation.current)
            actionToast("Couldn’t load saved calendars.").error();
        });
    return () => {
      active = false;
    };
  }, [owner]);

  const saved = calendars.data?.filter((row) => row.isSelected).map((row) => row.id) ?? [];
  const shown = desired ?? saved;
  const show = async (ids: string[]) => {
    if (!calendars.data || calendars.isError) return;
    if (ids.some((id) => !calendars.data?.some((row) => row.id === id))) {
      actionToast("This set needs review.").error("One of its calendars is no longer available.");
      return;
    }
    wanted.current = ids;
    setDesired(ids);
    if (saving.current) return;
    saving.current = true;
    let known = calendars.data;
    // Taps made while a save is on its way are sent together, as one more set.
    while (wanted.current && mounted.current) {
      const next: string[] = wanted.current;
      if (!(await selection.apply(known, next))) break;
      known = known.map((row) => ({ ...row, isSelected: next.includes(row.id) }));
      if (wanted.current === next) break;
    }
    saving.current = false;
    if (!mounted.current) return;
    wanted.current = null;
    setDesired(null);
    if (closing.current) onClose();
  };
  // A tap is saved even when the sheet is closed right after it.
  const close = () => {
    if (saving.current) closing.current = true;
    else onClose();
  };
  const saveSet = () => {
    if (!owner || saveLock.current) return;
    saveLock.current = true;
    generation.current += 1;
    const id = actionToast("Saving set…").loading();
    void saveCalendarSet(owner, { name, selectedIds: [...shown] })
      .then((next) => {
        if (!mounted.current) {
          dismissToast(id);
          return;
        }
        setSets(next);
        actionToast("Set saved").success({ id });
      })
      .catch(() => {
        if (mounted.current) actionToast("Couldn’t save this set.").error({ id });
        else dismissToast(id);
      })
      .finally(() => {
        saveLock.current = false;
      });
  };
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader title="Calendars" onClose={close} />
        <ScrollView
          contentContainerStyle={{
            gap: spacing.lg,
            paddingHorizontal: spacing.page,
            paddingBottom: Math.max(insets.bottom, spacing.page),
          }}
        >
          {calendars.isPending ? (
            <ActivityIndicator
              color={t.secondary}
              accessibilityLabel="Loading calendars"
              style={{ padding: 24 }}
            />
          ) : !calendars.data || calendars.isError ? (
            <SettingsAccentProvider workspace="calendar">
              {/* The row sizes the action to its label, so the label starts on the page edge. */}
              <View style={{ flexDirection: "row", marginLeft: -spacing.md }}>
                <Action
                  label="Retry loading"
                  disabled={selection.pending}
                  onPress={() => void selection.reload()}
                />
              </View>
            </SettingsAccentProvider>
          ) : !calendars.data.length ? (
            <Copy>No calendars yet. Connect or create one in Settings.</Copy>
          ) : (
            <Group>
              {calendars.data.map((calendar) => {
                const freshness = calendarFreshness(calendar, timeZone ?? "UTC");
                const checked = shown.includes(calendar.id);
                return (
                  <RowPressable
                    key={calendar.id}
                    accessibilityRole="checkbox"
                    accessibilityLabel={[
                      `Show ${calendar.name}`,
                      calendarSourceLabel(calendar),
                      calendar.isWritable ? null : "Read only",
                    ]
                      .filter(Boolean)
                      .join(", ")}
                    accessibilityHint={freshness.attention ? freshness.label : undefined}
                    accessibilityState={{ checked }}
                    aria-checked={checked}
                    onPress={() =>
                      void show(
                        checked
                          ? shown.filter((id) => id !== calendar.id)
                          : [...shown, calendar.id],
                      )
                    }
                    style={formRow}
                  >
                    <CalendarLook calendar={calendar} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ color: t.ink, fontSize: 16, fontWeight: "500" }}>
                        {calendar.name}
                      </Text>
                      <CalendarDescription id={calendar.id} />
                      <Text style={{ color: t.secondary, fontSize: 14 }}>
                        {calendarSourceLabel(calendar)}
                        {calendar.isWritable ? "" : " · Read only"}
                      </Text>
                      {freshness.attention && (
                        <Text style={{ color: t.warning, fontSize: 14 }}>{freshness.label}</Text>
                      )}
                    </View>
                    {checked && (
                      <Icon name="save" size={20} color={workspaceColor(t, "calendar")} />
                    )}
                  </RowPressable>
                );
              })}
            </Group>
          )}
          {!!calendars.data?.length && !calendars.isError && (
            <SettingsAccentProvider workspace="calendar">
              <Section title="Saved sets">
                {sets.map((set) => (
                  <ActionRow key={set.name}>
                    <Action label={`Show ${set.name}`} onPress={() => void show(set.selectedIds)} />
                  </ActionRow>
                ))}
                <EnumChoice
                  label="Set name"
                  value={name}
                  options={calendarSetNames.map((label) => ({ value: label, label }))}
                  onChange={setName}
                />
                <ActionRow>
                  <Action label={`Save these as ${name}`} disabled={!owner} onPress={saveSet} />
                </ActionRow>
              </Section>
            </SettingsAccentProvider>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}
