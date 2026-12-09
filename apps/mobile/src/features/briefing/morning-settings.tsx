import { Section, ToggleRow } from "../../components/forms/form-rows";
import { SectionNote } from "../../components/forms/section-content";
import { useFinancePush } from "../notifications/finance-push-provider";
import { ProfileTime } from "../settings/profile-time";
import { todaySetupAvailable, useMorningBriefingChange, useTodaySetup } from "./setup-data";

/**
 * The daily morning briefing: a switch and a time. Each change autosaves; a confirmed save is
 * silent and a failure restores the saved value with one Sonner error.
 */
export function MorningBriefingSettings() {
  const setup = useTodaySetup();
  const change = useMorningBriefingChange();
  const push = useFinancePush();
  const briefing = setup.data?.morningBriefing;
  if (!briefing || !todaySetupAvailable()) return null;
  // The briefing goes to iPhones registered for Finance or Mail notifications.
  const unreachable = !!push && !push.enabled && !push.mailEnabled;
  return (
    <Section title="Morning briefing">
      <ToggleRow
        label="Morning briefing"
        icon="today"
        detail="One notification every morning, quiet days included"
        value={briefing.enabled}
        onChange={(enabled) => change.mutate({ enabled })}
      />
      {briefing.enabled && (
        <ProfileTime
          label="Time"
          value={briefing.minute}
          onChange={(minute) => {
            // A partly typed time is not a time; nothing is saved until it is one.
            if (Number.isInteger(minute)) change.mutate({ minute });
          }}
        />
      )}
      <SectionNote>
        {unreachable
          ? "Turn on Finance or Mail notifications above to get it on this iPhone."
          : "Uses your planning time zone. The lock screen shows counts only, never titles."}
      </SectionNote>
    </Section>
  );
}
