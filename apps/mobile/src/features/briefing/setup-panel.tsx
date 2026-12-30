import { formatMorningMinute, type TodayGlance, type TodaySetup } from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { actionToast } from "../../components/action-toast";
import { plainReason } from "../../lib/plain-reason";
import { useAuth } from "../auth/context";
import { OrderPicture, ThingPicture } from "../decisions/decision-pictures";
import type { DecisionResult, OwnDecision } from "../decisions/decision-stack";
import { ProfileTime } from "../settings/profile-time";
import { turnOnPath } from "../settings/turn-on-path";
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

export type SetupStep = "agent" | "briefing" | "morning" | "evening";

/**
 * The coordinator is the first agent, offered first (decided December 8). Skip the question when it
 * is already added.
 */
export const firstSetupStep = (setup: TodaySetup): SetupStep =>
  setup.agents.coordinator ? "briefing" : "agent";

const asker = { label: "Today", icon: "today" } as const;
/** The answer shows at once: the next question takes its place. */
const answered: DecisionResult = { outcome: "applied", title: "Saved" };
const kept: DecisionResult = { outcome: "abandoned" };

/**
 * The one-time setup questions, first in the decision stack over the real briefing, the first time
 * the person lands on Today after any workspace is set up. Every answer is a tap. Leaving at any
 * point keeps the defaults: the morning briefing stays on at its time and check-ins stay off.
 */
export function useSetupDecisions(glance: TodayGlance | null, flow: SetupFlow): OwnDecision[] {
  const { session, state } = useAuth();
  const client = useQueryClient();
  const morning = useMorningBriefingChange();
  const [chosen, setMinute] = useState<number | null>(null);
  // Until the last answer these choices belong only to this visit. Abandoning setup must not
  // change a time or enable or disable an existing ritual.
  const morningEnabled = useRef(false);
  const { setup, step, onStep } = flow;
  if (flow.askOrder) {
    const names = (glance?.needsYou ?? [])
      .filter((item) => item.kind !== "decision")
      .map((item) => item.title);
    return [
      {
        key: "today:order",
        workspace: "tasks",
        from: asker,
        quiet: true,
        question: "Is this the right order?",
        ...(names.length > 0 && {
          detail: names.slice(0, 3).join(", "),
          picture: <OrderPicture names={names} />,
        }),
        reason: "Your agent ranked what needs you.",
        noLabel: "Change it",
        yesLabel: "Looks right",
        decide: async (side) => {
          flow.answerOrder(side === "yes");
          return answered;
        },
      },
    ];
  }
  if (!step || !setup || !glance) return [];
  const minute = chosen ?? setup.morningBriefing.minute;
  const base = {
    key: `today:setup:${step}`,
    workspace: "tasks",
    from: asker,
    quiet: true,
  } as const;

  if (step === "agent")
    return [
      {
        ...base,
        question: "Let Claude or Codex keep Today in order?",
        picture: <ThingPicture icon="agent" title="Your own Claude or Codex" />,
        reason:
          "It puts what needs you first and asks you yes or no. It never changes anything itself.",
        noLabel: "Not now",
        yesLabel: "Turn on",
        decide: async (side) => {
          if (side === "yes") router.push(turnOnPath(["coordinator"]));
          await onStep("briefing");
          return answered;
        },
      },
    ];

  if (step === "briefing")
    return [
      {
        ...base,
        question: `Send your morning briefing at ${formatMorningMinute(minute)}?`,
        picture: (
          <ThingPicture
            icon="notification"
            title={formatMorningMinute(minute)}
            sub="Every morning"
          />
        ),
        reason: "One notification each morning, quiet days included.",
        more: "Change the time",
        body: <ProfileTime label="Briefing time" value={minute} onChange={setMinute} />,
        yesLabel: "Send it",
        noLabel: null,
        canYes: Number.isInteger(minute) && minute >= 0 && minute <= 1439,
        decide: async () => {
          await onStep("morning");
          return answered;
        },
      },
    ];

  const kind = step === "morning" ? "morning" : "night";
  const steps = defaultRitualSteps[kind].map(({ label }) => label);
  const finish = async (evening: boolean): Promise<DecisionResult> => {
    const timeZone = state.user?.planningTimezone ?? glance.timeZone;
    try {
      await morning.mutateAsync({ enabled: true, minute });
    } catch {
      // The settings mutation already reported the error.
      await onStep("briefing");
      return kept;
    }
    for (const [ritual, answer] of [
      ["morning", morningEnabled.current],
      ["night", evening],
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
        ).error(plainReason(error));
        await onStep(ritual === "morning" ? "morning" : "evening");
        return kept;
      }
    }
    // The question stays when setup itself couldn't be marked as finished, so it can be retried.
    return (await onStep("done")) ? answered : kept;
  };
  return [
    {
      ...base,
      question:
        kind === "morning"
          ? "Want a one-minute morning check-in?"
          : "Want a one-minute evening check-in?",
      detail: steps.join(", "),
      picture: <OrderPicture names={steps} />,
      yesLabel: "Turn on",
      noLabel: "Leave off",
      decide: async (side) => {
        if (kind === "night") return finish(side === "yes");
        morningEnabled.current = side === "yes";
        await onStep("evening");
        return answered;
      },
    },
  ];
}

type SetupFlow = ReturnType<typeof useTodaySetupFlow>;

/**
 * Drives Today's one-time setup and the agent order question from the account's setup state. After
 * an agent is connected, Today asks once whether its order is right; "Change it" opens the chat.
 */
export function useTodaySetupFlow(glance: TodayGlance | null) {
  const setup = useTodaySetup();
  const step = useTodaySetupStep();
  const [current, setCurrent] = useState<SetupStep | null>(null);
  const recorded = useRef(false);
  const offered = shouldOfferSetup(setup.data, glance) ? setup.data : undefined;
  useEffect(() => {
    if (!offered || recorded.current) return;
    recorded.current = true;
    setCurrent(firstSetupStep(offered));
    // Once per account: from here on, leaving keeps the defaults and setup does not return.
    step.mutate("seen");
  }, [offered, step]);
  /** False only when setup could not be marked as finished. */
  const onStep = async (next: SetupStep | "done") => {
    if (next === "done") {
      // Leave setup only once completion is saved. A failure gets one Sonner error and keeps the
      // last question on screen, so answering it again retries.
      try {
        await step.mutateAsync("completed");
      } catch {
        return false;
      }
      setCurrent(null);
      router.push("/today-set-up");
      return true;
    }
    setCurrent(next);
    return true;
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
