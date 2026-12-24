import type { PersonalOsApiClient } from "@personal-os/api-client";
import {
  type RitualStep,
  type RitualStepSource,
  ritualSourceLabels,
  ritualStepSources,
  ritualStepType,
} from "@personal-os/domain";
import { ScrollView, View } from "react-native";
import { EnumChoice } from "../../components/forms/enum-choice";
import { SectionNote } from "../../components/forms/form-rows";
import { MoreOptions } from "../../components/forms/more-options";
import { Modal } from "../../components/modal";
import { SheetHeader } from "../../components/sheet-header";
import { spacing, useTheme } from "../../theme";
import { Action, Field, Section, ToggleRow } from "../goals/controls";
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
  return [
    { label: "None", value: "" },
    ...minutes
      .sort((left, right) => left - right)
      .map((value) => ({ label: `${value} min`, value: String(value) })),
  ];
}

/** What a step asks for, in the words the person would use. */
const answers: Record<RitualStep["kind"], string> = {
  checkbox: "Check it off",
  short_text: "Write a line",
  time: "Pick a time",
  date: "Pick a date",
  number: "Enter a number",
  multiple_choice: "Choose one",
};

/** One line under a step's name: what it asks or shows, and anything set apart from the usual. */
export function stepSummary(step: RitualStep, phone = false) {
  const type = ritualStepType(step);
  if (phone)
    return [
      step.timerMinutes
        ? `Timer, ${step.timerMinutes === 1 ? "1 minute" : `${step.timerMinutes} minutes`}`
        : type !== "ask" && step.source
          ? `${type === "show" ? "Shows" : "Decide"}: ${ritualSourceLabels[step.source]}`
          : step.suggest === "today.tasks"
            ? "Choose from To-do"
            : answers[step.kind],
      step.optional && "optional",
      step.days && daysLabel(step.days),
    ]
      .filter(Boolean)
      .join(", ");
  return [
    type === "ask" || !step.source
      ? answers[step.kind]
      : `${type === "show" ? "Shows" : "Decide"}: ${ritualSourceLabels[step.source]}`,
    step.timerMinutes && `${step.timerMinutes} min`,
    step.optional && "Optional",
    step.days && daysLabel(step.days),
  ]
    .filter(Boolean)
    .join(" · ");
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
  const type = ritualStepType(step);
  const asks = type === "ask";
  const logs = asks && (step.kind === "checkbox" || step.kind === "number");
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
              label="What it does"
              value={type}
              options={[
                { label: "Asks me something", value: "ask" },
                { label: "Shows me something", value: "show" },
                { label: "Helps me decide", value: "decide" },
              ]}
              onChange={(value) =>
                onChange(
                  value === "ask"
                    ? { type: undefined, source: undefined }
                    : {
                        type: value as "show" | "decide",
                        source: ritualStepSources[value as "show" | "decide"][0],
                        kind: "checkbox",
                        options: undefined,
                        trackerId: undefined,
                      },
                )
              }
            />
            {asks ? (
              <EnumChoice
                disabled={disabled}
                label="How I answer"
                value={step.kind}
                options={Object.entries(answers).map(([value, label]) => ({ value, label }))}
                onChange={(value) =>
                  // A link only fits one answer kind, so changing the kind clears it.
                  onChange({ kind: value as RitualStep["kind"], trackerId: undefined })
                }
              />
            ) : (
              <EnumChoice
                disabled={disabled}
                label={type === "show" ? "Shows" : "Decides on"}
                value={step.source ?? ""}
                options={ritualStepSources[type].map((source) => ({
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
          <MoreOptions
            open={
              !!step.optional ||
              !!step.days ||
              !!step.timerMinutes ||
              !!step.trackerId ||
              !!step.suggest
            }
          >
            <Section>
              <DaySelection
                disabled={disabled}
                label="Days"
                value={step.days}
                onChange={(days) => onChange({ days })}
              />
              <ToggleRow
                label="Optional"
                value={step.optional ?? false}
                onChange={(optional) => onChange({ optional })}
                disabled={disabled}
              />
              {asks && step.kind === "checkbox" && (
                <EnumChoice
                  disabled={disabled}
                  label="Timer"
                  value={String(step.timerMinutes ?? "")}
                  options={timerChoices(step.timerMinutes)}
                  onChange={(value) =>
                    onChange({ timerMinutes: value ? Number(value) : undefined })
                  }
                />
              )}
              {asks && step.kind === "short_text" && (
                <ToggleRow
                  label="Pick from today’s tasks"
                  value={step.suggest === "today.tasks"}
                  onChange={(on) => onChange({ suggest: on ? "today.tasks" : undefined })}
                  disabled={disabled}
                />
              )}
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
