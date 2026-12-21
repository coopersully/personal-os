import type { Calendar } from "@personal-os/domain";
import { useEffect, useRef, useState } from "react";
import { actionToast } from "../../components/action-toast";
import { EnumChoice } from "../../components/forms/enum-choice";
import { Action, Field, Section } from "../../components/forms/form-rows";
import { SectionNote } from "../../components/forms/section-content";
import { draftSpan, type EventDraft } from "./event-draft";
import {
  applySafeTemplate,
  comparison,
  type PlaceMeaning,
  quickEntry,
  quickEntryAmbiguity,
  reminderOffsets,
  type SafeEventTemplate,
  safeTemplate,
} from "./quick-entry";
import { readTemplate, writeTemplate } from "./safe-template-store";

export function QuickEntryPanel({
  draft,
  accountZone,
  calendars,
  owner,
  locked,
  onChange,
  onInputEdit,
}: {
  draft: EventDraft;
  accountZone: string;
  calendars: Calendar[];
  owner: string | undefined;
  locked: boolean;
  onChange: (draft: EventDraft) => void;
  onInputEdit: () => void;
}) {
  const [text, setText] = useState("");
  const [meaning, setMeaning] = useState<PlaceMeaning | null>(null);
  const [offsets, setOffsets] = useState("");
  useEffect(() => {
    setOffsets(draft.reminderMinutes?.join(", ") ?? "");
  }, [draft.reminderMinutes]);
  const [saved, setSaved] = useState<{ owner: string; template: SafeEventTemplate } | null>(null);
  const revision = useRef(0);
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    const requested = revision.current;
    if (owner)
      void readTemplate(owner)
        .then((template) => {
          if (active && revision.current === requested && template) setSaved({ owner, template });
        })
        .catch(() => {
          if (active && revision.current === requested)
            actionToast("Couldn’t load your template.").error(
              "Your draft is still here. You can keep a new template to retry.",
            );
        });
    return () => {
      active = false;
    };
  }, [owner]);
  const template = saved && saved.owner === owner ? saved.template : null;
  const ambiguity = quickEntryAmbiguity(text);
  return (
    <>
      <Section title="Quick entry">
        <Field
          label="Event in words"
          value={text}
          onChangeText={(value) => {
            onInputEdit();
            setText(value);
            setMeaning(null);
          }}
          placeholder="dentist Tuesday 2–3 pm in London"
          editable={!locked}
        />
        {!!ambiguity && (
          <EnumChoice
            label={`${ambiguity} means`}
            icon="location"
            value={meaning}
            options={[
              { value: "place", label: "Place · use my clock" },
              { value: "clock", label: "Clock" },
              { value: "both", label: "Place and clock" },
            ]}
            disabled={locked}
            onChange={(value) => setMeaning(value as PlaceMeaning)}
          />
        )}
        {!!text && (
          <Action
            label="Preview entry"
            disabled={locked || (!!ambiguity && !meaning)}
            onPress={() => {
              const parsed = quickEntry(
                text,
                new Date(),
                accountZone,
                meaning ?? undefined,
                draft.startDate,
              );
              if (!parsed) {
                actionToast("Couldn’t read this entry.").error(
                  "Use a weekday and a time range ending in am or pm; optionally add a place or IANA zone. Your draft is still here.",
                );
                return;
              }
              const {
                startInstant: _start,
                endInstant: _end,
                automaticDurationMinutes: _duration,
                ...base
              } = draft;
              onChange({ ...base, ...parsed });
              actionToast("Draft updated").success(
                "Review the dates, zone and availability before saving.",
              );
            }}
          />
        )}
      </Section>
      <Section title="Safe template">
        {(calendars.find((calendar) => calendar.id === draft.calendarId)?.provider === "local" ||
          !!draft.reminderMinutes?.length) && (
          <Field
            label="Reminder offsets in minutes"
            value={offsets}
            placeholder="10, 30"
            editable={!locked}
            onChangeText={(value) => {
              setOffsets(value);
              onInputEdit();
            }}
          />
        )}
        <Action
          label="Apply reminder offsets"
          disabled={locked}
          onPress={() => {
            const values = reminderOffsets(offsets);
            if (
              values?.length &&
              calendars.find((calendar) => calendar.id === draft.calendarId)?.provider !== "local"
            ) {
              actionToast("Reminders aren’t supported here.").error(
                "Choose a local calendar. Your draft is still here.",
              );
              return;
            }
            if (!values) {
              actionToast("Use valid reminder minutes.").error(
                "Enter up to ten whole numbers between 0 and 40320.",
              );
              return;
            }
            onChange({ ...draft, reminderMinutes: values });
            actionToast("Draft reminders updated").success();
          }}
        />
        <Action
          label="Save safe template"
          disabled={locked || !owner || saving}
          onPress={() => {
            if (savingRef.current) return;
            if (
              !calendars.some((calendar) => calendar.id === draft.calendarId && calendar.isWritable)
            ) {
              actionToast("Template calendar is unavailable.").error(
                "Your previous template and draft are still here.",
              );
              return;
            }
            if (
              draft.reminderMinutes?.length &&
              calendars.find((calendar) => calendar.id === draft.calendarId)?.provider !== "local"
            ) {
              actionToast("Reminders aren’t supported here.").error(
                "Choose a local calendar. Your draft is still here.",
              );
              return;
            }
            const candidate = safeTemplate(draft, accountZone);
            if (!owner || !candidate) {
              actionToast("Choose a valid timed draft first.").error();
              return;
            }
            revision.current += 1;
            savingRef.current = true;
            setSaving(true);
            const id = actionToast("Saving template…").loading();
            void writeTemplate(owner, candidate)
              .then(() => {
                setSaved({ owner, template: candidate });
                actionToast("Template saved").success({
                  id,
                  description:
                    "Only duration, calendar and reminder offsets are included on this device.",
                });
              })
              .catch(() =>
                actionToast("Couldn’t save template.").error({
                  id,
                  description: "Your draft is still here. Try again.",
                }),
              )
              .finally(() => {
                savingRef.current = false;
                setSaving(false);
              });
          }}
        />
        {!!template && (
          <Action
            label={`Apply template · ${template.durationMinutes} minutes`}
            disabled={locked}
            onPress={() => {
              if (
                !calendars.some(
                  (calendar) => calendar.id === template.calendarId && calendar.isWritable,
                )
              ) {
                actionToast("Template calendar is unavailable.").error(
                  "Your draft is still here. Choose a writable calendar.",
                );
                return;
              }
              const next = applySafeTemplate(draft, template, accountZone);
              if (!next) {
                actionToast("Choose a valid timed draft first.").error("Your draft is still here.");
                return;
              }
              onChange(next);
              actionToast("Template applied").success("Review this draft before saving.");
            }}
          />
        )}
        <SectionNote>
          Templates stay on this device for this account. Titles, places, notes, guests and meeting
          credentials are excluded.
        </SectionNote>
      </Section>
    </>
  );
}

export function ZoneComparison({
  draft,
  accountZone,
  provider,
}: {
  draft: EventDraft;
  accountZone: string;
  provider: Calendar["provider"];
}) {
  const [zone, setZone] = useState(
    accountZone === "Europe/London" ? "America/New_York" : "Europe/London",
  );
  const span = draftSpan(draft, provider, accountZone);
  if (draft.allDay) return null;
  return (
    <Section title="Compare clocks">
      <EnumChoice
        label="Comparison zone"
        icon="clock"
        value={zone}
        options={[...new Set([accountZone, "Europe/London", "America/New_York", "Asia/Tokyo"])].map(
          (value) => ({ value, label: value }),
        )}
        onChange={setZone}
      />
      {span ? (
        <>
          <SectionNote>{comparison(span, accountZone)}</SectionNote>
          <SectionNote>{comparison(span, zone)}</SectionNote>
          <SectionNote>{`${(Date.parse(span.endsAt) - Date.parse(span.startsAt)) / 60_000} minutes`}</SectionNote>
        </>
      ) : (
        <SectionNote>
          Choose valid times and any repeated-hour occurrence to compare both dates.
        </SectionNote>
      )}
    </Section>
  );
}
