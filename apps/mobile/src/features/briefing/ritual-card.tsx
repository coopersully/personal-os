import {
  latestRitualResponses,
  type RitualActionInput,
  type RitualOccurrence,
  type RitualState,
  type RitualStep,
  ritualAnswerIsValid,
  ritualDefinitionForDate,
  ritualIsAnswered,
  ritualShouldPresent,
} from "@personal-os/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useState } from "react";
import { Modal, Pressable, Text, TextInput, View } from "react-native";
import { toast } from "sonner-native";
import { Icon } from "../../components/icons";
import { SheetHeader } from "../../components/sheet-header";
import { radius, spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { ritualDeviceId } from "../rituals/device";
import { errorMessage } from "../tasks/data";
import { confirm } from "../tasks/ui";

const ritualKey = (owner: string | undefined) => ["today", owner, "ritual"] as const;
const ritualName = (occurrence: RitualOccurrence) =>
  occurrence.definition.kind === "night" ? "Evening check-in" : "Morning check-in";

/**
 * The due morning or evening ritual as a resting card. It never covers the screen and never opens
 * itself: the person opens the checklist when ready, and Skip is one ordinary confirmation.
 * Streaks are quiet information only.
 *
 * Seam: ritual pre-fill belongs here once an agent is connected (`glance.agentConnected`); there
 * is no pre-fill API yet, so the checklist always starts from the person's own answers.
 */
export function TodayRitualCard() {
  const t = useTheme();
  const { session, state: auth } = useAuth();
  const api = session.api();
  const owner = auth.user?.id;
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ritualKey(owner),
    queryFn: async () => ({ state: await api.getCurrentRitual(), receivedAt: Date.now() }),
    enabled: !!owner,
    refetchInterval: 60_000,
    meta: { scopedReadFeedback: true },
  });
  const snapshot = query.data;
  const occurrence = snapshot?.state.current ?? null;
  // Server time plus elapsed local time, so a wrong device clock cannot show or hide the card.
  const now = snapshot
    ? new Date(Date.parse(snapshot.state.serverNow) + Date.now() - snapshot.receivedAt)
    : null;
  if (!snapshot || !occurrence || !now || !ritualShouldPresent(occurrence, now.toISOString()))
    return null;
  const current = occurrence;
  const steps = ritualDefinitionForDate(current.definition, current.scheduledLocalDate).steps;
  const name = ritualName(current);
  const accept = (next: RitualState) =>
    client.setQueryData(ritualKey(owner), { state: next, receivedAt: Date.now() });
  const mutation = async () => ({
    requestId: randomUUID(),
    deviceId: await ritualDeviceId(),
    expectedRevision: current.revision,
    observedAt: new Date().toISOString(),
  });

  async function act(kind: Extract<RitualActionInput["kind"], "skip" | "complete">) {
    if (busy) return;
    setBusy(true);
    const id = toast.loading(kind === "skip" ? "Skipping check-in…" : "Finishing check-in…");
    try {
      const result = await api.recordRitualAction(current.id, { ...(await mutation()), kind });
      accept(result.state);
      if (result.outcome === "applied") {
        toast.success(kind === "skip" ? "Check-in skipped" : "Check-in complete", { id });
        setOpen(false);
      } else
        toast.error("This check-in changed", { id, description: "Open it again to continue." });
    } catch (error) {
      toast.error(
        kind === "skip" ? "Couldn’t skip this check-in" : "Couldn’t finish this check-in",
        {
          id,
          description: errorMessage(error),
        },
      );
    } finally {
      setBusy(false);
    }
  }

  /** Answers save silently; only a failure reaches Sonner. */
  async function answer(step: RitualStep, value: string | boolean) {
    try {
      accept(
        await api.saveRitualResponse(current.id, step.id, {
          ...(await mutation()),
          value,
          submitted: ritualAnswerIsValid(step, value),
        }),
      );
    } catch (error) {
      toast.error("Couldn’t save this answer", { description: errorMessage(error) });
    }
  }

  const answers = latestRitualResponses(current);
  const streak = snapshot.state.streakCount ?? 0;
  return (
    <View
      accessibilityLabel={name}
      style={{
        backgroundColor: t.surface,
        borderRadius: radius.panel,
        padding: spacing.md,
        gap: spacing.sm,
      }}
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
        <CardButton label="Open" primary onPress={() => setOpen(true)} />
        <CardButton
          label="Skip"
          disabled={busy}
          onPress={() =>
            confirm(
              `Skip today’s ${name.toLowerCase()}?`,
              "Today stays the same. You can check in again next time.",
              () => void act("skip"),
            )
          }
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
          <View style={{ padding: spacing.lg, gap: spacing.sm }}>
            {steps.map((step) => (
              <RitualStepRow
                key={step.id}
                step={step}
                value={answers[step.id]?.value}
                save={(value) => void answer(step, value)}
              />
            ))}
            <CardButton
              label="Done"
              primary
              disabled={busy || !ritualIsAnswered(current)}
              onPress={() => void act("complete")}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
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

function CardButton({
  label,
  onPress,
  primary = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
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
