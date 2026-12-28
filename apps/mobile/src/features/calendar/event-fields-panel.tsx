import type { Calendar } from "@personal-os/domain";
import { EnumChoice } from "../../components/forms/enum-choice";
import { Action, Section, SectionNote } from "../../components/forms/form-rows";
import { MoreOptions } from "../../components/forms/more-options";
import type { EventDraft } from "./event-draft";
import { reminderLabel } from "./logic";

const reminderChoices = [0, 5, 10, 30, 60, 1_440];

/** Whether the draft holds choices only a nohmi calendar can keep. */
export function hasLocalOptions(draft: EventDraft) {
  return (
    draft.transparency === "free" ||
    (!!draft.visibility && draft.visibility !== "default") ||
    (!!draft.eventType && draft.eventType !== "default") ||
    !!draft.reminderMinutes?.length
  );
}

/** Only the options the chosen calendar supports; a connected calendar's stay with its provider. */
export function EventFieldsPanel({
  draft,
  calendar,
  editing,
  locked,
  open = false,
  onChange,
}: {
  draft: EventDraft;
  calendar: Calendar | undefined;
  editing: boolean;
  locked: boolean;
  /** Already behind the page's own More options. */
  open?: boolean;
  onChange: (change: Partial<EventDraft>) => void;
}) {
  if (calendar?.provider !== "local") {
    if (editing || !hasLocalOptions(draft)) return null;
    return (
      <Section title="More options">
        <SectionNote>
          {`Reminders, visibility and event types only work on a nohmi calendar${calendar ? `, not ${calendar.name}` : ""}.`}
        </SectionNote>
        <Action
          label="Clear these options"
          disabled={locked}
          onPress={() =>
            onChange({
              transparency: "busy",
              visibility: "default",
              eventType: "default",
              reminderMinutes: [],
            })
          }
        />
      </Section>
    );
  }
  const reminders = draft.reminderMinutes ?? [];
  const reminder =
    reminders.length === 0
      ? "none"
      : reminders.length === 1 && reminderChoices.includes(reminders[0] as number)
        ? String(reminders[0])
        : null;
  return (
    <MoreOptions open={open || hasLocalOptions(draft)}>
      <Section title={open ? "Options" : "More options"}>
        <EnumChoice
          label="Reminder"
          icon="notification"
          value={reminder}
          // An agent or another client can set several; they stay until one is chosen here.
          valueLabel={reminder === null ? reminders.map(reminderLabel).join(" · ") : undefined}
          disabled={locked}
          options={[
            { value: "none", label: "None" },
            ...reminderChoices.map((minutes) => ({
              value: String(minutes),
              label: reminderLabel(minutes),
            })),
          ]}
          onChange={(value) =>
            onChange({ reminderMinutes: value === "none" ? [] : [Number(value)] })
          }
        />
        <EnumChoice
          label="Show time as"
          pair
          value={draft.transparency ?? "busy"}
          disabled={locked}
          options={[
            { value: "busy", label: "Busy" },
            { value: "free", label: "Free" },
          ]}
          onChange={(value) => onChange({ transparency: value as "busy" | "free" })}
        />
        <EnumChoice
          label="Visibility"
          value={draft.visibility ?? "default"}
          disabled={locked}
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
          disabled={locked}
          options={[
            { value: "default", label: "Standard" },
            { value: "focus", label: "Focus" },
            { value: "out_of_office", label: "Out of office" },
          ]}
          onChange={(value) =>
            onChange({ eventType: value as "default" | "focus" | "out_of_office" })
          }
        />
      </Section>
    </MoreOptions>
  );
}
