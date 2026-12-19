import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { actionToast, dismissToast } from "../../components/action-toast";
import { EnumChoice } from "../../components/forms/enum-choice";
import {
  Action,
  Field,
  formRow,
  Group,
  Section,
  SectionNote,
} from "../../components/forms/form-rows";
import { Icon } from "../../components/icons";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme, workspaceColor } from "../../theme";
import { WorkspaceSearchResults } from "../search/results";
import { calendarSelectionRevision, useCalendarSetApply } from "./calendar-set-data";
import {
  calendarSetNames,
  readCalendarSets,
  type SavedCalendarSet,
  saveCalendarSet,
} from "./calendar-set-store";
import { useCalendarScope, useCalendars } from "./data";
import { calendarFreshness, calendarSourceLabel, fallbackEventColor } from "./logic";
import { CalendarDot, Copy } from "./ui";

/** Shown calendars are an account choice shared with web and Settings, not a local filter. */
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
  const [typed, setTyped] = useState("");
  const [desired, setDesired] = useState<string[]>(
    () => calendars.data?.filter((row) => row.isSelected).map((row) => row.id) ?? [],
  );
  const [baseline, setBaseline] = useState<typeof calendars.data>(calendars.data);
  const [edited, setEdited] = useState(false);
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
    if (!edited && calendars.data) {
      setBaseline(calendars.data);
      setDesired(calendars.data.filter((row) => row.isSelected).map((row) => row.id));
    }
  }, [edited, calendars.data]);
  useEffect(() => {
    let active = true;
    const current = generation.current;
    setSets([]);
    setEdited(false);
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
  const stale =
    !baseline ||
    !calendars.data ||
    calendarSelectionRevision(baseline) !== calendarSelectionRevision(calendars.data) ||
    calendars.isError ||
    calendars.isFetching;
  const close = () => {
    if (!selection.isPending()) onClose();
  };
  const preview = (ids: string[]) => {
    if (!calendars.data || ids.some((id) => !calendars.data?.some((row) => row.id === id))) {
      actionToast("Saved calendars need review.").error(
        "A calendar is no longer available. Your current selection is unchanged.",
      );
      return;
    }
    setDesired(ids);
    setEdited(true);
  };
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader
          title="Calendars"
          label="Close"
          dismiss="trailing"
          onClose={close}
          disabled={selection.pending}
        />
        <ScrollView
          contentContainerStyle={{
            gap: spacing.lg,
            paddingHorizontal: spacing.page,
            paddingBottom: Math.max(insets.bottom, spacing.page),
          }}
        >
          <Section title="Search Calendar">
            <Field
              label="Search events"
              value={typed}
              editable={!selection.pending}
              onChangeText={(value) => {
                if (!selection.isPending()) setTyped(value);
              }}
              placeholder="Search Calendar"
            />
          </Section>
          {!!typed.trim() && (
            <View
              style={{ position: "relative", height: 520 }}
              accessibilityLabel="Calendar search results"
            >
              <WorkspaceSearchResults scope={["calendar"]} query={typed} onOpen={close} />
            </View>
          )}
          {!typed.trim() && (
            <>
              {calendars.data && (
                <Section title="Preview calendar set">
                  <SectionNote>{`${desired.length} calendars in preview. Apply to change what is shown; closing discards the preview.`}</SectionNote>
                  <Action
                    label="Apply calendar preview"
                    disabled={!edited || stale || selection.pending}
                    onPress={() => {
                      if (baseline)
                        void selection.apply(baseline, desired).then((ok) => {
                          if (ok && mounted.current) setEdited(false);
                        });
                    }}
                  />
                  <Action
                    label="Reload preview"
                    disabled={selection.pending}
                    onPress={() => {
                      void selection.reload().then((result) => {
                        if (result && mounted.current) {
                          setBaseline(result);
                          setDesired(result.filter((row) => row.isSelected).map((row) => row.id));
                          setEdited(false);
                        }
                      });
                    }}
                  />
                  <EnumChoice
                    label="Set label"
                    value={name}
                    options={calendarSetNames.map((label) => ({ value: label, label }))}
                    onChange={setName}
                  />
                  <Action
                    label="Save preview as set"
                    disabled={!owner || stale || !name.trim() || selection.pending}
                    onPress={() => {
                      if (!owner || saveLock.current) return;
                      saveLock.current = true;
                      generation.current += 1;
                      const id = actionToast("Saving calendar set…").loading();
                      void saveCalendarSet(owner, { name, selectedIds: [...desired] })
                        .then((next) => {
                          if (!mounted.current) {
                            dismissToast(id);
                            return;
                          }
                          setSets(next);
                          actionToast("Calendar set saved").success({ id });
                        })
                        .catch(() => {
                          if (mounted.current)
                            actionToast("Couldn’t save calendar set.").error({ id });
                          else dismissToast(id);
                        })
                        .finally(() => {
                          saveLock.current = false;
                        });
                    }}
                  />
                  {sets.map((set) => (
                    <Action
                      key={set.name}
                      label={`Preview ${set.name}`}
                      disabled={selection.pending}
                      onPress={() => preview(set.selectedIds)}
                    />
                  ))}
                </Section>
              )}
              {calendars.isPending ? (
                <ActivityIndicator
                  color={t.secondary}
                  accessibilityLabel="Loading calendars"
                  style={{ padding: 24 }}
                />
              ) : !calendars.data ? (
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
                    return (
                      <Pressable
                        key={calendar.id}
                        accessibilityRole="checkbox"
                        accessibilityLabel={[
                          `Show ${calendar.name}`,
                          calendarSourceLabel(calendar),
                          calendar.isWritable ? null : "Read only",
                        ]
                          .filter(Boolean)
                          .join(", ")}
                        accessibilityHint={freshness.label}
                        accessibilityState={{
                          checked: desired.includes(calendar.id),
                          disabled: selection.pending,
                        }}
                        disabled={selection.pending}
                        onPress={() =>
                          preview(
                            desired.includes(calendar.id)
                              ? desired.filter((id) => id !== calendar.id)
                              : [...desired, calendar.id],
                          )
                        }
                        style={[
                          formRow,
                          { alignItems: "flex-start", opacity: selection.pending ? 0.6 : 1 },
                        ]}
                      >
                        <CalendarDot color={calendar.color ?? fallbackEventColor} />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={{ color: t.ink, fontSize: 16, fontWeight: "500" }}>
                            {calendar.name}
                          </Text>
                          <Text style={{ color: t.secondary, fontSize: 14 }}>
                            {calendarSourceLabel(calendar)}
                            {calendar.isWritable ? "" : " · Read only"}
                          </Text>
                          <Text
                            style={{
                              color: freshness.attention ? t.warning : t.secondary,
                              fontSize: 14,
                            }}
                          >
                            {freshness.label}
                          </Text>
                        </View>
                        {desired.includes(calendar.id) && (
                          <Icon name="save" size={20} color={workspaceColor(t, "calendar")} />
                        )}
                      </Pressable>
                    );
                  })}
                </Group>
              )}
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}
