import { useState } from "react";
import { actionToast } from "../../components/action-toast";
import { SectionNote } from "../../components/forms/section-content";
import { useWorkspaceAccess } from "../../navigation/access";
import { FormBody, Section, ToggleRow } from "../tasks/ui";
import {
  setShowAmountsWhenLocked,
  showAmountsWhenLocked,
} from "../widgets/finance-widget-settings";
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

/**
 * Widgets and Siri on iPhone: what a locked phone may show, and briefing automations. An account
 * without Today keeps only the Finances parts.
 */
export function WidgetsSettingsScreen() {
  const { full } = useWorkspaceAccess();
  const [showTitles, setShowTitles] = useState(showTitlesOnLockScreen);
  const [showSteps, setShowSteps] = useState(showRitualStepsOnLockScreen);
  const [showAmounts, setShowAmounts] = useState(showAmountsWhenLocked);
  return (
    <FormBody>
      <Section title="Lock Screen">
        {full && (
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
        )}
        <ToggleRow
          label="Show amounts when locked"
          detail="Off: Finances widgets and Siri give only the verdict while your iPhone is locked."
          value={showAmounts}
          onChange={(value) => {
            if (setShowAmountsWhenLocked(value)) setShowAmounts(value);
            else
              actionToast("Couldn’t change lock screen amounts").error(
                "Open nohmi again after it finishes setting up widgets.",
              );
          }}
        />
        {full && (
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
        )}
      </Section>
      <Section title="Siri">
        {full && (
          <SectionNote>
            Say “What needs me today in nohmi?”, “Play my nohmi briefing” or “Add to nohmi”. Siri
            reads only; answer yes or no in the app or the medium widget.
          </SectionNote>
        )}
        <SectionNote>
          For money, say “Am I okay in nohmi?”, “How much do I have left in nohmi?” or “Can I afford
          this in nohmi?”. Siri never moves money or changes a budget.
        </SectionNote>
      </Section>
      {(full ? briefingAutomations : []).map((automation) => (
        <Section key={automation.title} title={automation.title}>
          <SectionNote selectable>{automation.steps}</SectionNote>
        </Section>
      ))}
    </FormBody>
  );
}
