import { useState } from "react";
import { actionToast } from "../../components/action-toast";
import { SectionNote } from "../../components/forms/section-content";
import { FormBody, Section, ToggleRow } from "../tasks/ui";
import { redrawRitualLiveActivity } from "../widgets/ritual-live-activity";
import {
  setShowRitualStepsOnLockScreen,
  setShowTitlesOnLockScreen,
  showRitualStepsOnLockScreen,
  showTitlesOnLockScreen,
} from "../widgets/today-widget-settings";

/**
 * iOS does not let an app create personal automations, so nohmi explains the two the briefing
 * contract offers; each runs the "Play my nohmi briefing" shortcut the app registers.
 */
export const briefingAutomations = [
  {
    title: "When your morning alarm stops",
    steps:
      "Shortcuts › Automation › New Automation › Alarm › Is Stopped (choose your wake-up alarm) › Run Immediately › add Play my nohmi briefing.",
  },
  {
    title: "When CarPlay connects on a weekday morning",
    steps:
      "Shortcuts › Automation › New Automation › CarPlay › Connects › Run Immediately › add Play my nohmi briefing. Add Time of Day and Day of Week checks if you only want it on weekday mornings.",
  },
] as const;

/** Widgets and Siri on iPhone: who may see titles on a locked phone, and briefing automations. */
export function WidgetsSettingsScreen() {
  const [showTitles, setShowTitles] = useState(showTitlesOnLockScreen);
  const [showSteps, setShowSteps] = useState(showRitualStepsOnLockScreen);
  return (
    <FormBody>
      <Section title="Lock Screen">
        <ToggleRow
          label="Show titles on lock screen"
          detail="Off: widgets and Siri give counts only while your iPhone is locked."
          value={showTitles}
          onChange={(value) => {
            if (setShowTitlesOnLockScreen(value)) setShowTitles(value);
            else
              actionToast("Couldn’t change lock screen titles").error(
                "Open nohmi again after it finishes setting up widgets.",
              );
          }}
        />
        <ToggleRow
          label="Show ritual steps on lock screen"
          detail="Off: your ritual shows only how many steps are left."
          value={showSteps}
          onChange={(value) => {
            if (setShowRitualStepsOnLockScreen(value)) {
              setShowSteps(value);
              void redrawRitualLiveActivity().then((hidden) => {
                if (!hidden)
                  actionToast("Steps may still show on your lock screen").error(
                    "Swipe the ritual away there to hide them now.",
                  );
              });
            } else
              actionToast("Couldn’t change ritual steps").error(
                "Open nohmi again after it finishes setting up widgets.",
              );
          }}
        />
      </Section>
      <Section title="Siri">
        <SectionNote>
          Say “What needs me today in nohmi?”, “Play my nohmi briefing” or “Add to nohmi”. Siri
          reads only; answer yes or no in the app or the medium widget.
        </SectionNote>
      </Section>
      {briefingAutomations.map((automation) => (
        <Section key={automation.title} title={automation.title}>
          <SectionNote selectable>{automation.steps}</SectionNote>
        </Section>
      ))}
    </FormBody>
  );
}
