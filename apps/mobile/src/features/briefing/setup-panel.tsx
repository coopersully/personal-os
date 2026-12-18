import { formatMorningMinute, type TodayGlance, type TodaySetup } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { type ComponentRef, type PropsWithChildren, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Pressable, Share, Text, View } from "react-native";
import { actionToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { radius, spacing, useTheme } from "../../theme";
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

export type SetupStep = "day" | "agent" | "briefing" | "morning" | "evening";

/**
 * The coordinator is the first agent, offered right after the day (decided December 8). Skip the
 * question when it is already added.
 */
export const stepAfterDay = (setup: TodaySetup): SetupStep =>
  setup.agents.coordinator ? "briefing" : "agent";

function Card({ title, children }: PropsWithChildren<{ title: string }>) {
  const t = useTheme();
  const heading = useRef<ComponentRef<typeof Text>>(null);
  const shown = useRef(title);
  useEffect(() => {
    // A new step replaces the card's content in place; move VoiceOver to its question.
    if (shown.current === title) return;
    shown.current = title;
    if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, "focus");
  }, [title]);
  return (
    <View
      accessibilityLabel="Today setup"
      style={{
        backgroundColor: t.surface,
        borderRadius: radius.panel,
        padding: spacing.md,
        gap: spacing.sm,
      }}
    >
      <Text
        ref={heading}
        accessibilityRole="header"
        style={{ color: t.ink, fontSize: 17, fontWeight: "600" }}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

function Choice({
  label,
  primary,
  disabled,
  onPress,
}: {
  label: string;
  primary?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 44,
        borderRadius: 22,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? t.ink : "transparent",
        borderWidth: primary ? 0 : 1,
        borderColor: t.line,
        opacity: disabled ? 0.4 : pressed ? 0.6 : 1,
      })}
    >
      <Text style={{ color: primary ? t.canvas : t.ink, fontSize: 15, fontWeight: "600" }}>
        {label}
      </Text>
    </Pressable>
  );
}

function Row({ children }: PropsWithChildren) {
  return <View style={{ flexDirection: "row", gap: spacing.sm }}>{children}</View>;
}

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
      <Card title="Here's your day">
        <Text style={{ color: t.secondary, fontSize: 15 }}>
          This is your real briefing. Add any workspace you haven't set up from the bottom.
        </Text>
        <Row>
          <Choice primary label="Next" onPress={() => onStep(stepAfterDay(setup))} />
        </Row>
      </Card>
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
      <Card title="Add nohmi to your Claude or Codex?">
        <Text style={{ color: t.secondary, fontSize: 15 }}>
          Paste one message into a new chat. Every hour nohmi puts what needs you first and brings
          you yes or no questions. It never changes mail, tasks, events or money itself.
        </Text>
        <Row>
          <Choice primary label="Share message" disabled={busy} onPress={() => void share()} />
          <Choice label="Not now" disabled={busy} onPress={() => onStep("briefing")} />
        </Row>
      </Card>
    );
  }

  if (step === "briefing") {
    const valid = Number.isInteger(minute) && minute >= 0 && minute <= 1439;

    return (
      <Card
        title={`Send your morning briefing at ${formatMorningMinute(setup.morningBriefing.minute)}?`}
      >
        <Text style={{ color: t.secondary, fontSize: 15 }}>
          One notification each morning, quiet days included. You can turn it off in Settings.
        </Text>
        {choosing && <ProfileTime label="Briefing time" value={minute} onChange={setMinute} />}
        <Row>
          {choosing ? (
            <Choice
              primary
              label={valid ? `Use ${formatMorningMinute(minute)}` : "Choose a time"}
              disabled={morning.isPending || !valid}
              onPress={() => onStep("morning")}
            />
          ) : (
            <>
              <Choice
                primary
                label="Yes"
                disabled={morning.isPending}
                onPress={() => onStep("morning")}
              />
              <Choice label="Change time" onPress={() => setChoosing(true)} />
            </>
          )}
        </Row>
      </Card>
    );
  }

  const kind = step === "morning" ? "morning" : "night";
  return (
    <Card
      title={
        kind === "morning"
          ? "Want a one-minute morning check-in?"
          : "Want a one-minute evening check-in?"
      }
    >
      <View accessibilityLabel={`${kind === "morning" ? "Morning" : "Evening"} check-in steps`}>
        {defaultRitualSteps[kind].map((label) => (
          <View
            key={label}
            style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 28 }}
          >
            <Icon name="check" size={14} color={t.secondary} />
            <Text style={{ color: t.ink, fontSize: 15 }}>{label}</Text>
          </View>
        ))}
      </View>
      <Row>
        <Choice primary label="Yes" disabled={busy} onPress={() => void answerRitual(kind, true)} />
        <Choice label="No" disabled={busy} onPress={() => void answerRitual(kind, false)} />
      </Row>
    </Card>
  );
}

/**
 * After an agent is connected, Today asks once whether the agent's order is right, on the real
 * briefing. "Not quite" opens the agent chat to say what should come first.
 */
export function AgentOrderQuestion({ onAnswer }: { onAnswer: (right: boolean) => void }) {
  const t = useTheme();
  return (
    <Card title="Is this the right order for today?">
      <Text style={{ color: t.secondary, fontSize: 15 }}>
        Your agent ranked what needs you. Tell it if something should come first.
      </Text>
      <Row>
        <Choice primary label="Yes" onPress={() => onAnswer(true)} />
        <Choice label="Not quite" onPress={() => onAnswer(false)} />
      </Row>
    </Card>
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
