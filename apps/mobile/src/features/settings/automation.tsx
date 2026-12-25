import { type CustomAutomation, customAutomationRequest } from "@personal-os/domain";
import {
  type Href,
  Redirect,
  router,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { editorActionsOptions } from "../../components/editor-header";
import { RowTile, rowTone } from "../../components/forms/row-look";
import type { RowAction } from "../../components/row-action-button";
import { useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { PageRow, PageTitle, RowGroup, SectionTitle } from "../tasks/page-parts";
import { confirm } from "../tasks/ui";
import { clockTime, isLate, runBroke, runEnded, runTime, surfaceNames } from "./agent-activity";
import { cadenceLine } from "./agent-cadence";
import { InApp, RequestText, sendRequest, stuckMs } from "./agent-turn-on";
import { accessLine, automationGlyphs, needsLine, useAutomations } from "./automation-look";
import { useSettingsAction } from "./data";
import { LoadState, PageButton, PageNote, PhonePage } from "./phone-page";

/** One of the person's own automations: waiting for its app, or what it does and did. */
export function AutomationScreen() {
  const { id = "" } = useLocalSearchParams<{ id?: string }>();
  const { state, session } = useAuth();
  const list = useAutomations(!!state.user);
  const { refetch } = list;
  const automation = list.data?.automations.find((item) => item.id === id);
  const missing = !!list.data && !automation;
  // One just made isn't in the list read before it, so read again before giving up on it.
  const [lookedFor, setLookedFor] = useState<string>();
  useEffect(() => {
    if (missing && lookedFor !== id) void refetch().then(() => setLookedFor(id));
  }, [missing, lookedFor, id, refetch]);
  if (!state.user) return null;
  if (!list.data)
    return (
      <PhonePage refreshScope={["settings"]}>
        <Stack.Screen options={{ title: "Automation" }} />
        <LoadState query={list} label="Loading automation" />
      </PhonePage>
    );
  if (!automation && lookedFor !== id)
    return (
      <PhonePage refreshScope={["settings"]}>
        <Stack.Screen options={{ title: "Automation" }} />
        <LoadState query={{ isError: false, refetch: list.refetch }} label="Loading automation" />
      </PhonePage>
    );
  if (!automation) return <Redirect href="/settings/agents" />;
  return (
    <Automation
      key={`${state.user.id}:${session.epoch()}:${id}`}
      automation={automation}
      now={new Date(list.data.asOf)}
      refetch={refetch}
    />
  );
}

const close = () => (router.canGoBack() ? router.back() : router.replace("/settings/agents"));

function Automation({
  automation,
  now,
  refetch,
}: {
  automation: CustomAutomation;
  now: Date;
  refetch: () => Promise<unknown>;
}) {
  const t = useTheme();
  const action = useSettingsAction();
  const { id, version, name, state, surface, trigger, steps, lastRun } = automation;
  // Paused comes first: nothing runs, whatever its app still has to change.
  const waitingSince = state === "paused" ? null : automation.waitingSince;
  const app = surfaceNames[surface];
  const codex = surface === "codex_desktop";
  const stuck = !!waitingSince && now.getTime() - new Date(waitingSince).getTime() > stuckMs;
  const running = !!lastRun && !runEnded(lastRun, now);
  const live = !!waitingSince || running || (state === "on" && !lastRun);
  useFocusEffect(
    useCallback(() => {
      void refetch();
      if (!live) return;
      const timer = setInterval(() => void refetch(), stuck ? 30_000 : 5_000);
      return () => clearInterval(timer);
    }, [live, stuck, refetch]),
  );
  const pause = (paused: boolean) =>
    void action.run(
      async (api) => {
        await api.updateCustomAutomation(id, { expectedVersion: version, paused });
        await refetch();
      },
      paused ? `${name} is paused` : `${name} is on again`,
      paused ? "Pausing…" : "Turning back on…",
    );
  /** For a scheduled task that was deleted or stopped working in its app. */
  const setUpAgain = async () => {
    const asked = await action.run(async (api) => {
      const saved = await api.updateCustomAutomation(id, {
        expectedVersion: version,
        setUpAgain: true,
      });
      await refetch();
      return saved;
    });
    if (asked.ok && !codex && asked.value.request) await sendRequest(surface, asked.value.request);
  };
  const remove = () =>
    confirm(
      `Delete ${name}?`,
      state === "setup"
        ? "What you wrote goes with it."
        : `Its steps and history go with it. The scheduled task named “${automation.taskName ?? `nohmi: ${name}`}” stays in ${app} until you delete it there, and does nothing.`,
      () =>
        void (async () => {
          const gone = await action.run(
            (api) => api.removeCustomAutomation(id),
            `${name} was deleted`,
            "Deleting…",
          );
          if (!gone.ok) return;
          close();
          await refetch();
        })(),
      true,
    );
  const edit = () => router.push(`/settings/agents/automation-edit?id=${id}` as Href);
  const menu: RowAction[] = [
    { id: "edit", label: "Change", icon: "edit", onPress: edit },
    ...(state === "setup"
      ? []
      : [
          ...(state === "paused"
            ? [
                {
                  id: "resume",
                  label: "Turn back on",
                  icon: "refresh" as const,
                  disabled: action.pending,
                  onPress: () => pause(false),
                },
              ]
            : [
                {
                  id: "again",
                  label: "Set up again",
                  icon: "refresh" as const,
                  disabled: action.pending,
                  onPress: () => void setUpAgain(),
                },
                {
                  id: "pause",
                  label: "Pause",
                  icon: "clock" as const,
                  disabled: action.pending,
                  onPress: () => pause(true),
                },
              ]),
        ]),
    {
      id: "delete",
      label: "Delete",
      icon: "trash",
      destructive: true,
      disabled: action.pending,
      onPress: remove,
    },
  ];
  const request = customAutomationRequest(name, state !== "setup");
  const title = waitingSince
    ? stuck
      ? `${app} hasn’t ${state === "setup" ? "set it up" : "changed it"} yet`
      : codex
        ? "Paste this into Codex"
        : `Waiting for ${app}`
    : state === "paused"
      ? "Paused"
      : cadenceLine(trigger);
  const late = automation.connected && !automation.needs.length && isLate(automation, now);
  const broke = !!lastRun && runBroke(lastRun, now);
  return (
    <PhonePage
      refreshScope={["settings"]}
      footer={
        waitingSince ? (
          <>
            <PageButton label="Change" disabled={action.pending} onPress={edit} />
            <PageButton
              primary
              label={codex ? "Share request" : stuck ? "Try again" : "Open Claude"}
              onPress={() => void sendRequest(surface, request)}
            />
          </>
        ) : state === "paused" ? (
          <PageButton
            primary
            label="Turn back on"
            disabled={action.pending}
            onPress={() => pause(false)}
          />
        ) : late ? (
          <PageButton
            primary
            label={`Set up again in ${app}`}
            disabled={action.pending}
            onPress={() => void setUpAgain()}
          />
        ) : undefined
      }
    >
      <Stack.Screen options={{ title: name, ...editorActionsOptions("More", menu, t) }} />
      <PageTitle title={title} />
      {waitingSince && (
        <>
          {state !== "setup" && (
            <PageNote text={`It keeps its old schedule until ${app} changes it.`} />
          )}
          {codex && <RequestText text={request} />}
          <InApp surface={surface} stuck={stuck} trigger={trigger} />
        </>
      )}
      {state === "on" && !automation.connected && (
        <RowGroup>
          <PageRow
            leading={<RowTile icon="attention" color={rowTone.orange} />}
            title={`${app} isn’t connected to nohmi`}
            detail="Connect it again and this carries on"
            onPress={() => router.push("/settings/agents/setup")}
          />
        </RowGroup>
      )}
      {state === "on" && automation.connected && automation.needs.length > 0 && (
        <RowGroup>
          <PageRow
            leading={<RowTile icon="attention" color={rowTone.orange} />}
            title={needsLine(automation)}
            detail="It can’t run until you connect it again and allow that"
            onPress={() => router.push("/settings/agents/setup")}
          />
        </RowGroup>
      )}
      {state !== "setup" && !waitingSince && (
        <>
          <SectionTitle title="Last run" />
          <RowGroup>
            <PageRow
              leading={
                <RowTile
                  icon={broke ? "attention" : lastRun && !running ? "save" : "clock"}
                  color={broke ? rowTone.orange : lastRun && !running ? rowTone.done : rowTone.gray}
                />
              }
              title={
                !lastRun
                  ? "No runs yet"
                  : running
                    ? "Running now"
                    : (lastRun.summary ?? "It didn’t finish")
              }
              detail={
                late
                  ? `The next one is late. Check that ${app} still has its scheduled task.`
                  : automation.nextRunAt
                    ? `Next on ${new Date(automation.nextRunAt).toLocaleString("en-US", { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: trigger.timeZone })}`
                    : undefined
              }
              value={
                lastRun
                  ? now.getTime() - new Date(lastRun.startedAt).getTime() < 24 * 60 * 60_000
                    ? clockTime(lastRun.startedAt, now)
                    : runTime(lastRun.startedAt, now)
                  : undefined
              }
            />
          </RowGroup>
        </>
      )}
      {steps.length > 0 ? (
        <>
          <SectionTitle title="Steps" />
          <RowGroup>
            {steps.map((step) => (
              <PageRow
                key={`${step.title}:${step.text}`}
                leading={
                  <RowTile icon={automationGlyphs[automation.icon]} color={rowTone.orange} />
                }
                title={step.title}
                detail={step.text}
                onPress={edit}
              />
            ))}
          </RowGroup>
          {automation.stepsOutdated && (
            <PageNote text="You changed what this is for, so the next run updates these steps to match." />
          )}
        </>
      ) : (
        <>
          <SectionTitle title="What you asked for" />
          <RequestText text={automation.request} />
        </>
      )}
      <RowGroup>
        <PageRow
          leading={<RowTile icon="grid" color={rowTone.gray} />}
          title="Uses in nohmi"
          detail={accessLine(automation.access)}
          onPress={edit}
        />
      </RowGroup>
    </PhonePage>
  );
}
