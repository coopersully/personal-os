import { ApiClientError } from "@personal-os/api-client";
import {
  latestRitualResponses,
  type RitualActionInput,
  type RitualOccurrence,
  type RitualState,
  type RitualStep,
  type RitualTemplate,
  ritualAnswerIsValid,
  ritualDefinitionForDate,
  ritualIsAnswered,
  ritualPhase,
  ritualShouldPresent,
  ritualSkipUndoMs,
  ritualStepType,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import {
  Modal,
  Pressable,
  type StyleProp,
  Text,
  TextInput,
  View,
  type ViewStyle,
} from "react-native";
import { actionToast, dismissToast } from "../../components/action-toast";
import { Icon } from "../../components/icons";
import { KeyboardSheetBody } from "../../components/keyboard-scroll-view";
import { SheetHeader } from "../../components/sheet-header";
import { radius, spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { InboxStack } from "../decisions/inbox-stack";
import { ritualDeviceId } from "../rituals/device";
import { errorMessage } from "../tasks/data";
import { type RitualLiveActivity, syncRitualLiveActivity } from "../widgets/ritual-live-activity";
import { glanceKey } from "./live-data";
import { chartWorkspaces, RitualSourceStepRow } from "./ritual-source-step";
import { currentRitualKey } from "./setup-data";

const ritualKey = currentRitualKey;
type Snapshot = { state: RitualState; receivedAt: number };
const isConflict = (error: unknown) => error instanceof ApiClientError && error.status === 409;
const ritualName = (occurrence: RitualOccurrence) => occurrence.definition.title;

/**
 * The due morning or evening ritual as a resting card. It never covers the screen and never opens
 * itself: the person opens the checklist when ready. Skip is one tap (Dec 8 rituals decision 6)
 * with a ten-second Undo on its Sonner result. The ritual finishes on its own once every step is
 * answered. Streaks are a quiet number only.
 *
 * Seam: ritual pre-fill belongs here once an agent is connected (`glance.agentConnected`); there
 * is no pre-fill API yet, so the checklist always starts from the person's own answers.
 */
export function TodayRitualCard({ style }: { style?: StyleProp<ViewStyle> } = {}) {
  const t = useTheme();
  const { session, state: auth } = useAuth();
  const api = session.api();
  const owner = auth.user?.id;
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ritualKey(owner),
    queryFn: async (): Promise<Snapshot> => ({
      state: await api.getCurrentRitual(),
      receivedAt: Date.now(),
    }),
    enabled: !!owner,
    refetchInterval: 60_000,
    meta: { scopedReadFeedback: true },
  });
  // A failed read never hides the card silently: one deduplicated, retryable Sonner error.
  const feedbackId = `today-ritual-${owner}`;
  const failed = query.isError;
  const refetch = useRef(query.refetch);
  refetch.current = query.refetch;
  useEffect(() => {
    if (failed)
      actionToast("Couldn’t check your check-in").error({
        id: feedbackId,
        description: "Today will try again shortly.",
        action: { label: "Retry", onClick: () => void refetch.current() },
      });
    else dismissToast(feedbackId);
  }, [failed, feedbackId]);
  useEffect(() => () => void dismissToast(feedbackId), [feedbackId]);
  // Answers, Done and Skip run one at a time so each write carries the latest revision.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const snapshot = query.data;
  const occurrence = snapshot?.state.current ?? null;
  // Server time plus elapsed local time, so a wrong device clock cannot show or hide the card.
  const now = snapshot
    ? new Date(Date.parse(snapshot.state.serverNow) + Date.now() - snapshot.receivedAt)
    : null;
  const due = !!occurrence && !!now && ritualShouldPresent(occurrence, now.toISOString());
  const live = snapshot ? ritualLiveActivity(due ? occurrence : null) : undefined;
  const liveKey = live === undefined ? undefined : JSON.stringify(live);
  // The Live Activity follows the card: shown while the ritual is due (if its setting is on) and
  // ended once it is done, skipped or over. Nothing changes until the first read arrives.
  useEffect(() => {
    if (liveKey === undefined) return;
    void syncRitualLiveActivity(JSON.parse(liveKey) as RitualLiveActivity | null);
  }, [liveKey]);
  if (!snapshot || !occurrence || !now || !due) return null;
  const current = occurrence;
  const steps = ritualDefinitionForDate(current.definition, current.scheduledLocalDate).steps;
  const name = ritualName(current);
  const accept = (next: RitualState) =>
    client.setQueryData<Snapshot>(ritualKey(owner), { state: next, receivedAt: Date.now() });
  /** The occurrence as the cache holds it now, or null once it is settled or replaced. */
  const latest = () => {
    const cached = client.getQueryData<Snapshot>(ritualKey(owner))?.state.current;
    return cached?.id === current.id && cached.status === "pending" ? cached : null;
  };
  const reread = async () => accept(await api.getCurrentRitual());
  const mutation = async (revision: number) => ({
    requestId: randomUUID(),
    deviceId: await ritualDeviceId(),
    expectedRevision: revision,
    observedAt: new Date().toISOString(),
  });
  function enqueue<T>(work: () => Promise<T>) {
    const next = queue.current.then(work, work);
    queue.current = next.catch(() => {});
    return next;
  }

  /** Records Done or Skip at the latest revision; one revision conflict rereads and reapplies. */
  async function act(kind: Extract<RitualActionInput["kind"], "skip" | "complete">) {
    if (busy) return;
    setBusy(true);
    const id = actionToast(
      kind === "skip" ? "Skipping check-in…" : "Finishing check-in…",
    ).loading();
    try {
      const outcome = await enqueue(async () => {
        for (let attempt = 0; attempt < 2; attempt++) {
          const target = latest();
          if (!target) return "changed";
          const result = await api.recordRitualAction(target.id, {
            ...(await mutation(target.revision)),
            kind,
          });
          accept(result.state);
          if (result.outcome === "applied") return "applied";
          if (result.outcome !== "conflict") return "changed";
        }
        return "changed";
      });
      if (outcome === "applied" && kind === "skip") {
        actionToast(`${name} skipped`).success({
          id,
          duration: ritualSkipUndoMs,
          action: { label: "Undo", onClick: () => void undoSkip() },
        });
        setOpen(false);
      } else if (outcome === "applied") {
        actionToast(`${name} complete`).success({ id });
        setOpen(false);
      } else
        actionToast("This check-in changed").error({
          id,
          description: "Open it again to continue.",
        });
    } catch (error) {
      actionToast(
        kind === "skip" ? "Couldn’t skip this check-in" : "Couldn’t finish this check-in",
      ).error({ id, description: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  /** Reopens the skipped occurrence while its window is still open. */
  async function undoSkip() {
    const id = actionToast("Reopening the ritual…").loading();
    try {
      const outcome = await enqueue(async () => {
        const target = client.getQueryData<Snapshot>(ritualKey(owner))?.state.current;
        if (target?.id !== current.id || target.status !== "skipped") return "changed";
        const result = await api.recordRitualAction(target.id, {
          ...(await mutation(target.revision)),
          kind: "undo_skip",
        });
        accept(result.state);
        return result.outcome;
      });
      if (outcome === "applied") actionToast(`${name} is open again`).success({ id });
      else actionToast("This ritual can no longer be reopened.").error({ id });
    } catch (error) {
      actionToast("This ritual can no longer be reopened.").error({
        id,
        description: errorMessage(error),
      });
    }
  }

  /** Answers save silently in order; a revision conflict rereads once, then only a failure toasts. */
  function answer(step: RitualStep, value: string | boolean) {
    const save = async () => {
      const target = latest();
      if (!target) return;
      const next = await api.saveRitualResponse(target.id, step.id, {
        ...(await mutation(target.revision)),
        value,
        submitted: ritualAnswerIsValid(step, value),
      });
      accept(next);
      // The last answer finishes the ritual on the server, like Done.
      if (next.current?.id === target.id && next.current.status === "completed") {
        setOpen(false);
        actionToast(`${name} complete`).success();
      }
    };
    void enqueue(async () => {
      try {
        try {
          await save();
        } catch (error) {
          if (!isConflict(error)) throw error;
          await reread();
          await save();
        }
      } catch (error) {
        actionToast("Couldn’t save this answer").error({ description: errorMessage(error) });
      }
    });
  }

  const answers = latestRitualResponses(current);
  const streak = snapshot.state.streakCount ?? 0;
  return (
    <View
      accessibilityLabel={name}
      style={[
        {
          backgroundColor: t.surface,
          borderRadius: radius.panel,
          padding: spacing.md,
          gap: spacing.sm,
        },
        style,
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
        <Icon name="today" color={t.secondary} size={16} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{name}</Text>
          <Text style={{ color: t.secondary, fontSize: 13 }}>
            {[
              `${steps.length} ${steps.length === 1 ? "step" : "steps"}`,
              streak > 1 ? `${streak}-day streak` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: spacing.sm }}>
        <CardButton
          label="Open"
          accessibilityLabel={`Open ${name.toLowerCase()}`}
          primary
          onPress={() => setOpen(true)}
        />
        <CardButton
          label="Skip"
          accessibilityLabel={`Skip ${name.toLowerCase()}`}
          disabled={busy}
          onPress={() => void act("skip")}
        />
      </View>
      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: t.canvas }}>
          <SheetHeader title={name} onClose={() => setOpen(false)} />
          <KeyboardSheetBody
            testID="ritual-fields"
            contentContainerStyle={{ padding: spacing.lg, gap: spacing.sm }}
          >
            {!steps.some((step) => ritualStepType(step) === "decide") && (
              <ChartDecisions owner={owner} template={current.definition.template} />
            )}
            {steps.map((step) =>
              step.source && ritualStepType(step) !== "ask" ? (
                <RitualSourceStepRow
                  key={step.id}
                  step={{ ...step, source: step.source }}
                  template={current.definition.template}
                  done={answers[step.id]?.value === true}
                  onDone={() => answer(step, true)}
                  onOpen={() => setOpen(false)}
                />
              ) : (
                <RitualStepRow
                  key={step.id}
                  step={step}
                  value={answers[step.id]?.value}
                  save={(value) => answer(step, value)}
                />
              ),
            )}
            {steps.some((step) => step.optional) && (
              <CardButton
                label="Done"
                primary
                disabled={busy || !ritualIsAnswered(current)}
                onPress={() => void act("complete")}
              />
            )}
          </KeyboardSheetBody>
        </View>
      </Modal>
    </View>
  );
}

/**
 * What waits on a yes or no, above a morning or evening chart that has no Decide step of its own.
 * It is never a step: it cannot hold up the chart, and it shows nothing when nothing waits or no
 * agent is connected.
 */
function ChartDecisions({
  owner,
  template,
}: {
  owner: string | undefined;
  template: RitualTemplate | null;
}) {
  const { session } = useAuth();
  const chart = template === "morning" || template === "evening";
  const glance = useQuery({
    queryKey: glanceKey(owner),
    queryFn: () => session.api().getTodayGlance(),
    enabled: !!owner && chart,
    staleTime: 30_000,
    meta: { scopedReadFeedback: true },
  });
  if (!chart || !glance.data?.agentConnected) return null;
  return <InboxStack heading="Decide" workspaces={chartWorkspaces(template)} />;
}

function RitualStepRow({
  step,
  value,
  save,
}: {
  step: RitualStep;
  value: string | boolean | undefined;
  save: (value: string | boolean) => void;
}) {
  const t = useTheme();
  const [draft, setDraft] = useState(typeof value === "string" ? value : "");
  const label = step.optional ? `${step.label} (optional)` : step.label;
  if (step.kind === "checkbox")
    return (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={step.label}
        accessibilityState={{ checked: value === true }}
        onPress={() => save(value !== true)}
        style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 }}
      >
        <Icon name={value === true ? "check" : "add"} color={t.secondary} size={18} />
        <Text style={{ color: t.ink, fontSize: 16, flex: 1 }}>{label}</Text>
      </Pressable>
    );
  if (step.kind === "multiple_choice")
    return (
      <View style={{ gap: spacing.xs }}>
        <Text style={{ color: t.ink, fontSize: 16 }}>{label}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.xs }}>
          {step.options?.map((option) => (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ checked: value === option }}
              onPress={() => save(option)}
              style={{
                minHeight: 44,
                justifyContent: "center",
                paddingHorizontal: spacing.md,
                borderRadius: 99,
                backgroundColor: value === option ? t.ink : t.surface,
              }}
            >
              <Text style={{ color: value === option ? t.canvas : t.ink }}>{option}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    );
  return (
    <View style={{ gap: spacing.xs }}>
      <Text style={{ color: t.ink, fontSize: 16 }}>{label}</Text>
      <TextInput
        accessibilityLabel={step.label}
        value={draft}
        onChangeText={setDraft}
        onBlur={() => draft !== value && save(draft)}
        onSubmitEditing={() => draft !== value && save(draft)}
        keyboardType={step.kind === "number" ? "decimal-pad" : "default"}
        placeholder={step.kind === "time" ? "07:30" : step.kind === "date" ? "2026-12-07" : ""}
        style={{
          minHeight: 44,
          borderRadius: radius.control,
          backgroundColor: t.surface,
          color: t.ink,
          paddingHorizontal: spacing.md,
        }}
      />
    </View>
  );
}

/** The Live Activity for a due ritual, or null when none should show. */
export function ritualLiveActivity(occurrence: RitualOccurrence | null): RitualLiveActivity | null {
  if (!occurrence?.definition.liveActivity) return null;
  const { steps } = ritualDefinitionForDate(occurrence.definition, occurrence.scheduledLocalDate);
  return {
    ritualId: occurrence.id,
    title: ritualName(occurrence),
    phase: ritualPhase(occurrence.definition),
    stepCount: steps.length,
    endsAt: occurrence.expiresAt,
  };
}

function CardButton({
  label,
  accessibilityLabel,
  onPress,
  primary = false,
  disabled = false,
}: {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 44,
        paddingHorizontal: spacing.lg,
        justifyContent: "center",
        alignItems: "center",
        borderRadius: 99,
        backgroundColor: primary ? t.ink : t.canvas,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: primary ? t.canvas : t.ink, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}
