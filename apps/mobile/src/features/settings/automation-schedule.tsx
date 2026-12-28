import {
  type AutomationAccess,
  type AutomationAccessLevel,
  type AutomationHostSurface,
  automationAccessLevelSchema,
  customAutomationWorkspaces,
} from "@personal-os/domain";
import { PlanningPicker } from "../../components/forms/planning-picker";
import { RowGroup, SectionTitle } from "../tasks/page-parts";
import { Choice } from "../tasks/ui";
import { agentNames, surfaceNames } from "./agent-activity";
import { surfaces } from "./agent-turn-on";
import { accessNames, monthDayOptions, repeatOptions, type When } from "./automation-look";
import { PageNote } from "./phone-page";

/** When an automation runs, where, and what it may use in nohmi. */
export function AutomationSchedule({
  when,
  onWhen,
  customLabel,
  surface,
  onSurface,
  access,
  onAccess,
  timeZone,
  disabled,
}: {
  when: When;
  onWhen: (when: When) => void;
  /** The schedule in words when the choices here can't say it. */
  customLabel?: string | undefined;
  surface: AutomationHostSurface;
  onSurface: (surface: AutomationHostSurface) => void;
  access: AutomationAccess;
  onAccess: (access: AutomationAccess) => void;
  timeZone: string;
  disabled: boolean;
}) {
  const timed = when.repeat !== "hour" && when.repeat !== "custom";
  return (
    <>
      <RowGroup>
        <Choice
          label="Repeats"
          icon="refresh"
          value={when.repeat}
          disabled={disabled}
          options={[
            ...(customLabel ? [{ value: "custom", label: customLabel }] : []),
            ...repeatOptions,
          ]}
          onChange={(repeat) => onWhen({ ...when, repeat })}
        />
        {when.repeat === "month" && (
          <Choice
            label="On"
            icon="calendar"
            value={String(when.monthDay)}
            disabled={disabled}
            options={monthDayOptions}
            onChange={(day) => onWhen({ ...when, monthDay: Number(day) })}
          />
        )}
        {timed && (
          <PlanningPicker
            label="At"
            mode="time"
            value={when.time}
            timeZone={timeZone}
            disabled={disabled}
            onChange={(time) => onWhen({ ...when, time })}
          />
        )}
        <Choice
          label="Runs in"
          icon="agent"
          value={surface}
          disabled={disabled}
          options={surfaces.map((value) => ({ value, label: surfaceNames[value] }))}
          onChange={(value) => onSurface(value as AutomationHostSurface)}
        />
      </RowGroup>
      <SectionTitle title="What it may use in nohmi" />
      <RowGroup>
        {customAutomationWorkspaces.map((key) => (
          <Choice
            key={key}
            label={agentNames[key]}
            icon={key}
            value={access[key]}
            disabled={disabled}
            options={automationAccessLevelSchema.options.map((value) => ({
              value,
              label: accessNames[value],
            }))}
            onChange={(value) => onAccess({ ...access, [key]: value as AutomationAccessLevel })}
          />
        ))}
      </RowGroup>
      <PageNote
        text={`It’s told to stay within this, and never to send a message, move money or delete anything. Other apps, like Notion, come from the connectors you have in ${surfaceNames[surface]}.`}
      />
    </>
  );
}
