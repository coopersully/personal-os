import { type AutomationHostSchedule, taskSuggestionLimit } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { type PropsWithChildren, useState } from "react";
import { ActivityIndicator, Share, Text, View } from "react-native";
import { toast } from "sonner-native";
import { Action, Section, SectionItem, SectionNote } from "../../components/forms/form-rows";
import { GuidedSetupPage } from "../../components/guided-setup-page";
import { Icon } from "../../components/icons";
import { SettingsAccentProvider } from "../../components/settings-accent";
import { SetupAvatarMotion } from "../../components/setup-avatar";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { lastCheck, tasksUpkeepInstalled, tasksUpkeepKey, useTasksUpkeep } from "./upkeep";

function leave() {
  if (router.canGoBack()) router.back();
  else router.replace("/tasks");
}

function TasksSetupPage({
  title,
  step,
  back,
  next,
  label,
  disabled = false,
  children,
}: PropsWithChildren<{
  title: string;
  step: number;
  back?: (() => void) | undefined;
  next: () => void;
  label: string;
  disabled?: boolean;
}>) {
  return (
    <GuidedSetupPage
      title={title}
      step={step}
      back={back ?? leave}
      secondary={leave}
      secondaryLabel="Close"
      next={next}
      nextLabel={label}
      disabled={disabled}
      accent="#d9c7ff"
      primaryColor="#5b1fd1"
      hideHeader
    >
      {children}
    </GuidedSetupPage>
  );
}

/** The words Mail's own setup uses for each interrupt level. */
const alertLabels = {
  daily: "Once a day",
  when_it_cant_wait: "Only when it can't wait",
  as_it_happens: "As it happens",
} as const;
const expectations = [
  ["tasks", "Tasks keeps working the same way with or without an agent."],
  [
    "hand",
    "Your agent suggests a time, a task from Mail or a stale task. Nothing changes until you answer.",
  ],
  [
    "check",
    "Swipe right or left to answer. A no on a stale task moves it to Someday. You have ten seconds to undo.",
  ],
] as const;

/**
 * Guided Tasks upkeep setup, in the same tour layout as Mail setup. It ends when the agent
 * registers itself with `register_tasks_host`; nohmi never registers a host on its behalf.
 */
export function TasksUpkeepScreen() {
  const t = useTheme();
  const [started, setStarted] = useState(false);
  const upkeep = useTasksUpkeep(started);
  const { session, state } = useAuth();
  const client = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = upkeep.installed;

  async function check() {
    const id = toast.loading("Checking Tasks connection…");
    try {
      const result = await upkeep.refetch({ throwOnError: true });
      if (tasksUpkeepInstalled(result.data?.schedules))
        toast.success("Tasks upkeep connected", { id });
      else toast.info("Waiting for your agent to register", { id });
    } catch {
      toast.error("Couldn’t check the Tasks connection.", {
        id,
        action: { label: "Retry", onClick: () => void check() },
      });
    }
  }
  async function disconnect(schedule: AutomationHostSchedule) {
    if (busy) return;
    setBusy(true);
    const id = toast.loading("Disconnecting Tasks agent…");
    try {
      const { schedule: revoked } = await session
        .api()
        .cancelTasksHost(schedule.id, schedule.version);
      // Close gated surfaces immediately, even if the following read stalls or fails.
      client.setQueryData<typeof upkeep.data>(
        tasksUpkeepKey(state.user?.id),
        (setup) =>
          setup && {
            ...setup,
            schedules: setup.schedules.map((host) => (host.id === revoked.id ? revoked : host)),
          },
      );
      toast.success("Tasks agent disconnected", { id });
      setStarted(true);
      await upkeep.refetch();
    } catch {
      toast.error("Couldn’t disconnect this agent. Refresh and try again.", { id });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsAccentProvider workspace="tasks">
      <SetupAvatarMotion>
        <View style={{ flex: 1 }}>
          {!started && !active && !upkeep.isError ? (
            <TasksSetupPage
              step={0}
              title="Tasks upkeep"
              label="Continue"
              next={() => setStarted(true)}
            >
              <Section title="What to expect">
                {expectations.map(([icon, label]) => (
                  <SectionItem key={icon}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: spacing.md,
                        paddingVertical: spacing.md,
                      }}
                    >
                      <Icon name={icon} size={20} color={t.secondary} />
                      <Text style={{ flex: 1, color: t.ink, fontSize: 16, lineHeight: 22 }}>
                        {label}
                      </Text>
                    </View>
                  </SectionItem>
                ))}
              </Section>
              <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 21 }}>
                Connect your existing subscription during setup.
              </Text>
            </TasksSetupPage>
          ) : (
            <TasksSetupPage
              step={1}
              title="Connect agent"
              back={active || upkeep.isError ? undefined : () => setStarted(false)}
              label={active ? "Open decisions" : "Check connection"}
              disabled={busy || (!upkeep.data && upkeep.isFetching)}
              next={() => {
                if (active) router.replace("/tasks/review");
                else void check();
              }}
            >
              <Section title="Automation">
                {upkeep.data && !upkeep.isError ? (
                  <>
                    {upkeep.data.schedules.map((schedule) => (
                      <View key={schedule.id}>
                        <SectionNote>
                          {schedule.label} ·{" "}
                          {schedule.lastObservedAt
                            ? `Last check ${lastCheck(schedule.lastObservedAt)}`
                            : "Waiting for the first check"}{" "}
                          · {schedule.state}
                        </SectionNote>
                        {schedule.state === "active" && (
                          <Action
                            label="Disconnect this agent"
                            destructive
                            disabled={busy}
                            onPress={() => void disconnect(schedule)}
                          />
                        )}
                      </View>
                    ))}
                    <SectionNote>
                      {active
                        ? "Tasks upkeep is connected. Its suggestions wait in Decisions until you accept or skip them."
                        : "Start a dedicated Tasks chat in your subscription host and give it these instructions. Once it registers, Decisions appear in Tasks."}
                    </SectionNote>
                    <Action
                      label="Share Tasks setup instructions"
                      onPress={() =>
                        void Share.share({ message: upkeep.data.bootstrap }).catch(() =>
                          toast.error("Couldn’t share instructions."),
                        )
                      }
                    />
                    <Action
                      label={expanded ? "Hide instructions" : "View instructions"}
                      onPress={() => setExpanded(!expanded)}
                    />
                    {expanded && (
                      <SectionItem>
                        <Text
                          selectable
                          style={{
                            color: t.ink,
                            fontSize: 15,
                            lineHeight: 22,
                            paddingVertical: spacing.md,
                          }}
                        >
                          {upkeep.data.bootstrap}
                        </Text>
                      </SectionItem>
                    )}
                  </>
                ) : upkeep.isPending ? (
                  <ActivityIndicator accessibilityLabel="Loading Tasks upkeep setup" />
                ) : (
                  <Action
                    label="Retry loading Tasks upkeep setup"
                    onPress={() => void upkeep.refetch()}
                  />
                )}
              </Section>
              {!upkeep.isError && upkeep.data?.interrupt && (
                <Section title="Interruptions">
                  <SectionNote>
                    {`Tasks follows Mail’s alert setting. ${alertLabels[upkeep.data.interrupt]}. You can have ${taskSuggestionLimit[upkeep.data.interrupt]} ${taskSuggestionLimit[upkeep.data.interrupt] === 1 ? "card" : "cards"} waiting at once.`}
                  </SectionNote>
                  <Action label="Change in Mail" onPress={() => router.push("/mail/managed")} />
                </Section>
              )}
            </TasksSetupPage>
          )}
        </View>
      </SetupAvatarMotion>
    </SettingsAccentProvider>
  );
}
