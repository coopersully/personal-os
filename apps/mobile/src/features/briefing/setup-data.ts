import {
  type RitualDefinition,
  type RitualStep,
  ritualDefinitionInputSchema,
  type TodayGlance,
  type TodayMorningBriefingUpdate,
  type TodaySetup,
} from "@personal-os/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Platform } from "react-native";
import { actionToast } from "../../components/action-toast";
import { useAuth } from "../auth/context";
import { ritualDeviceId } from "../rituals/device";

export const todaySetupKey = (owner: string | undefined) => ["today", owner, "setup"] as const;

type Api = ReturnType<ReturnType<typeof useAuth>["session"]["api"]>;

const message = (error: unknown) =>
  error instanceof Error && error.message ? error.message : "Try again in a moment.";

/** Setup progress and the morning briefing setting, read from the account (not this device). */
export function useTodaySetup() {
  const { state, session } = useAuth();
  const owner = state.user?.id;
  return useQuery({
    queryKey: todaySetupKey(owner),
    queryFn: () => session.api().getTodaySetup(),
    enabled: !!owner,
    staleTime: 60_000,
  });
}

/**
 * Setup and the briefing setting are iPhone-only for now: the web time field is typed, and setup
 * is tap-only. Web setup and the web briefing setting are a documented follow-up.
 */
export const todaySetupAvailable = () => Platform.OS !== "web";

/** Morning briefing saves run one at a time, in the order the person made them. */
export const MORNING_BRIEFING_SCOPE = "today-morning-briefing";
// Shared by every mounted editor, so only the newest change ever writes the cached setting.
let latestMorningChange = 0;

/**
 * Autosaves a morning briefing change: the switch or the time shows the new value at once, a
 * confirmed save stays silent, and a failure restores the saved value with one Sonner error.
 *
 * A spinning picker can send several changes. They share one mutation scope, so the server applies
 * them in order, and only the newest change's response or failure touches the cache or reports:
 * an older response never overwrites a newer value, and a failing burst shows one Sonner error.
 */
export function useMorningBriefingChange() {
  const { state, session } = useAuth();
  const owner = state.user?.id;
  const client = useQueryClient();
  const key = todaySetupKey(owner);
  return useMutation({
    scope: { id: MORNING_BRIEFING_SCOPE },
    mutationFn: (change: TodayMorningBriefingUpdate) => session.api().updateMorningBriefing(change),
    onMutate: async (change) => {
      latestMorningChange += 1;
      const sequence = latestMorningChange;
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<TodaySetup>(key);
      if (previous)
        client.setQueryData<TodaySetup>(key, {
          ...previous,
          morningBriefing: { ...previous.morningBriefing, ...change },
        });
      return { previous, sequence };
    },
    onError: (error, _change, context) => {
      // Only the newest change reports, so a failing burst of picker changes shows one error.
      if (context?.sequence !== latestMorningChange) return;
      actionToast("Morning briefing not saved").error(message(error));
      // Show the account's real setting again rather than a guess.
      void client.invalidateQueries({ queryKey: key });
      if (context.previous) client.setQueryData(key, context.previous);
    },
    onSuccess: (setup, _change, context) => {
      if (context?.sequence === latestMorningChange) client.setQueryData(key, setup);
    },
  });
}

const stepFailure: Record<"seen" | "completed" | "agent_order_asked", string> = {
  seen: "Today setup not saved",
  completed: "Today setup not saved",
  agent_order_asked: "Answer not saved",
};

/**
 * Records a setup step for the account. Replays are harmless; the server keeps the first time. A
 * failure gets one Sonner error.
 */
export function useTodaySetupStep() {
  const { state, session } = useAuth();
  const client = useQueryClient();
  const key = todaySetupKey(state.user?.id);
  return useMutation({
    mutationFn: (step: "seen" | "completed" | "agent_order_asked") =>
      session.api().recordTodaySetupStep(step),
    // A setup read already in flight must not land after the answer and bring the question back.
    onMutate: () => client.cancelQueries({ queryKey: key }),
    onError: (error, step) => actionToast(stepFailure[step]).error(message(error)),
    onSuccess: (setup) => client.setQueryData(key, setup),
  });
}

/** The steps a new morning or evening check-in starts with. Each is a single tap. */
export const defaultRitualSteps: Record<"morning" | "night", readonly string[]> = {
  morning: ["Glance at today's briefing", "Pick the one thing that matters most"],
  night: ["Check off what got done", "Glance at tomorrow"],
};

/**
 * Turns a morning or evening check-in on or off through the ritual settings API, keeping any
 * existing title, time and steps. Turning off a ritual that does not exist writes nothing.
 */
export async function setRitualEnabled(
  api: Api,
  kind: "morning" | "night",
  enabled: boolean,
  timeZone: string,
) {
  const { rituals } = await api.listRituals();
  const template = kind === "morning" ? "morning" : "evening";
  const existing: RitualDefinition | undefined = rituals.find(
    (ritual) => ritual.template === template,
  );
  if (!existing && !enabled) return;
  if (existing && existing.enabled === enabled) return;
  const steps: RitualStep[] =
    existing?.steps ??
    defaultRitualSteps[kind].map((label) => ({ id: randomUUID(), label, kind: "checkbox" }));
  await api.saveRitual(
    existing?.id ?? randomUUID(),
    ritualDefinitionInputSchema.parse({
      ...existing,
      requestId: randomUUID(),
      deviceId: await ritualDeviceId(),
      expectedRevision: existing?.revision ?? 0,
      owner: existing?.owner ?? "today",
      template,
      title: existing?.title ?? (kind === "morning" ? "Morning" : "Evening"),
      enabled,
      time: existing?.time ?? (kind === "morning" ? "08:00" : "20:00"),
      ...(existing?.reminderTime ? { reminderTime: existing.reminderTime } : {}),
      timeZone: existing?.timeZone ?? timeZone,
      steps,
    }),
  );
}

/**
 * Setup appears once any one workspace is set up (the account's own signal, not the glance verdict:
 * Tasks is always readable, so the verdict is never "not set up") and the account has never seen
 * it. An unknown signal waits.
 */
export function shouldOfferSetup(setup: TodaySetup | undefined, glance: TodayGlance | null) {
  return (
    todaySetupAvailable() &&
    !!setup &&
    !!glance &&
    setup.status === "not_started" &&
    setup.workspaceSetUp === true
  );
}

/**
 * Seam: whether another workspace already asked its interrupt question for today. No workspace
 * records that yet, so Today asks the agent order question the first time on its own.
 */
export function orderQuestionAskedElsewhere(_setup: TodaySetup): boolean {
  return false;
}

/** After an agent is connected, Today asks once whether its order is right. */
export function shouldAskAgentOrder(setup: TodaySetup | undefined, glance: TodayGlance | null) {
  return (
    !!setup &&
    !!glance &&
    glance.agentConnected &&
    setup.status !== "not_started" &&
    setup.agentOrderAskedAt === null &&
    glance.needsYou.length >= 2 &&
    !orderQuestionAskedElsewhere(setup)
  );
}
