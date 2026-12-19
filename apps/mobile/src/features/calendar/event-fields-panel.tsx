import type { Calendar } from "@personal-os/domain";
import { EnumChoice } from "../../components/forms/enum-choice";
import { Action, Field, Section, SectionNote } from "../../components/forms/form-rows";
import type { EventDraft } from "./event-draft";
import { parseEventReminderMinutes } from "./event-fields";

/** Advanced metadata is editable only where the existing write boundary supports it. */
export function EventFieldsPanel({
  draft,
  calendar,
  editing,
  locked,
  onChange,
}: {
  draft: EventDraft;
  calendar: Calendar | undefined;
  editing: boolean;
  locked: boolean;
  onChange: (change: Partial<EventDraft>) => void;
}) {
  const local = calendar?.provider === "local";
  return (
    <Section title="Event options">
      {!local && (
        <SectionNote>
          These options can only be changed on a nohmi calendar. Connected calendar reminders and
          advanced options stay as they are. Edit them in the calendar provider.
        </SectionNote>
      )}
      {!local &&
        !editing &&
        (draft.transparency === "free" ||
          (draft.visibility && draft.visibility !== "default") ||
          (draft.eventType && draft.eventType !== "default")) && (
          <>
            <SectionNote>
              These draft options cannot be applied here. Return to a nohmi calendar or explicitly
              reset them before saving.
            </SectionNote>
            <Action
              label="Reset unsupported draft options"
              disabled={locked}
              onPress={() =>
                onChange({ transparency: "busy", visibility: "default", eventType: "default" })
              }
            />
          </>
        )}
      <EnumChoice
        label="Show time as"
        value={draft.transparency ?? "busy"}
        disabled={locked || !local}
        options={[
          { value: "busy", label: "Busy" },
          { value: "free", label: "Free" },
        ]}
        onChange={(value) => onChange({ transparency: value as "busy" | "free" })}
      />
      <EnumChoice
        label="Visibility"
        value={draft.visibility ?? "default"}
        disabled={locked || !local}
        options={[
          { value: "default", label: "Calendar default" },
          { value: "private", label: "Private" },
          { value: "public", label: "Public" },
        ]}
        onChange={(value) => onChange({ visibility: value as "default" | "private" | "public" })}
      />
      <EnumChoice
        label="Event type"
        value={draft.eventType ?? "default"}
        disabled={locked || !local}
        options={[
          { value: "default", label: "Standard" },
          { value: "focus", label: "Focus" },
          { value: "out_of_office", label: "Out of office" },
        ]}
        onChange={(value) =>
          onChange({ eventType: value as "default" | "focus" | "out_of_office" })
        }
      />
      {editing && local && (
        <Field
          label="Reminder minutes before"
          value={draft.reminderInput ?? draft.reminderMinutes?.join(", ") ?? ""}
          placeholder="10, 30"
          editable={!locked}
          onChangeText={(reminderInput) => {
            const parsed = parseEventReminderMinutes(reminderInput);
            onChange({ reminderInput, ...(parsed !== null && { reminderMinutes: parsed }) });
          }}
        />
      )}
      {local && (
        <SectionNote>
          Visibility is saved with this event. It does not publish or share it. Event type labels do
          not send responses or create automatic declines. Reminders are saved offsets, not
          confirmation that a device notification will appear. Guests, repeat rules, meeting links
          and attachments stay unchanged in this editor.
        </SectionNote>
      )}
    </Section>
  );
}
