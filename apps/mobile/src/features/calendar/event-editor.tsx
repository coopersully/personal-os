import { calendarOccurrenceReturn } from "@personal-os/client-features/calendar";
import type { CalendarDestination } from "@personal-os/client-features/navigation";
import type { Calendar, CalendarEvent, CreateEventInput } from "@personal-os/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { type ReactNode, useRef, useState } from "react";
import { ActivityIndicator, Platform, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { editorDismissOptions } from "../../components/editor-header";
import { EnumChoice } from "../../components/forms/enum-choice";
import {
  Action,
  Field,
  FormBody,
  Section,
  TitleField,
  ToggleRow,
} from "../../components/forms/form-rows";
import { FormSave, FormSaveSpace } from "../../components/forms/form-save";
import { PlanningPicker } from "../../components/forms/planning-picker";
import { SectionFootnote, SectionNote } from "../../components/forms/section-content";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import { hasPictures } from "../../components/picture-chrome";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SheetHeader } from "../../components/sheet-header";
import { expoBrowserHref, nativeDestination } from "../../navigation/destinations";
import { leaveTo } from "../../navigation/leave-to";
import { useTheme } from "../../theme";
import { useLeaveGuard } from "../shell/leave-guard";
import { confirm } from "../tasks/ui";
import { CalendarTimePicker } from "./calendar-time-picker";
import {
  isNotFound,
  useCalendarEvent,
  useCalendarScope,
  useCalendars,
  useEventDefaults,
  useEventWrites,
} from "./data";
import { TimeCheck } from "./event-conflicts";
import {
  canChangeEvent,
  createInput,
  draftFromEvent,
  draftProblem,
  draftSpan,
  type EventDraft,
  type FoundEvent,
  foundEventDraft,
  matchesDraft,
  newEventDraft,
  updateInput,
  wallTimeChoices,
  withAllDay,
  withEnd,
  withOccurrence,
  withStart,
} from "./event-draft";
import { EventFieldsPanel, hasLocalOptions } from "./event-fields-panel";
import { calendarSourceLabel, timeZoneName } from "./logic";
import { NewEventFields } from "./new-event-fields";
import { BottomRight, CalendarPill } from "./phone-parts";
import { titleSuggestion, withSuggestion } from "./title-suggestion";

/** Create an event, or change one on a calendar the person can write to. */
export function CalendarEventEditScreen() {
  const { id, day, time } = useLocalSearchParams<{ id?: string; day?: string; time?: string }>();
  const { timeZone, owner } = useCalendarScope();
  const calendars = useCalendars();
  const editing = typeof id === "string" && !!id;
  if (!timeZone)
    return (
      <Unavailable editing={editing}>Set your account timezone in Settings first.</Unavailable>
    );
  if (!calendars.data)
    return (
      <Unavailable
        editing={editing}
        loading={calendars.isPending}
        retry={() => void calendars.refetch()}
      />
    );
  return editing ? (
    <ExistingEvent key={owner} id={id} calendars={calendars.data} timeZone={timeZone} />
  ) : (
    <NewEvent key={owner} day={day} time={time} calendars={calendars.data} timeZone={timeZone} />
  );
}

/** The editor over another page, such as an email, for an event found there. */
type EventSheet = { found: FoundEvent; close: () => void; saved: () => void };

/** Checks an event found elsewhere, then saves it, without leaving the page it was found on. */
export function FoundEventSheet(sheet: EventSheet) {
  const { timeZone, owner } = useCalendarScope();
  const calendars = useCalendars();
  return (
    <View style={{ flex: 1 }}>
      {!timeZone ? (
        <Unavailable editing={false} close={sheet.close}>
          Set your account timezone in Settings first.
        </Unavailable>
      ) : !calendars.data ? (
        <Unavailable
          editing={false}
          close={sheet.close}
          loading={calendars.isPending}
          retry={() => void calendars.refetch()}
        />
      ) : (
        <NewEvent key={owner} calendars={calendars.data} timeZone={timeZone} sheet={sheet} />
      )}
    </View>
  );
}

/** The page before there is a form: loading, a retry, or why this event cannot be edited. */
function Unavailable({
  editing,
  loading = false,
  retry,
  close,
  children,
}: {
  editing: boolean;
  /** Set when the editor is a sheet, which has no navigation header. */
  close?: () => void;
  loading?: boolean;
  retry?: () => void;
  children?: ReactNode;
}) {
  const t = useTheme();
  return (
    <SettingsAccentProvider workspace="calendar">
      {close ? (
        <SheetHeader title="Add to calendar" onClose={close} />
      ) : (
        <Stack.Screen
          options={{
            title: editing ? "Edit event" : "New event",
            ...editorDismissOptions({ label: "Close", onPress: () => leaveTo("/calendar") }),
          }}
        />
      )}
      <FormBody>
        {loading ? (
          <ActivityIndicator
            color={t.secondary}
            accessibilityLabel="Loading event"
            style={{ padding: 24 }}
          />
        ) : children ? (
          <Section>
            <SectionNote>{children}</SectionNote>
          </Section>
        ) : (
          !!retry && (
            <View style={{ flexDirection: "row" }}>
              <Action label="Retry loading" onPress={retry} />
            </View>
          )
        )}
      </FormBody>
    </SettingsAccentProvider>
  );
}

type FormScope = { calendars: Calendar[]; timeZone: string };

function NewEvent({
  day,
  time,
  calendars,
  timeZone,
  sheet,
}: FormScope & { day?: string; time?: string; sheet?: EventSheet }) {
  const defaults = useEventDefaults();
  const initialDraft = useRef<EventDraft | null>(null);
  const writable = calendars.filter((calendar) => calendar.isWritable);
  if (!defaults.ready && !initialDraft.current)
    return <Unavailable editing={false} loading close={sheet?.close} />;
  if (!writable.length && !initialDraft.current)
    return (
      <Unavailable editing={false} close={sheet?.close}>
        None of your calendars can take new events. Connect or create one in Settings.
      </Unavailable>
    );
  // The approved default first; otherwise prefer a calendar the agenda shows, primary first.
  const shown = writable.filter((candidate) => candidate.isSelected);
  const calendar =
    writable.find((candidate) => candidate.id === defaults.calendarId) ??
    shown.find((candidate) => candidate.isPrimary) ??
    shown[0] ??
    writable.find((candidate) => candidate.isPrimary) ??
    writable[0];
  initialDraft.current ??= {
    ...(sheet
      ? foundEventDraft(sheet.found, timeZone, defaults.durationMinutes)
      : newEventDraft(day, new Date(), timeZone, defaults.durationMinutes, time)),
    calendarId: calendar?.id ?? "",
  };
  return (
    <EventForm
      calendars={writable}
      timeZone={timeZone}
      initial={() => initialDraft.current as EventDraft}
      sheet={sheet}
    />
  );
}

function ExistingEvent({ id, calendars, timeZone }: FormScope & { id: string }) {
  const query = useCalendarEvent(id);
  const { away } = useCalendarScope();
  // A reload after a conflict starts a new form from the record the API now returns.
  const [session, setSession] = useState(0);
  if (isNotFound(query.error))
    return <Unavailable editing>This event is no longer available.</Unavailable>;
  // The list's copy may be stale; editing starts only from the record the API confirms.
  if (!query.data || query.isPlaceholderData)
    return <Unavailable editing loading={!query.isError} retry={() => void query.refetch()} />;
  const event = query.data;
  const calendar = calendars.find((candidate) => candidate.id === event.calendarId);
  if (!canChangeEvent(event, calendar))
    return (
      <Unavailable editing>
        {event.blockSourceEventId
          ? "This busy block follows another event. Change that event instead."
          : "This event is on a calendar you can only read."}
      </Unavailable>
    );
  return (
    <EventForm
      key={session}
      event={event}
      calendars={calendar ? [calendar] : []}
      timeZone={timeZone}
      initial={() => draftFromEvent(event, away?.home ?? timeZone)}
      reload={() =>
        void query.refetch().then((read) => {
          if (read.isSuccess) setSession((current) => current + 1);
          // The draft stays locked and Reload stays offered until a read succeeds.
          else actionToast("Couldn’t reload this event. Your changes are still here.").error();
        })
      }
    />
  );
}

function EventForm({
  event: latest,
  calendars,
  timeZone: accountTimeZone,
  initial,
  reload,
  sheet,
}: FormScope & {
  event?: CalendarEvent;
  initial: () => EventDraft;
  reload?: () => void;
  sheet?: EventSheet | undefined;
}) {
  const writes = useEventWrites();
  // The form keeps the revision it opened with, so a change made elsewhere is a conflict
  // rather than something this draft silently overwrites.
  const [event] = useState(latest);
  const [draft, setDraft] = useState(initial);
  const { away } = useCalendarScope();
  // The server reads all-day dates at home, wherever the phone is.
  const homeTimeZone = away?.home ?? accountTimeZone;
  const timeZone = draft.allDay ? homeTimeZone : (draft.timeZone ?? accountTimeZone);
  const [edited, setEdited] = useState(false);
  // Mac window commands (File, Go) leave through the same discard prompt as Cancel.
  useLeaveGuard(edited, (proceed) =>
    confirm("Discard changes?", "Unsaved edits will be lost.", proceed),
  );
  const [blocked, setBlocked] = useState<"conflict" | "uncertain" | "landed" | null>(null);
  // An unconfirmed create is retried with exactly what was sent, never a changed draft.
  const sent = useRef<CreateEventInput | null>(null);
  const permitDismiss = useDirtyDismiss(edited, writes.pending);
  const locked = writes.pending || !!blocked;
  const calendar = calendars.find((candidate) => candidate.id === draft.calendarId);
  const edit = (change: Partial<EventDraft>) => {
    setEdited(true);
    setDraft((current) => ({ ...current, ...change }));
  };
  const editEnd = (change: { endDate?: string; endTime?: string }) => {
    setEdited(true);
    setDraft((current) => withEnd(current, change));
  };
  const moveStart = (change: { startDate?: string; startTime?: string }) => {
    setEdited(true);
    setDraft((current) => withStart(current, change, timeZone));
  };
  const leave = () => {
    permitDismiss();
    if (sheet) sheet.close();
    else router.back();
  };
  const dismiss = () => {
    if (writes.pending) return;
    if (!sheet) leaveTo("/calendar");
    else if (edited) confirm("Discard changes?", "Unsaved edits will be lost.", leave);
    else leave();
  };
  /**
   * Leaves for where the editor was opened, or, with no history (a deep link or reload), for a
   * Calendar destination: the occurrence's date and record, or the draft's date for a create.
   */
  const exit = (destination: CalendarDestination) => {
    if (sheet || router.canGoBack?.() !== false) return leave();
    permitDismiss();
    const native = nativeDestination(destination);
    router.replace(
      Platform.OS === "web" || native.kind !== "screen"
        ? expoBrowserHref(destination)
        : native.href,
    );
  };
  const returnTo = (saved: CalendarEvent) =>
    exit(calendarOccurrenceReturn(saved, saved.allDay ? homeTimeZone : accountTimeZone));
  const review = () =>
    event ? returnTo(event) : exit({ family: "calendar", date: draft.startDate });
  const save = async () => {
    if (!event && calendar && calendar.provider !== "local" && hasLocalOptions(draft)) {
      actionToast(`${calendar.name} can’t keep these options.`).error(
        "Clear them under More options, or choose a nohmi calendar.",
      );
      return;
    }
    const problem = draftProblem(draft, timeZone);
    if (problem || !calendar) {
      actionToast(problem ?? "Choose a calendar before saving.").error();
      return;
    }
    if (event) {
      const result = await writes.update(event, updateInput(draft, event, timeZone));
      if (result.ok) return returnTo(result.value);
      // The provider has the change; saving again could only repeat it.
      if (result.reason === "landed") return setBlocked("landed");
      // Anything but a definitive refusal may have reached the provider, and saving the same
      // draft again could repeat it there, so the draft stays until the event is reloaded.
      if (
        result.reason === "conflict" ||
        result.reason === "uncertain" ||
        result.reason === "partial"
      )
        setBlocked("conflict");
      return;
    }
    const again = !!sent.current;
    sent.current ??= createInput(draft, calendar, timeZone);
    // A repeat reads the calendar first and sends nothing if the first attempt is there.
    const result = again
      ? await writes.createAfterCheck(sent.current, (found) => matchesDraft(found, draft, timeZone))
      : await writes.create(sent.current);
    if (result.ok) {
      sheet?.saved();
      return exit({ family: "calendar", date: draft.startDate });
    }
    if (result.reason === "landed") return setBlocked("landed");
    // The calendar could not be read, so the choice stays as it was.
    if (result.reason === "unchecked") return;
    if (result.reason === "uncertain") return setBlocked("uncertain");
    // A refused create changed nothing, so the draft opens up again for correction.
    sent.current = null;
    setBlocked(null);
  };
  // The time on screen, once it is a real span; the provider only shapes all-day dates.
  const span = draftSpan(draft, calendar?.provider ?? "local", timeZone);
  const repeatedTime = (edge: "start" | "end") => {
    if (draft.allDay) return null;
    const choices = wallTimeChoices(draft[`${edge}Date`], draft[`${edge}Time`], timeZone);
    if (choices.length < 2) return null;
    return (
      <EnumChoice
        label={edge === "start" ? "Repeated start time" : "Repeated end time"}
        icon="clock"
        value={
          choices.includes(draft[`${edge}Instant`] ?? "") ? (draft[`${edge}Instant`] ?? null) : null
        }
        valueLabel={
          choices.includes(draft[`${edge}Instant`] ?? "") ? undefined : "Choose an occurrence"
        }
        disabled={locked}
        options={choices.map((instant, index) => ({
          value: instant,
          label: `${index === 0 ? "First" : "Second"} · ${new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", timeZoneName: "shortOffset" }).format(new Date(instant))}`,
        }))}
        onChange={(instant) => {
          setEdited(true);
          setDraft((current) => withOccurrence(current, edge, instant, timeZone));
        }}
      />
    );
  };
  const suggestion =
    event || locked ? null : titleSuggestion(draft.title, draft, new Date(), timeZone);
  const names = calendars.map((candidate) => candidate.name);
  const startZone = span ? timeZoneName(timeZone, span.startsAt) : timeZone;
  const zoneLabel =
    span && timeZoneName(timeZone, span.endsAt) === startZone ? startZone : timeZone;
  const footnote = [
    draft.allDay ? null : `Times are in ${zoneLabel}.`,
    event?.recurrence.length ? "Changes apply to every occurrence." : null,
  ]
    .filter(Boolean)
    .join(" ");
  const takeSuggestion = () => {
    if (!suggestion) return;
    setEdited(true);
    setDraft((current) => withSuggestion(current, suggestion, timeZone));
  };
  const when = (
    <>
      <ToggleRow
        label="All day"
        value={draft.allDay}
        onChange={(allDay) => {
          setEdited(true);
          setDraft((current) => withAllDay(current, allDay, timeZone));
        }}
        disabled={locked}
      />
      <PlanningPicker
        label="Starts"
        mode="date"
        value={draft.startDate}
        timeZone={timeZone}
        disabled={locked}
        onChange={(startDate) => moveStart({ startDate })}
      />
      {!draft.allDay && (
        <CalendarTimePicker
          label="Start time"
          value={draft.startTime}
          disabled={locked}
          onChange={(startTime) => moveStart({ startTime })}
        />
      )}
      {repeatedTime("start")}
      <PlanningPicker
        label="Ends"
        mode="date"
        value={draft.endDate}
        timeZone={timeZone}
        disabled={locked}
        onChange={(endDate) => editEnd({ endDate })}
      />
      {!draft.allDay && (
        <CalendarTimePicker
          label="End time"
          value={draft.endTime}
          disabled={locked}
          onChange={(endTime) => editEnd({ endTime })}
        />
      )}
      {repeatedTime("end")}
      {!blocked && <TimeCheck span={span} allDay={draft.allDay} self={event} timeZone={timeZone} />}
    </>
  );
  const notes = (
    <Field
      label="Notes"
      value={draft.notes}
      onChangeText={(notes) => edit({ notes })}
      placeholder="Add notes"
      multiline
      maxLength={50000}
      editable={!locked}
    />
  );
  const fields = (open: boolean) => (
    <EventFieldsPanel
      draft={draft}
      calendar={calendar}
      editing={!!event}
      locked={locked}
      open={open}
      onChange={edit}
    />
  );
  // The iPhone opens a new event on the few things it needs; an existing one keeps its full form.
  const compact = hasPictures && !event && !sheet;
  const unready = (!edited && !sheet) || locked || !draft.title.trim() || !draft.calendarId;
  return (
    <SettingsAccentProvider workspace="calendar">
      <View style={{ flex: 1 }}>
        {sheet ? (
          <SheetHeader
            title="Add to calendar"
            label={edited ? "Cancel" : "Close"}
            disabled={writes.pending}
            onClose={dismiss}
          />
        ) : (
          <Stack.Screen
            options={{
              title: event ? "Edit event" : "New event",
              ...editorDismissOptions({
                label: edited ? "Cancel" : "Close",
                disabled: writes.pending,
                onPress: dismiss,
              }),
            }}
          />
        )}
        <FormBody>
          <View pointerEvents={locked ? "none" : "auto"}>
            {compact ? (
              <NewEventFields
                draft={draft}
                span={span}
                timeZone={timeZone}
                calendars={calendars}
                locked={locked}
                suggestion={suggestion}
                onSuggestion={takeSuggestion}
                onChange={edit}
                when={
                  <>
                    {when}
                    {!!footnote && <SectionFootnote>{footnote}</SectionFootnote>}
                  </>
                }
                more={
                  <>
                    <Section title="Notes">{notes}</Section>
                    {fields(true)}
                  </>
                }
                moreOpen={!!draft.notes || hasLocalOptions(draft)}
              />
            ) : (
              <>
                <Section>
                  <TitleField
                    label="Event title"
                    value={draft.title}
                    onChangeText={(title) => edit({ title })}
                    placeholder="Add title"
                    maxLength={500}
                    editable={!locked}
                    autoFocus={!event && !sheet}
                  />
                  {suggestion && (
                    <Action
                      label={suggestion.label}
                      accessibilityLabel={`Use ${suggestion.label}`}
                      onPress={takeSuggestion}
                    />
                  )}
                </Section>
                <Section title="When">{when}</Section>
                {!!footnote && <SectionFootnote>{footnote}</SectionFootnote>}
                <Section title="Calendar">
                  <EnumChoice
                    label="Calendar"
                    icon="calendar"
                    value={draft.calendarId}
                    // An event stays on its calendar; the API has no move.
                    disabled={!!event || locked}
                    options={calendars.map((candidate) => ({
                      value: candidate.id,
                      label:
                        names.filter((name) => name === candidate.name).length > 1
                          ? `${candidate.name} · ${calendarSourceLabel(candidate)}`
                          : candidate.name,
                    }))}
                    onChange={(calendarId) => edit({ calendarId })}
                  />
                </Section>
                <Section title="Details">
                  <Field
                    label="Location"
                    value={draft.location}
                    onChangeText={(location) => edit({ location })}
                    placeholder="Add a place"
                    maxLength={1000}
                    editable={!locked}
                  />
                  {notes}
                </Section>
                {fields(false)}
              </>
            )}
          </View>
          {blocked === "landed" && (
            <Section title="Recovery">
              <Action label="Close and review calendar" onPress={review} />
            </Section>
          )}
          {blocked === "uncertain" && (
            <Section title="Recovery">
              <Action label="Review calendar before creating again" onPress={review} />
              {/* Events are read from shown calendars only, so a hidden calendar cannot be
                  checked and offers no second create. */}
              {!!calendar?.isSelected && (
                <Action
                  label="Check calendar and create again"
                  disabled={writes.pending}
                  onPress={() =>
                    confirm(
                      "Create this event again?",
                      "nohmi checks your calendar first and sends nothing if the event is already there. If your provider has it but nohmi doesn’t yet, you’ll get it twice.",
                      () => void save(),
                    )
                  }
                />
              )}
            </Section>
          )}
          {blocked === "conflict" && (
            <Section title="Recovery">
              <Action
                label="Reload event (discard changes)"
                onPress={() =>
                  confirm("Reload this event?", "Your changes will be discarded.", () => reload?.())
                }
              />
            </Section>
          )}
        </FormBody>
        <FormSaveSpace />
        {compact ? (
          <BottomRight>
            <CalendarPill label="Add event" disabled={unready} onPress={() => void save()} />
          </BottomRight>
        ) : (
          <FormSave
            label={event ? "Save changes" : sheet ? "Add to calendar" : "Create event"}
            workspace="calendar"
            disabled={unready}
            onPress={() => void save()}
          />
        )}
      </View>
    </SettingsAccentProvider>
  );
}
