import { ApiClientError } from "@personal-os/api-client";
import type {
  AgentOverviewAgent,
  FinanceAgentStepOverlay,
  FinanceAgentSteps,
  WorkspaceAgentKey,
} from "@personal-os/domain";
import {
  agentTaskNames,
  FINANCE_AGENT_ADDED_STEPS_MAX,
  FINANCE_AGENT_STEP_TEXT_MAX,
  FINANCE_AGENT_STEP_TITLE_MAX,
  workspaceAgentKeys,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import {
  type Href,
  Redirect,
  router,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { type ReactNode, useCallback, useState } from "react";
import { Text, View } from "react-native";
import { editorActionsOptions } from "../../components/editor-header";
import { Field } from "../../components/forms/form-rows";
import { RowTile, rowTone } from "../../components/forms/row-look";
import { useDirtyDismiss } from "../../components/forms/use-dirty-dismiss";
import type { IconName } from "../../components/icons";
import type { RowAction } from "../../components/row-action-button";
import { useWorkspaceAccess } from "../../navigation/access";
import { spacing, useTheme, withAlpha } from "../../theme";
import { useAuth } from "../auth/context";
import { errorMessage } from "../tasks/data";
import { PageRow, PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { confirm } from "../tasks/ui";
import { agentLine, agentNames, runBroke, runTime, surfaceNames } from "./agent-activity";
import { cadenceLine } from "./agent-cadence";
import { AgentsWaiting, isHosted } from "./agent-turn-on";
import { useSettingsAction, useSettingsResource } from "./data";
import { useAgentOverview } from "./overview-data";
import { LoadState, PageButton, PageNote, PhonePage } from "./phone-page";
import { turnOnPath } from "./turn-on-path";

/** Where each agent's own page is, with its open questions. The coordinator asks through Today. */
const agentPages: Partial<Record<WorkspaceAgentKey, string>> = {
  finances: "/finance-automations",
  mail: "/mail/managed",
  tasks: "/tasks/agent",
  calendar: "/calendar/agent",
};
const stepIcons: Record<string, IconName> = {
  chat: "comment",
  connection: "refresh",
  maintenance: "wallet",
  context: "profile",
  monthly: "calendar",
  budget: "finances",
  inbox: "receipt",
  report: "send",
  ownership: "hand",
  mail: "mail",
  close: "tasks",
  stale: "history",
  week: "today",
  reach: "hand",
  conflicts: "calendar",
};
/** Mail's and the coordinator's steps have no names of their own, only an order. */
const orderedIcons: Partial<Record<WorkspaceAgentKey, readonly IconName[]>> = {
  mail: ["comment", "profile", "refresh", "mail", "hand", "send", "today", "archive"],
  coordinator: ["hand", "search", "today", "tasks", "calendar", "comment", "send"],
};

function ranLine(value: string, now: Date) {
  const time = runTime(value, now);
  return time.includes(":") ? `Ran at ${time}` : `Ran on ${time}`;
}

export function AgentUpkeepScreen() {
  const { agent, from } = useLocalSearchParams<{ agent?: string; from?: string }>();
  const { state, session } = useAuth();
  const access = useWorkspaceAccess();
  const key = workspaceAgentKeys.find((value) => value === agent);
  // An account only opens the agents of its own workspaces.
  const allowed = key && (key === "coordinator" ? access.full : access.includes(key));
  if (!allowed) return <Redirect href="/settings/agents" />;
  return state.user ? (
    <Upkeep
      key={`${state.user.id}:${session.epoch()}:${key}`}
      agent={key}
      reading={from === "setup"}
    />
  ) : null;
}

function Upkeep({
  agent: key,
  reading,
}: {
  agent: WorkspaceAgentKey;
  /** Opened from its turn-on page to read the steps, so the button is back there. */
  reading: boolean;
}) {
  const t = useTheme();
  const access = useWorkspaceAccess();
  const action = useSettingsAction();
  const overview = useAgentOverview();
  const [waited, setWaited] = useState(false);
  const agent = overview.data?.agents.find((item) => item.agent === key);
  // The page that waits for an agent also shows it coming on, so it stays once it has begun.
  if (agent?.pending && !waited && !reading) setWaited(true);
  const hosted = isHosted(key) ? key : null;
  const page = agentPages[key];
  const name = key === "coordinator" ? "Coordinator" : `${agentNames[key]} upkeep`;
  const app = agent?.surface ? surfaceNames[agent.surface] : "your agent’s app";

  const disconnect = () =>
    hosted &&
    confirm(
      `Turn off ${name}?`,
      `It stops working in nohmi right away. The scheduled task named “${agentTaskNames[hosted]}” stays in ${app} until you delete it there, and does nothing.`,
      () =>
        void action.run(
          async (api) => {
            await api.turnOffAgent(hosted);
            await overview.refetch();
          },
          `${name} is off`,
          "Turning off…",
        ),
      true,
    );
  const menu: RowAction[] = [
    ...(page
      ? [
          {
            id: "page",
            label: key === "finances" ? "Schedule" : "Its questions and results",
            icon: "agent" as const,
            onPress: () => router.push(page as Href),
          },
        ]
      : []),
    ...(hosted && agent && agent.state !== "off"
      ? [
          {
            id: "cadence",
            label: "Change how often",
            icon: "clock" as const,
            onPress: () => router.push(turnOnPath([hosted])),
          },
        ]
      : []),
    ...(access.full
      ? [
          {
            id: "activity",
            label: "Activity",
            icon: "history" as const,
            onPress: () => router.push("/settings/activity"),
          },
        ]
      : []),
    ...(hosted && agent && agent.state !== "off"
      ? [
          {
            id: "off",
            label: "Turn off",
            icon: "disconnected" as const,
            destructive: true,
            disabled: action.pending,
            onPress: disconnect,
          },
        ]
      : []),
  ];
  const header = (
    <Stack.Screen options={{ title: name, ...editorActionsOptions("More", menu, t) }} />
  );
  if (!agent || !overview.data)
    return (
      <PhonePage refreshScope={["settings"]}>
        {header}
        <LoadState query={overview} label="Loading steps" />
      </PhonePage>
    );
  if (hosted && waited)
    return <AgentsWaiting agents={[hosted]} overview={overview.data} refetch={overview.refetch} />;
  const now = new Date(overview.data.asOf);
  const off = agent.state === "off";
  const turnOn =
    off && !reading ? (
      <PageButton
        primary
        label="Turn on"
        onPress={() =>
          router.push(hosted ? turnOnPath([hosted]) : ("/finance-automations" as Href))
        }
      />
    ) : undefined;
  if (key === "finances") return <FinanceUpkeep agent={agent} header={header} turnOn={turnOn} />;
  const steps = <Steps agent={agent} />;
  const ran = agent.lastRun?.startedAt ?? agent.lastRunAt;
  const lastRun = ran && (
    <>
      <SectionTitle title="Last run" />
      <RowGroup>
        <PageRow
          leading={
            agent.lastRun && runBroke(agent.lastRun, now) ? (
              <RowTile icon="attention" color={rowTone.orange} />
            ) : (
              <RowTile icon="save" color={rowTone.done} />
            )
          }
          title={ranLine(ran, now)}
          detail={agent.lastRun?.summary ?? agentLine(overview.data, agent, now)}
          {...(access.full && {
            value: "See it",
            action: true,
            onPress: () => router.push("/settings/activity"),
          })}
        />
      </RowGroup>
    </>
  );
  if (key !== "coordinator")
    return (
      <PhonePage refreshScope={["settings"]} footer={turnOn}>
        {header}
        <PageTitle title={off ? "Not turned on yet" : cadenceLine(agent.trigger)} />
        {steps}
        {lastRun}
        <PageNote text="nohmi keeps these steps up to date. Your agent follows the latest ones each time." />
      </PhonePage>
    );
  return (
    <PhonePage refreshScope={["settings"]} footer={turnOn}>
      {header}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          borderRadius: 22,
          borderCurve: "continuous",
          padding: 18,
          backgroundColor: withAlpha(t.ink, 0.14),
        }}
      >
        <RowTile icon="memory" color={rowTone.ink} size={64} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={1.6}
            style={{ color: t.ink, fontSize: 24, fontWeight: "700", letterSpacing: -0.4 }}
          >
            {agentNames[key]}
          </Text>
          <Text style={{ color: t.secondary, fontSize: 15 }}>
            {off
              ? "Not turned on yet"
              : `${cadenceLine(agent.trigger)}, on ${agent.surface ? surfaceNames[agent.surface] : "your agent"}`}
          </Text>
        </View>
      </View>
      {steps}
      {lastRun}
    </PhonePage>
  );
}

function Steps({ agent }: { agent: AgentOverviewAgent }) {
  return (
    <RowGroup>
      {agent.steps.map((step, index) => (
        <PageRow
          key={step.id}
          leading={
            <RowTile
              icon={stepIcons[step.id] ?? orderedIcons[agent.agent]?.[index] ?? "bolt"}
              color={rowTone.gray}
            />
          }
          title={step.title}
          detail="Your agent"
        />
      ))}
    </RowGroup>
  );
}

/** Finances is the one agent whose steps the person can add to, so this page saves. */
function FinanceUpkeep({
  agent,
  header,
  turnOn,
}: {
  agent: AgentOverviewAgent;
  header: ReactNode;
  turnOn: ReactNode;
}) {
  const steps = useSettingsResource("finance-agent-steps", (api) => api.getFinanceAgentSteps());
  const { refetch } = steps;
  // Built-in steps are edited on their own page, so coming back reads what was saved there.
  useFocusEffect(useCallback(() => void refetch(), [refetch]));
  if (!steps.data)
    return (
      <PhonePage refreshScope={["settings"]}>
        {header}
        <LoadState query={steps} label="Loading steps" />
      </PhonePage>
    );
  return (
    <FinanceSteps
      saved={steps.data}
      refetch={steps.refetch}
      agent={agent}
      header={header}
      turnOn={turnOn}
    />
  );
}

type AddedStep = FinanceAgentStepOverlay["added"][number];
/**
 * The draft on top of steps saved somewhere else since it began: what the person changed here
 * stays, and everything they left alone follows what is saved.
 */
export function rebaseSteps(
  base: readonly AddedStep[],
  draft: readonly AddedStep[],
  saved: readonly AddedStep[],
): AddedStep[] {
  const find = (steps: readonly AddedStep[], id: string) => steps.find((step) => step.id === id);
  const same = (a: AddedStep | undefined, b: AddedStep | undefined) =>
    JSON.stringify(a) === JSON.stringify(b);
  const kept = saved.flatMap((step) => {
    const mine = find(draft, step.id);
    const before = find(base, step.id);
    if (!mine) return before ? [] : [step];
    return [same(mine, before) ? step : mine];
  });
  const missing = draft.filter((step) => !find(saved, step.id) && !same(step, find(base, step.id)));
  return [...kept, ...missing];
}
const changedElsewhere = (error: unknown) =>
  error instanceof ApiClientError && error.status === 409;
const complete = (step: AddedStep) => !!step.title.trim() && !!step.text.trim();

function FinanceSteps({
  saved,
  refetch,
  agent,
  header,
  turnOn,
}: {
  saved: FinanceAgentSteps;
  refetch: () => Promise<unknown>;
  agent: AgentOverviewAgent;
  header: ReactNode;
  turnOn: ReactNode;
}) {
  const t = useTheme();
  const client = useQueryClient();
  const action = useSettingsAction();
  const [added, setAdded] = useState(saved.overlay.added);
  const [base, setBase] = useState(saved);
  if (base.version !== saved.version) {
    setBase(saved);
    setAdded(rebaseSteps(base.overlay.added, added, saved.overlay.added));
  }
  const [open, setOpen] = useState<string | null>(null);
  const dirty = JSON.stringify(added) !== JSON.stringify(saved.overlay.added);
  useDirtyDismiss(dirty, action.pending);
  const change = (id: string, next: Partial<AddedStep>) =>
    setAdded((steps) => steps.map((step) => (step.id === id ? { ...step, ...next } : step)));
  const save = () => {
    const next = added.map((step) => ({
      ...step,
      title: step.title.trim(),
      text: step.text.trim(),
    }));
    // The draft becomes exactly what is sent, so nothing is left unsaved afterwards.
    setAdded(next);
    void action.run(
      async (api) => {
        try {
          await api.updateFinanceAgentSteps({
            expectedVersion: saved.version,
            overlay: { defaults: saved.overlay.defaults, added: next },
          });
        } catch (error) {
          // The latest steps go under the draft, so the next Save has the version it needs.
          if (changedElsewhere(error)) await refetch();
          throw error;
        }
        await refetch();
        // Finances keeps its own copy of these steps.
        await client.invalidateQueries({ queryKey: ["finances"] });
      },
      "Steps saved",
      "Saving…",
      (error) =>
        changedElsewhere(error)
          ? "Not saved: the steps changed elsewhere. Your edits are still here, so save again."
          : errorMessage(error),
    );
  };
  const yours = added.length > 0 || saved.steps.some((step) => step.reworded || !step.enabled);
  const cadence = cadenceLine(agent.trigger);
  return (
    <PhonePage
      {...(dirty ? {} : { refreshScope: ["settings"] })}
      footer={
        <>
          {added.length < FINANCE_AGENT_ADDED_STEPS_MAX && (
            <PageButton
              label="Add step"
              disabled={action.pending || added.some((step) => !complete(step))}
              onPress={() => {
                const id = randomUUID();
                setAdded((steps) => [...steps, { id, title: "", text: "", enabled: true }]);
                setOpen(id);
              }}
            />
          )}
          {!dirty && turnOn ? (
            turnOn
          ) : (
            <PageButton
              primary
              label="Save"
              disabled={!dirty || action.pending || !added.every(complete)}
              onPress={save}
            />
          )}
        </>
      }
    >
      {header}
      <PageTitle
        title={
          agent.state === "off"
            ? "Not turned on yet"
            : yours
              ? `${cadence}, by your rules`
              : cadence
        }
      />
      <RowGroup>
        {saved.steps
          .filter(({ kind }) => kind === "default")
          .map((step) => (
            <PageRow
              key={step.id}
              leading={
                <RowTile
                  icon={stepIcons[step.id] ?? "bolt"}
                  color={step.locked ? t.finances : step.reworded ? rowTone.orange : rowTone.gray}
                />
              }
              title={step.title}
              detail={
                step.locked
                  ? "Checked by nohmi"
                  : !step.enabled
                    ? "Off"
                    : step.reworded
                      ? "In your words"
                      : "Your agent"
              }
              onPress={() => router.push("/finance-agent-steps")}
            />
          ))}
        {added.map((step) => (
          <View key={step.id}>
            <PageRow
              leading={<RowTile icon="categoryEducation" color={rowTone.orange} />}
              title={step.title || "New step"}
              detail={step.enabled ? "Your step" : "Your step · Off"}
              onPress={() => setOpen(open === step.id ? null : step.id)}
            />
            {open === step.id && (
              <View style={{ paddingBottom: spacing.sm }}>
                <Field
                  label="Name"
                  value={step.title}
                  maxLength={FINANCE_AGENT_STEP_TITLE_MAX}
                  placeholder="Log big purchases"
                  editable={!action.pending}
                  onChangeText={(title) =>
                    change(step.id, { title: title.replace(/[\r\n]/g, " ") })
                  }
                />
                <Field
                  label="What to do"
                  compact={false}
                  value={step.text}
                  multiline
                  maxLength={FINANCE_AGENT_STEP_TEXT_MAX}
                  placeholder="In your own words"
                  editable={!action.pending}
                  onChangeText={(text) => change(step.id, { text })}
                />
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    justifyContent: "flex-end",
                    gap: 10,
                    paddingHorizontal: spacing.lg,
                  }}
                >
                  <PageButton
                    label="Remove"
                    disabled={action.pending}
                    onPress={() => setAdded((steps) => steps.filter(({ id }) => id !== step.id))}
                  />
                  <PageButton
                    label={step.enabled ? "Turn off" : "Turn on"}
                    disabled={action.pending}
                    onPress={() => change(step.id, { enabled: !step.enabled })}
                  />
                </View>
              </View>
            )}
          </View>
        ))}
      </RowGroup>
      <PageNote text="Your steps stay when the official version updates." />
    </PhonePage>
  );
}
