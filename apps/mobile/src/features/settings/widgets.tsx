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
import { LockScreenPreview } from "./previews";

/**
 * iOS does not let an app create personal automations, so nohmi explains the two the briefing
 * contract offers; each runs the "Play my nohmi briefing" shortcut the app registers.
 */
export const briefingAutomations = [
  {
    title: "Play the briefing after your alarm",
    steps:
      "Shortcuts › Automation › New Automation › Alarm › Is Stopped › Run Immediately › add Play my nohmi briefing.",
  },
  {
    title: "Play the briefing in the car",
    steps:
      "Shortcuts › Automation › New Automation › CarPlay › Connects › Run Immediately › add Play my nohmi briefing.",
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
      <Section title="While locked, show">
        <LockScreenPreview
          titles={showTitles}
          amounts={showAmounts}
          steps={showSteps}
          full={full}
        />
        {full && (
          <ToggleRow
            label="Titles"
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
          label="Amounts"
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
            label="Ritual steps"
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
      <Section title="Ask Siri">
        {full && (
          <SectionNote>
            “What needs me today in nohmi?”{"\n"}“Play my nohmi briefing”{"\n"}“Add to nohmi”
          </SectionNote>
        )}
        <SectionNote>
          “Am I okay in nohmi?”{"\n"}“How much do I have left in nohmi?”{"\n"}“Can I afford this in
          nohmi?”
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
