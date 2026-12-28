import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  type RitualStep,
  type RitualStepSource,
  ritualSourceLabels,
  ritualStepSources,
  ritualStepWay,
} from "@personal-os/domain";
import { ScrollView, View } from "react-native";
import { EnumChoice } from "../../components/forms/enum-choice";
import { SectionNote } from "../../components/forms/form-rows";
import { MoreOptions } from "../../components/forms/more-options";
import { Modal } from "../../components/modal";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme } from "../../theme";
import { Action, Field, Section } from "../goals/controls";
import { DaySelection, daysLabel } from "./day-selection";

type Tracker = Awaited<ReturnType<PersonalOsApiClient["listTrackers"]>>["trackers"][number];

/**
 * Trackers a step can log to: a checkbox logs yes/no and a number logs a numeric measure.
 * Archived and private trackers are never offered; the current link stays listed so it reads.
 */
export function trackerChoices(step: RitualStep, trackers: readonly Tracker[]) {
  const fits = (tracker: Tracker) =>
    step.kind === "checkbox"
      ? tracker.kind === "yes_no"
      : step.kind === "number" && tracker.kind !== "yes_no" && tracker.kind !== "text";
  return trackers.filter(
    (tracker) =>
      tracker.id === step.trackerId ||
      (!tracker.archived && !tracker.sensitive && !tracker.historicalSensitive && fits(tracker)),
  );
}
/** Common lengths, plus the saved one when it is something else. */
export function timerChoices(current?: number) {
  const minutes = [1, 2, 5, 10, 15, 20, 30, 45, 60];
  if (current && !minutes.includes(current)) minutes.push(current);
  return minutes
    .sort((left, right) => left - right)
    .map((value) => ({ label: `${value} min`, value: String(value) }));
}

/** Each way a step can be done, in the words the person would use, and what choosing it saves. */
const ways = {
  check: { label: "Check it off", set: { kind: "checkbox" } },
  pick: { label: "Pick from To-do", set: { kind: "short_text", suggest: "today.tasks" } },
  rate: { label: "Rate it", set: { kind: "number", suggest: "rating" } },
  write: { label: "Write or talk", set: { kind: "short_text" } },
  time: { label: "Time it", set: { kind: "checkbox", timerMinutes: 5 } },
  sort: { label: "Sort today’s tasks", set: { kind: "short_text", suggest: "today.sort" } },
  look_ahead: { label: "Look at tomorrow", set: { kind: "checkbox", suggest: "tomorrow" } },
  choose: { label: "Choose one", set: { kind: "multiple_choice" } },
  clock: { label: "Enter a time", set: { kind: "time" } },
  date: { label: "Enter a date", set: { kind: "date" } },
  number: { label: "Enter a number", set: { kind: "number" } },
  show: {
    label: "Read something",
    set: { kind: "checkbox", type: "show", source: ritualStepSources.show[0] },
  },
  decide: {
    label: "Decide on something",
    set: { kind: "checkbox", type: "decide", source: ritualStepSources.decide[0] },
  },
} satisfies Record<string, { label: string; set: Partial<RitualStep> }>;
type Way = keyof typeof ways;
function wayOf(step: RitualStep): Way {
  const way = ritualStepWay(step);
  if (way !== "enter") return way;
  return step.kind === "time" ? "clock" : step.kind === "date" ? "date" : "number";
}
/** What one way needs never carries over to another: a link, timer or source only fits its own. */
const fresh = {
  type: undefined,
  source: undefined,
  suggest: undefined,
  timerMinutes: undefined,
  options: undefined,
  trackerId: undefined,
} satisfies Partial<Record<keyof RitualStep, undefined>>;

/** One line under a step's name: how it is done, and on which days if not all of them. */
export function stepSummary(step: RitualStep) {
  const way = wayOf(step);
  const minutes = step.timerMinutes ?? 0;
  return [
    way === "time"
      ? `Timer, ${minutes === 1 ? "1 minute" : `${minutes} minutes`}`
      : (way === "show" || way === "decide") && step.source
        ? `${way === "show" ? "Read" : "Decide"}: ${ritualSourceLabels[step.source]}`
        : ways[way].label,
    step.days && daysLabel(step.days),
  ]
    .filter(Boolean)
    .join(", ");
}

/** Everything about one step, on its own sheet. Changes go into the ritual's draft as they are made. */
export function StepSheet({
  step,
  index,
  count,
  trackers,
  disabled,
  onChange,
  onMove,
  onRemove,
  onClose,
}: {
  step: RitualStep;
  index: number;
  count: number;
  trackers: readonly Tracker[];
  disabled: boolean;
  onChange: (patch: Partial<RitualStep>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const t = useTheme();
  const way = wayOf(step);
  const logs = way === "check" || way === "time" || way === "number" || way === "rate";
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View accessibilityViewIsModal style={{ flex: 1, backgroundColor: t.canvas }}>
        <SheetHeader title={`Step ${index + 1} of ${count}`} label="Done" onClose={onClose} />
        <ScrollView
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: spacing.page, paddingBottom: spacing.xl * 2 }}
        >
          <Section>
            <Field
              disabled={disabled}
              label="Step name"
              value={step.label}
              autoFocus={!step.label}
              placeholder="Drink a glass of water"
              onChange={(label) => onChange({ label })}
            />
            <EnumChoice
              disabled={disabled}
              label="How do you want to do it?"
              value={way}
              options={Object.entries(ways).map(([value, { label }]) => ({ value, label }))}
              onChange={(value) =>
                value !== way && onChange({ ...fresh, ...ways[value as Way].set })
              }
            />
            {way === "time" && (
              <EnumChoice
                disabled={disabled}
                label="Timer"
                value={String(step.timerMinutes)}
                options={timerChoices(step.timerMinutes)}
                onChange={(value) => onChange({ timerMinutes: Number(value) })}
              />
            )}
            {(way === "show" || way === "decide") && (
              <EnumChoice
                disabled={disabled}
                label={way === "show" ? "Read" : "Decide on"}
                value={step.source ?? ""}
                options={ritualStepSources[way].map((source) => ({
                  label: ritualSourceLabels[source],
                  value: source,
                }))}
                onChange={(value) => onChange({ source: value as RitualStepSource })}
              />
            )}
            {step.kind === "multiple_choice" && (
              <Field
                disabled={disabled}
                label="Choices (one per line)"
                multiline
                placeholder={"Low\nHigh"}
                value={step.options?.join("\n") ?? ""}
                onChange={(value) => onChange({ options: value.split("\n") })}
              />
            )}
          </Section>
          <MoreOptions open={!!step.days || !!step.trackerId}>
            <Section>
              <DaySelection
                disabled={disabled}
                label="Days"
                value={step.days}
                onChange={(days) => onChange({ days })}
              />
              {logs && (
                <EnumChoice
                  disabled={disabled}
                  label="Counts toward a habit"
                  value={step.trackerId ?? ""}
                  options={[
                    { label: "None", value: "" },
                    ...trackerChoices(step, trackers).map((tracker) => ({
                      label: tracker.unit ? `${tracker.name} (${tracker.unit})` : tracker.name,
                      value: tracker.id,
                    })),
                  ]}
                  onChange={(value) => onChange({ trackerId: value || undefined })}
                />
              )}
              {logs && step.trackerId && (
                <SectionNote>
                  Each confirmed answer is logged once. Editing it corrects that entry.
                </SectionNote>
              )}
            </Section>
          </MoreOptions>
          <Section>
            <Action destructive disabled={disabled} onPress={onRemove}>
              Remove step
            </Action>
            <Action disabled={disabled || index === 0} onPress={() => onMove(-1)}>
              Move up
            </Action>
            <Action disabled={disabled || index === count - 1} onPress={() => onMove(1)}>
              Move down
            </Action>
          </Section>
        </ScrollView>
      </View>
    </Modal>
  );
}
