import {
  type RitualDefinition,
  type RitualStep,
  ritualDefinitionInputSchema,
  type TodayGlance,
  type TodayMorningBriefingUpdate,
  type TodaySetup,
} from "@personal-os/domain";
import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Platform } from "react-native";
import { actionToast } from "../../components/action-toast";
import { useAuth } from "../auth/context";
import { ritualDeviceId } from "../rituals/device";

/** The account's current check-in, as Today's ritual card caches it. */
export const currentRitualKey = (owner: string | undefined) => ["today", owner, "ritual"] as const;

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

const morningKey = (owner: string | undefined) => [...todaySetupKey(owner), "morning"];

/** Overlay pending edits for display only. The account cache always holds confirmed values. */
export function useMorningBriefing() {
  const { state } = useAuth();
  const saved = useTodaySetup().data?.morningBriefing;
  const pending = useMutationState({
    filters: { mutationKey: morningKey(state.user?.id), status: "pending" },
    select: (mutation) => mutation.state.variables as TodayMorningBriefingUpdate,
  });
  if (!saved) return undefined;
  const visible = { ...saved };
  for (const change of pending) Object.assign(visible, change);
  return visible;
}

export function useMorningBriefingChange() {
  const { state, session } = useAuth();
  const owner = state.user?.id;
  const client = useQueryClient();
  const key = todaySetupKey(owner);
  const mutationKey = morningKey(owner);
  return useMutation({
    mutationKey,
    scope: { id: JSON.stringify(key) },
    mutationFn: (change: TodayMorningBriefingUpdate) => session.api().updateMorningBriefing(change),
    onMutate: () => client.cancelQueries({ queryKey: key }),
    onError: (error, change) => {
      // Queued edits run in order. Stay quiet only when later edits replace every field this one
      // tried to change; an edit to another field still needs its own error.
      const later = client
        .getMutationCache()
        .findAll({ mutationKey, status: "pending" })
        .map((mutation) => mutation.state.variables as TodayMorningBriefingUpdate)
        .filter((variables) => variables !== change);
      const fields = Object.keys(change) as (keyof TodayMorningBriefingUpdate)[];
      const replaced = fields.every((field) => later.some((next) => next[field] !== undefined));
      if (!replaced) actionToast("Morning briefing not saved").error(message(error));
      if (later.length === 0) void client.invalidateQueries({ queryKey: key });
    },
    onSuccess: (setup) => client.setQueryData(key, setup),
  });
}

/** Off until the person asks for it. A failed save restores the saved value with one error. */
export function useDecisionAlertsChange() {
  const { state, session } = useAuth();
  const client = useQueryClient();
  const key = todaySetupKey(state.user?.id);
  return useMutation({
    scope: { id: JSON.stringify(key) },
    mutationFn: (enabled: boolean) => session.api().updateDecisionAlerts({ enabled }),
    onMutate: () => client.cancelQueries({ queryKey: key }),
    onError: (error) => {
      actionToast("Decision alerts not saved").error(message(error));
      void client.invalidateQueries({ queryKey: key });
    },
    onSuccess: (setup) => client.setQueryData(key, setup),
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
    scope: { id: JSON.stringify(key) },
    mutationFn: (step: "seen" | "completed" | "agent_order_asked") =>
      session.api().recordTodaySetupStep(step),
    // A setup read already in flight must not land after the answer and bring the question back.
    onMutate: () => client.cancelQueries({ queryKey: key }),
    onError: (error, step) => actionToast(stepFailure[step]).error(message(error)),
    onSuccess: (setup) => client.setQueryData(key, setup),
  });
}

/** The steps a new morning or evening check-in starts with. Each one does its own work. */
export const defaultRitualSteps: Record<"morning" | "night", readonly Omit<RitualStep, "id">[]> = {
  morning: [
    { label: "Glance at today's briefing", kind: "checkbox", type: "show", source: "today.glance" },
    { label: "Pick the one thing that matters most", kind: "short_text", suggest: "today.tasks" },
    { label: "How did you sleep?", kind: "number", suggest: "rating" },
  ],
  night: [
    { label: "Check off what got done", kind: "short_text", suggest: "today.sort" },
    { label: "Glance at tomorrow", kind: "checkbox", suggest: "tomorrow" },
    { label: "What’s on your mind?", kind: "short_text" },
  ],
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
    existing?.steps ?? defaultRitualSteps[kind].map((step) => ({ id: randomUUID(), ...step }));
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
