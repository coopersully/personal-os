import { useState } from "react";
import { Alert, Platform, Share } from "react-native";
import { toast } from "sonner-native";
import { Action, Actions, Group } from "../../components/forms/form-rows";
import { day } from "../../components/when";
import { TextRow } from "./account-editor";
import type { AutomationAction, HostStatus } from "./automation-registration";
import { useFinance, useFinanceRead } from "./data";
import { confirmChoice } from "./goal-confirm";
import { Card, Copy, FinanceRow, Section } from "./ui";

type Schedule = HostStatus["schedule"];

/** Registrations that can take new work: active, with their host connection still there. */
export const activeHosts = (statuses: readonly HostStatus[] | undefined) =>
  (statuses ?? [])
    .filter(
      ({ schedule, connectionAvailable }) =>
        schedule.state === "active" && connectionAvailable !== false,
    )
    .map(({ schedule }) => schedule);

/** Asks which host should take the work, as a native list of their names. */
function chooseHost(title: string, hosts: readonly Schedule[], onChoose: (s: Schedule) => void) {
  if (Platform.OS === "web") {
    const [only] = hosts;
    if (only && globalThis.confirm(`${title}\n\n${only.label}`)) onChoose(only);
    return;
  }
  Alert.alert(title, undefined, [
    ...hosts.map((schedule) => ({ text: schedule.label, onPress: () => onChoose(schedule) })),
    { text: "Cancel", style: "cancel" as const },
  ]);
}

/**
 * The instructions this host runs with: the latest saved copy, shared to wherever the person
 * pastes it into the host, and a newer copy when nohmi's template has moved on.
 */
export function HostInstructions({
  status,
  pending,
  perform,
}: {
  status: HostStatus;
  pending: boolean;
  perform: AutomationAction;
}) {
  const { api } = useFinance();
  const { schedule, prompt } = status;
  if (!prompt || (schedule.state !== "active" && schedule.state !== "setup_pending")) return null;
  const latest = prompt.latestIssued;
  const share = async (text: string) => {
    try {
      await Share.share({ message: text });
    } catch {
      toast.error("Couldn’t open the share sheet. The instructions are still saved.");
    }
  };
  return (
    <Card rows>
      <FinanceRow
        title="Host instructions"
        subtitle={
          latest
            ? `Version ${latest.templateVersion}, saved ${day(latest.issuedAt)}`
            : "None saved yet"
        }
        value={prompt.upgradeAvailable ? "Update ready" : undefined}
        valueTone={prompt.upgradeAvailable ? "attention" : undefined}
        icon="note"
        accessibilityHint={latest ? "Shares the saved instructions" : undefined}
        onPress={latest && !pending ? () => void share(latest.text) : undefined}
      />
      {(!latest || prompt.upgradeAvailable) && (
        <FinanceRow
          title={latest ? "Save the new instructions" : "Save instructions"}
          subtitle={`Version ${prompt.currentTemplateVersion}. Paste them into the host after saving.`}
          icon="save"
          onPress={
            pending
              ? undefined
              : () => {
                  let issued: string | null = null;
                  void perform(async () => {
                    const result = await api.issueAutomationHostPrompt(
                      schedule.id,
                      prompt.currentTemplateVersion,
                      { expectedScheduleVersion: schedule.version },
                    );
                    issued = result.text;
                  }, "Instructions saved. Paste them into the host.").then((outcome) => {
                    if (outcome === "saved" && issued) void share(issued);
                  });
                }
          }
        />
      )}
    </Card>
  );
}

/**
 * A Claude routine's API trigger token, so nohmi can start it for answers and texts. The token
 * is typed by the person, sent once, and never shown again.
 */
export function HostFireToken({
  schedule,
  pending,
  perform,
}: {
  schedule: Schedule;
  pending: boolean;
  perform: AutomationAction;
}) {
  const { api } = useFinance();
  const [token, setToken] = useState<string | null>(null);
  if (
    schedule.state !== "active" ||
    schedule.hostSurface !== "claude_code_routine" ||
    (schedule.trigger.type !== "event" && schedule.trigger.type !== "scheduled")
  )
    return null;
  if (token === null)
    return (
      <Actions inset={false}>
        <Action
          label="Add routine trigger token"
          accessibilityLabel={`Add routine trigger token for ${schedule.label}`}
          disabled={pending}
          onPress={() => setToken("")}
        />
      </Actions>
    );
  return (
    <>
      {schedule.trigger.type === "scheduled" && (
        <Copy secondary>
          The token lets nohmi start this routine for answers and texts. Its scheduled runs continue
          without it.
        </Copy>
      )}
      <Group>
        <TextRow
          label="Trigger token"
          value={token}
          onChangeText={setToken}
          editable={!pending}
          secureTextEntry
          placeholder="Paste from the routine"
        />
      </Group>
      <Actions inset={false}>
        <Action label="Cancel" disabled={pending} onPress={() => setToken(null)} />
        <Action
          label="Save token"
          disabled={pending || !token.trim()}
          onPress={() =>
            void perform(
              () =>
                api.saveAutomationHostFireToken(schedule.id, {
                  token: token.trim(),
                  expectedVersion: schedule.version,
                }),
              "Trigger token saved.",
            ).then((outcome) => {
              if (outcome === "saved") setToken(null);
            })
          }
        />
      </Actions>
    </>
  );
}

/**
 * Work that waits on a host: answers nohmi accepted that still need a host to continue them,
 * and runs left behind by a host that stopped. Moving either needs the person to have checked
 * the original host, since only they can see it.
 */
export function HostWaitingWork({
  hosts,
  pending,
  perform,
}: {
  hosts: readonly Schedule[];
  pending: boolean;
  perform: AutomationAction;
}) {
  const { api } = useFinance();
  const answers = useFinanceRead(["host-answers"], (api) => api.listFinanceAnswerContinuations());
  const runs = useFinanceRead(["host-runs"], (api) => api.listFinanceHostRuns());
  const waiting = (answers.data ?? []).filter((answer) => answer.state !== "completed");
  const codexHosts = hosts.filter((schedule) => schedule.hostSurface === "codex_desktop");
  if (!waiting.length && !runs.data?.length) return null;
  return (
    <Section title="Waiting on a host">
      <Card rows>
        {waiting.map((answer) => {
          const unconfirmed =
            answer.state === "pending" &&
            !answer.maintenanceRunId &&
            (answer.fireState === "uncertain" ||
              answer.fireState === "submitting" ||
              answer.fireState === "accepted");
          const choosable =
            answer.state === "pending" &&
            (answer.fireState === "pending" || answer.fireState === "unavailable");
          const subtitle =
            answer.state === "accepted"
              ? "Maintenance started"
              : answer.state === "unavailable"
                ? "Its source is no longer available"
                : unconfirmed
                  ? "The host may not have started it. Check the host first."
                  : answer.fireState === "unavailable"
                    ? "Delivery failed. Repair the routine, or choose another host."
                    : answer.automationScheduleId
                      ? "Waiting for its host"
                      : "Choose a host to continue";
          return (
            <FinanceRow
              key={answer.id}
              title="Accepted answer"
              subtitle={subtitle}
              icon="reply"
              onPress={
                pending
                  ? undefined
                  : unconfirmed
                    ? () =>
                        confirmChoice({
                          title: "Release this delivery?",
                          message:
                            "Confirm you checked the host and no session is running for this answer. The answer stays saved; choose a host afterward to try again.",
                          cancel: "Not yet",
                          accept: "I checked, release it",
                          onAccept: () =>
                            void perform(
                              () =>
                                api.reconcileFinanceHostDelivery(answer.id, {
                                  expectedUpdatedAt: answer.updatedAt,
                                  hostChecked: true,
                                }),
                              "Delivery released. Choose a host to continue.",
                            ),
                        })
                    : choosable && hosts.length
                      ? () =>
                          chooseHost(
                            "Continue this answer on",
                            hosts,
                            (schedule) =>
                              void perform(
                                () => api.bindFinanceAnswerContinuation(answer.id, schedule.id),
                                `Sent to ${schedule.label}.`,
                              ),
                          )
                      : undefined
              }
            />
          );
        })}
        {(runs.data ?? []).map((run) => (
          <FinanceRow
            key={run.id}
            title="Finance run"
            subtitle={
              run.status === "running"
                ? "Running. Wait for it to finish before moving it."
                : `${run.status.replaceAll("_", " ")} · move it to another Codex host`
            }
            icon="history"
            onPress={
              pending || run.status === "running" || !codexHosts.length
                ? undefined
                : () =>
                    chooseHost("Move this run to", codexHosts, (schedule) =>
                      confirmChoice({
                        title: "Did you stop it on the original host?",
                        message:
                          "Check the original host and stop its work on this run. Its questions, approvals and evidence stay as they are.",
                        cancel: "Not yet",
                        accept: "I checked, move it",
                        onAccept: () =>
                          void perform(
                            () =>
                              api.recoverFinanceHostRun(run.id, {
                                scheduleId: schedule.id,
                                expectedScheduleId: run.automationScheduleId,
                                expectedConnectionId: run.authorizationConnectionId,
                                expectedUpdatedAt: run.updatedAt,
                                hostChecked: true,
                              }),
                            `Run moved to ${schedule.label}.`,
                          ),
                      }),
                    )
            }
          />
        ))}
      </Card>
    </Section>
  );
}
