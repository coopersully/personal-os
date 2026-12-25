import { formatMorningMinute, type TodayGlance, type TodaySetup } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Share, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { ProfileTime } from "../settings/profile-time";
import {
  currentRitualKey,
  defaultRitualSteps,
  setRitualEnabled,
  shouldAskAgentOrder,
  shouldOfferSetup,
  useMorningBriefingChange,
  useTodaySetup,
  useTodaySetupStep,
} from "./setup-data";
import { TodayAlert } from "./today-alert";

export type SetupStep = "day" | "agent" | "briefing" | "morning" | "evening";

/**
 * The coordinator is the first agent, offered right after the day (decided December 8). Skip the
 * question when it is already added.
 */
export const stepAfterDay = (setup: TodaySetup): SetupStep =>
  setup.agents.coordinator ? "briefing" : "agent";

/**
 * The one-time setup sequence, shown on top of the real briefing the first time the person lands
 * on Today after any workspace is set up. Every answer is a tap. Leaving at any point keeps the
 * defaults: the morning briefing stays on at its time and check-ins stay off.
 */
export function TodaySetupPanel({
  glance,
  setup,
  step,
  onStep,
}: {
  glance: TodayGlance;
  setup: TodaySetup;
  step: SetupStep;
  onStep: (step: SetupStep | "done") => void | Promise<void>;
}) {
  const t = useTheme();
  const { session, state } = useAuth();
  const client = useQueryClient();
  const timeZone = state.user?.planningTimezone ?? glance.timeZone;
  const morning = useMorningBriefingChange();
  const [choosing, setChoosing] = useState(false);
  const [minute, setMinute] = useState(setup.morningBriefing.minute);
  const [busy, setBusy] = useState(false);

  // Until the last tap these choices belong only to this visit. Abandoning the
  // panel must not change a time or enable or disable an existing ritual.
  const [morningEnabled, setMorningEnabled] = useState(false);
  const answerRitual = async (kind: "morning" | "night", enabled: boolean) => {
    if (busy) return;
    if (kind === "morning") {
      setMorningEnabled(enabled);
      onStep("evening");
      return;
    }
    setBusy(true);
    try {
      try {
        await morning.mutateAsync({ enabled: true, minute });
      } catch {
        // The settings mutation already reported the error.
        onStep("briefing");
        return;
      }
      for (const [ritual, answer] of [
        ["morning", morningEnabled],
        ["night", enabled],
      ] as const) {
        try {
          await setRitualEnabled(session.api(), ritual, answer, timeZone);
          // A cached check-in may belong to the definition that just changed; reread it now, so a
          // later failure cannot leave this saved change showing stale.
          void client.invalidateQueries({ queryKey: currentRitualKey(state.user?.id) });
          void client.invalidateQueries({ queryKey: ["personal-rituals", state.user?.id] });
        } catch (error) {
          actionToast(
            `${ritual === "morning" ? "Morning" : "Evening"} check-in not ${answer ? "turned on" : "turned off"}`,
          ).error(
            error instanceof Error && error.message ? error.message : "Try again in a moment.",
          );
          onStep(ritual === "morning" ? "morning" : "evening");
          return;
        }
      }
      await onStep("done");
    } finally {
      setBusy(false);
    }
  };

  if (step === "day")
    return (
      <TodayAlert
        label="Today setup"
        title="Here's your day"
        detail="This is your real briefing. You can add more in Settings anytime."
        primary={{ label: "Next", onPress: () => void onStep(stepAfterDay(setup)) }}
      />
    );

  if (step === "agent") {
    const share = async () => {
      if (busy) return;
      setBusy(true);
      try {
        const { bootstrap } = await session.api().getCoordinatorHostSetup();
        const result = await Share.share({ message: bootstrap });
        if (result.action !== Share.dismissedAction) onStep("briefing");
      } catch (error) {
        actionToast("Couldn’t share the message").error(
          error instanceof Error && error.message ? error.message : "Try again in a moment.",
        );
      } finally {
        setBusy(false);
      }
    };
    return (
      <TodayAlert
        label="Today setup"
        title="Add nohmi to your Claude or Codex?"
        detail="Paste one message into a new chat. Every hour nohmi puts what needs you first and brings you yes or no questions. It never changes mail, tasks, events or money itself."
        secondary={{ label: "Not now", disabled: busy, onPress: () => void onStep("briefing") }}
        primary={{ label: "Share message", disabled: busy, onPress: () => void share() }}
      />
    );
  }

  if (step === "briefing") {
    const valid = Number.isInteger(minute) && minute >= 0 && minute <= 1439;

    return (
      <TodayAlert
        label="Today setup"
        title={`Send your morning briefing at ${formatMorningMinute(setup.morningBriefing.minute)}?`}
        detail="One notification each morning, quiet days included. You can turn it off in Settings."
        secondary={
          choosing ? undefined : { label: "Change time", onPress: () => setChoosing(true) }
        }
        primary={
          choosing
            ? {
                label: valid ? `Use ${formatMorningMinute(minute)}` : "Choose a time",
                disabled: morning.isPending || !valid,
                onPress: () => void onStep("morning"),
              }
            : {
                label: "Yes",
                disabled: morning.isPending,
                onPress: () => void onStep("morning"),
              }
        }
      >
        {choosing && <ProfileTime label="Briefing time" value={minute} onChange={setMinute} />}
      </TodayAlert>
    );
  }

  const kind = step === "morning" ? "morning" : "night";
  return (
    <TodayAlert
      label="Today setup"
      secondary={{ label: "No", disabled: busy, onPress: () => void answerRitual(kind, false) }}
      primary={{ label: "Yes", disabled: busy, onPress: () => void answerRitual(kind, true) }}
      title={
        kind === "morning"
          ? "Want a one-minute morning check-in?"
          : "Want a one-minute evening check-in?"
      }
    >
      <View accessibilityLabel={`${kind === "morning" ? "Morning" : "Evening"} check-in steps`}>
        {defaultRitualSteps[kind].map(({ label }) => (
          <View
            key={label}
            style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 28 }}
          >
            <Icon name="check" size={14} color={t.secondary} />
            <Text style={{ color: t.ink, fontSize: 15 }}>{label}</Text>
          </View>
        ))}
      </View>
    </TodayAlert>
  );
}

/**
 * After an agent is connected, Today asks once whether the agent's order is right, on the real
 * briefing. "Change it" opens the agent chat to say what should come first; the X keeps the order.
 */
export function AgentOrderQuestion({
  first,
  onAnswer,
}: {
  first: string | undefined;
  onAnswer: (right: boolean) => void;
}) {
  return (
    <TodayAlert
      title="Is this the right order?"
      detail={first ? `Your agent put “${first}” first.` : "Your agent ranked what needs you."}
      secondary={{ label: "Change it", onPress: () => onAnswer(false) }}
      primary={{ label: "Looks right", onPress: () => onAnswer(true) }}
      onDismiss={() => onAnswer(true)}
    />
  );
}

/**
 * Drives Today's one-time setup and the agent order question from the account's setup state.
 * Returns what the briefing renders above and below its sections.
 */
export function useTodaySetupFlow(glance: TodayGlance | null) {
  const setup = useTodaySetup();
  const step = useTodaySetupStep();
  const [current, setCurrent] = useState<SetupStep | null>(null);
  const recorded = useRef(false);
  const offer = shouldOfferSetup(setup.data, glance);
  useEffect(() => {
    if (!offer || recorded.current) return;
    recorded.current = true;
    setCurrent("day");
    // Once per account: from here on, leaving keeps the defaults and setup does not return.
    step.mutate("seen");
  }, [offer, step]);
  const onStep = async (next: SetupStep | "done") => {
    if (next === "done") {
      // Leave setup only once completion is saved. A failure gets one Sonner error and keeps the
      // last question on screen, so answering it again retries.
      try {
        await step.mutateAsync("completed");
      } catch {
        return;
      }
      setCurrent(null);
      router.push("/today-set-up");
      return;
    }
    setCurrent(next);
  };
  // Answered on this device: never ask again here, even before the account confirms it. A failed
  // save gets one Sonner error and the question returns on a later visit.
  const [orderAnswered, setOrderAnswered] = useState(false);
  const askOrder = !current && !orderAnswered && shouldAskAgentOrder(setup.data, glance);
  const answerOrder = (right: boolean) => {
    setOrderAnswered(true);
    step.mutate("agent_order_asked");
    if (!right) router.push("/agent-chat");
  };
  return {
    setup: setup.data,
    step: current,
    onStep,
    askOrder,
    answerOrder,
  };
}
