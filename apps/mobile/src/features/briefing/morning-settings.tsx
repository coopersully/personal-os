import { Section, ToggleRow } from "../../components/forms/form-rows";
import { SectionNote } from "../../components/forms/section-content";
import { useFinancePush } from "../notifications/finance-push-provider";
import { ProfileTime } from "../settings/profile-time";
import {
  todaySetupAvailable,
  useDecisionAlertsChange,
  useMorningBriefing,
  useMorningBriefingChange,
  useTodaySetup,
} from "./setup-data";

/**
 * The daily morning briefing: a switch and a time. Each change autosaves; a confirmed save is
 * silent and a failure restores the saved value with one Sonner error.
 */
export function MorningBriefingSettings() {
  const briefing = useMorningBriefing();
  const change = useMorningBriefingChange();
  const push = useFinancePush();
  if (!briefing || !todaySetupAvailable()) return null;
  // The briefing goes to iPhones registered for Finance or Mail notifications.
  const unreachable = !!push && !push.enabled && !push.mailEnabled;
  return (
    <Section title="Morning briefing">
      <ToggleRow
        label="Morning briefing"
        icon="today"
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
      {unreachable && (
        <SectionNote>Turn on Finances or Mail alerts to get it on this iPhone.</SectionNote>
      )}
    </Section>
  );
}

/**
 * One alert when a choice in Today is about to close. Choices come from an agent, so the switch
 * appears only once one is added. It autosaves like the briefing above it.
 */
export function DecisionAlertSettings() {
  const setup = useTodaySetup().data;
  const change = useDecisionAlertsChange();
  if (!setup?.decisionAlerts || !todaySetupAvailable()) return null;
  if (!setup.decisionAlerts.enabled && !Object.values(setup.agents).some(Boolean)) return null;
  return (
    <Section title="Decisions">
      <ToggleRow
        label="Before one runs out"
        icon="today"
        value={change.isPending ? change.variables : setup.decisionAlerts.enabled}
        onChange={(enabled) => change.mutate(enabled)}
      />
    </Section>
  );
}
