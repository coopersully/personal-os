import type { TodayGlance } from "@personal-os/domain";
import { router } from "expo-router";
import { useState } from "react";
import { OrderPicture } from "../decisions/decision-pictures";
import type { OwnDecision } from "../decisions/decision-stack";
import { shouldAskAgentOrder, useTodaySetup, useTodaySetupStep } from "./setup-data";

/**
 * After an agent is connected, Today asks once whether its order is right. "Change it" opens the
 * chat. `worthAsking` holds the question back while the order can't be trusted.
 */
export function useOrderQuestion(glance: TodayGlance | null, worthAsking: boolean): OwnDecision[] {
  const setup = useTodaySetup();
  const step = useTodaySetupStep();
  // Answered on this device: never ask again here, even before the account confirms it. A failed
  // save gets one Sonner error and the question returns on a later visit.
  const [answered, setAnswered] = useState(false);
  if (answered || !worthAsking || !shouldAskAgentOrder(setup.data, glance)) return [];
  const names = (glance?.needsYou ?? [])
    .filter((item) => item.kind !== "decision")
    .map((item) => item.title);
  return [
    {
      key: "today:order",
      workspace: "tasks",
      from: { label: "Today", icon: "today" },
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
        setAnswered(true);
        step.mutate("agent_order_asked");
        if (side === "no") router.push("/agent-chat");
        // The answer shows at once: the next question takes its place.
        return { outcome: "applied", title: "Saved" };
      },
    },
  ];
}
