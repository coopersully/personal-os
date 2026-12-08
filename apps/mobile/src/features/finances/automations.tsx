import { router } from "expo-router";
import { useState } from "react";
import { Action, Actions, Group } from "../../components/forms/form-rows";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { clock, relative, zoneName } from "../../components/when";
import { TextRow } from "./account-editor";
import {
  type AutomationAction,
  AutomationBinding,
  type HostStatus,
  useAutomationWrite,
} from "./automation-registration";
import { useFinance, useFinanceRead } from "./data";
import { confirmChoice } from "./goal-confirm";
import {
  activeHosts,
  HostFireToken,
  HostInstructions,
  HostWaitingWork,
  takesFireToken,
} from "./host-controls";
import { Card, Copy, FinanceRow, FinanceScreen, ReadState, Section } from "./ui";

const stateLabels: Record<HostStatus["schedule"]["state"], string> = {
  setup_pending: "Setup pending",
  active: "Active",
  paused: "Paused",
  cancelled: "Cancelled",
  revoked: "Revoked",
};

/** "in 3h" or "5 min ago"; a time the host never reported says so. */
function when(value: string | null) {
  return value ? relative(value) : "Not reported";
}
function times(values: string[]) {
  const spoken = values.map(clock);
  return spoken.length <= 2
    ? spoken.join(" and ")
    : `${spoken.slice(0, -1).join(", ")} and ${spoken.at(-1)}`;
}
function every(minutes: number) {
  if (minutes % 1440 === 0) return minutes === 1440 ? "Every day" : `Every ${minutes / 1440} days`;
  if (minutes % 60 === 0) return minutes === 60 ? "Every hour" : `Every ${minutes / 60} hours`;
  return `Every ${minutes} minutes`;
}
function cadence({ hostSurface, trigger }: HostStatus["schedule"]) {
  const host = hostSurface === "codex_desktop" ? "Codex desktop" : "Claude routine";
  return `${host} · ${
    trigger.type === "recurring"
      ? every(trigger.recurrence.everyMinutes)
      : trigger.type === "scheduled"
        ? `${trigger.localTimes.length === 2 ? "Twice a day" : "Daily"} at ${times(trigger.localTimes)} ${zoneName(trigger.timeZone)}`
        : "Runs when its trigger fires"
  }`;
}
/** What the person can do about the state the server reports; the host itself is theirs to fix. */
function cause({ schedule, health, connectionAvailable }: HostStatus) {
  if (connectionAvailable === false) return "The original host connection is unavailable.";
  if (health.state === "overdue")
    return "This host missed its expected check-in. Check that the external job is enabled and connected.";
  if (health.state === "paused")
    return "This registration is paused. Resume the external job in the host.";
  if (health.state === "unknown")
    return "The host has not reported its next expected check-in. Check its schedule in the host.";
  if (schedule.state === "setup_pending")
    return "Finish setup in the external host, then enter its identifier here.";
  if (schedule.state === "cancelled" || schedule.state === "revoked")
    return "This registration no longer accepts runs.";
  return null;
}

function Automation({
  status,
  pending,
  perform,
}: {
  status: HostStatus;
  pending: boolean;
  perform: AutomationAction;
}) {
  const { api } = useFinance();
  const { schedule, health } = status;
  /** The name being typed; `null` while the name is not being edited. */
  const [name, setName] = useState<string | null>(null);
  const [binding, setBinding] = useState(false);
  const [tokenOpen, setTokenOpen] = useState(false);
  const live = schedule.state === "active" || schedule.state === "paused";
  const waiting = schedule.state === "setup_pending";
  const reason = cause(status);
  const label = name?.trim() ?? "";

  function stop() {
    confirmChoice({
      title: live ? "Remove this registration?" : "Cancel this setup?",
      message: live
        ? "Future dispatch and acceptance under this registration will stop. History stays available. Remove the external job in its host separately."
        : "This registration will stop waiting for a host job. History stays available.",
      cancel: live ? "Keep registration" : "Keep setup",
      accept: live ? "Remove registration" : "Cancel setup",
      destructive: live,
      onAccept: () =>
        void perform(
          () =>
            schedule.state === "setup_pending"
              ? api.cancelAutomationHostSchedule(schedule.id, {
                  expectedVersion: schedule.version,
                  expectedState: "setup_pending",
                })
              : api.revokeAutomationHostSchedule(schedule.id, {
                  expectedVersion: schedule.version,
                  expectedState: schedule.state as "active" | "paused",
                }),
          live ? "Registration removed. Stop the external job in its host." : "Setup cancelled.",
        ),
    });
  }

  return (
    <Section title={schedule.label}>
      <Card rows>
        <FinanceRow title="State" value={stateLabels[schedule.state]} icon="info" />
        <FinanceRow
          title="Next"
          value={
            health.state === "overdue" && health.nextExpectedAt
              ? `Due ${relative(health.nextExpectedAt)}`
              : when(health.nextExpectedAt)
          }
          valueTone={health.state === "overdue" ? "attention" : undefined}
          icon="calendar"
        />
        <FinanceRow title="Last run" value={when(health.lastObservedAt)} icon="history" />
      </Card>
      <Copy secondary>{cadence(schedule)}</Copy>
      {reason && <Copy secondary>{reason}</Copy>}
      {name !== null && (
        <>
          <Group>
            <TextRow
              label="Name"
              value={name}
              onChangeText={setName}
              editable={!pending}
              maxLength={100}
              placeholder="Required"
            />
          </Group>
          <Actions inset={false}>
            <Action label="Cancel" disabled={pending} onPress={() => setName(null)} />
            <Action
              label="Save name"
              disabled={pending || !label || label === schedule.label}
              onPress={() =>
                void perform(
                  () =>
                    api.updateAutomationHostSchedule(schedule.id, {
                      expectedVersion: schedule.version,
                      label,
                    }),
                  "Automation name saved.",
                ).then((outcome) => {
                  if (outcome === "saved") setName(null);
                })
              }
            />
          </Actions>
        </>
      )}
      <HostInstructions status={status} pending={pending} perform={perform} />
      {(live || waiting) && (
        <Card rows>
          {name === null && (
            <FinanceRow
              title="Rename"
              icon="edit"
              accessibilityHint={`Changes the name of ${schedule.label}`}
              disabled={pending}
              onPress={() => setName(schedule.label)}
            />
          )}
          {waiting && !binding && (
            <FinanceRow
              title="Connect the host job"
              subtitle="Enter the automation ID the host shows"
              icon="settings"
              disabled={pending}
              onPress={() => setBinding(true)}
            />
          )}
          {takesFireToken(schedule) && !tokenOpen && (
            <FinanceRow
              title="Trigger token"
              subtitle="Lets nohmi start this routine for answers and texts"
              icon="settings"
              disabled={pending}
              onPress={() => setTokenOpen(true)}
            />
          )}
        </Card>
      )}
      {tokenOpen && (
        <HostFireToken
          schedule={schedule}
          pending={pending}
          perform={perform}
          onClose={() => setTokenOpen(false)}
        />
      )}
      {binding && waiting && (
        <AutomationBinding
          status={status}
          pending={pending}
          perform={perform}
          onClose={() => setBinding(false)}
        />
      )}
      {(live || waiting) && (
        <Card rows>
          <FinanceRow
            title={live ? "Remove registration" : "Cancel setup"}
            subtitle={
              live
                ? "nohmi stops accepting runs from this host. Stop the job in the host too."
                : "nohmi stops waiting for this host job"
            }
            icon={live ? "trash" : "cancel"}
            destructive
            accessibilityHint={`${live ? "Removes the registration" : "Cancels the setup"} of ${schedule.label}`}
            disabled={pending}
            onPress={stop}
          />
        </Card>
      )}
    </Section>
  );
}

/**
 * The hosts registered to run Finance maintenance. The host owns its schedule; this screen shows
 * what nohmi expects and has observed, and changes only nohmi's own record of the registration.
 */
export function FinanceAutomationsScreen() {
  const schedules = useFinanceRead(["automation-schedules"], (api) =>
    api.listAutomationHostSchedules(),
  );
  const { pending, perform } = useAutomationWrite();
  return (
    <FinanceScreen title="Automations">
      <SettingsAccentProvider workspace="finances">
        <Copy secondary>
          Your host runs on its own schedule. nohmi records what to expect; create, change or stop
          the job in the host itself.
        </Copy>
        <Card rows>
          <FinanceRow
            title="Register automation"
            subtitle="Declare the schedule a host is expected to keep"
            icon="add"
            onPress={() => router.push("/finance-automation-new")}
          />
        </Card>
        <ReadState query={schedules}>
          {schedules.data?.length === 0 && (
            <Copy secondary>No Finance automations registered.</Copy>
          )}
          {schedules.data?.map((status) => (
            <Automation
              key={status.schedule.id}
              status={status}
              pending={pending}
              perform={perform}
            />
          ))}
          <HostWaitingWork
            hosts={activeHosts(schedules.data)}
            pending={pending}
            perform={perform}
          />
        </ReadState>
      </SettingsAccentProvider>
    </FinanceScreen>
  );
}
