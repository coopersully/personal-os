import {
  latestRitualResponses,
  type RitualStep,
  ritualAnswerIsValid,
  ritualShouldPresent,
} from "@personal-os/domain";
import { useQueryClient } from "@tanstack/react-query";
import Constants from "expo-constants";
import { randomUUID } from "expo-crypto";
import { router, Stack, useNavigation } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";
import { toast } from "sonner-native";
import { EnumChoice } from "../../components/forms/enum-choice";
import { PlanningPicker } from "../../components/forms/planning-picker";
import { GlassSurface } from "../../components/glass-surface";
import { Icon } from "../../components/icons";
import { Screen } from "../../components/screen";
import { SheetHeader } from "../../components/sheet-header";
import { radius, spacing, useTheme } from "../../theme";
import { useAuth } from "../auth/context";
import { TodaySkyProvider, useTodaySky } from "../briefing/sky-context";
import { TodayHeroBackdrop } from "../briefing/today-hero";
import { Action, ReadState } from "../goals/controls";
import { prototypeParameter } from "../prototype/parameters";
import { remainingRitualSteps } from "./activity-state";
import { useCompletionSound } from "./completion-sound";
import { useCurrentRitual } from "./current-query";
import { StreakReel } from "./streak-reel";

export function CurrentRitualScreen() {
  const { state } = useAuth();
  return (
    <TodaySkyProvider enabled={!!state.user} key={state.user?.id}>
      <CurrentRitual />
    </TodaySkyProvider>
  );
}
function CurrentRitual() {
  const { session } = useAuth();
  const client = useQueryClient();
  const { sky, label } = useTodaySky();
  const { key, query } = useCurrentRitual();
  const [pending, setPending] = useState(false);
  const [finished, setFinished] = useState<number | null>(null);
  const completionSound = useCompletionSound();
  const navigation = useNavigation();
  const reducedMotion = useReducedMotion();
  useEffect(() => {
    if (finished === null) return;
    try {
      completionSound.play();
    } catch {
      // Audio is optional; completion and dismissal still work.
    }
    const timer = setTimeout(
      () => {
        if (!navigation.isFocused()) return;
        if (router.canGoBack()) router.back();
        else router.replace("/");
      },
      reducedMotion ? 850 : 1350,
    );
    return () => clearTimeout(timer);
  }, [completionSound, finished, navigation, reducedMotion]);
  const lock = useRef(false);
  const device = useRef(randomUUID());
  const retry = useRef<{ signature: string; requestId: string; observedAt: string } | null>(null);
  const occurrence = query.data?.current;
  const act = async (step?: RitualStep, value?: string | boolean) => {
    if (lock.current || !occurrence) return;
    if (step && (value === undefined || !ritualAnswerIsValid(step, value))) {
      toast.error("Enter an answer before continuing.");
      return;
    }
    lock.current = true;
    setPending(true);
    const epoch = session.epoch();
    const signature = JSON.stringify([occurrence.id, occurrence.revision, step?.id, value]);
    if (retry.current?.signature !== signature)
      retry.current = { signature, requestId: randomUUID(), observedAt: new Date().toISOString() };
    const input = {
      requestId: retry.current.requestId,
      deviceId: device.current,
      expectedRevision: occurrence.revision,
      observedAt: retry.current.observedAt,
    };
    const id = toast.loading(step ? "Saving step…" : "Finishing ritual…");
    try {
      const api = session.api();
      const next = step
        ? await api.saveRitualResponse(occurrence.id, step.id, {
            ...input,
            value: value ?? "",
            submitted: true,
          })
        : await api.recordRitualAction(occurrence.id, { ...input, kind: "complete" });
      if (session.epoch() !== epoch) {
        toast.dismiss(id);
        return;
      }
      if ("outcome" in next) {
        client.setQueryData(key, next.state);
        if (next.outcome !== "applied")
          throw new Error("Your ritual changed. Review it and try again.");
      } else {
        client.setQueryData(key, next);
        const current = next.current;
        if (
          current?.id === occurrence.id &&
          current.status === "pending" &&
          !remainingRitualSteps(current).length
        ) {
          const finish = {
            ...input,
            expectedRevision: current.revision,
            requestId: randomUUID(),
            observedAt: new Date().toISOString(),
          };
          retry.current = {
            ...finish,
            signature: JSON.stringify([current.id, current.revision, undefined, undefined]),
          };
          const result = await api.recordRitualAction(current.id, { ...finish, kind: "complete" });
          if (session.epoch() !== epoch) {
            toast.dismiss(id);
            return;
          }
          client.setQueryData(key, result.state);
          if (result.outcome !== "applied")
            throw new Error("Your ritual changed. Review it and try again.");
          retry.current = null;
          setFinished(result.state.streakCount ?? 1);
          toast.success("Ritual finished", { id });
          return;
        }
      }
      retry.current = null;
      if ("outcome" in next) {
        setFinished(next.state.streakCount ?? 1);
      }
      toast.success(step ? "Step completed" : "Ritual finished", { id });
    } catch (error) {
      if (session.epoch() === epoch) {
        toast.error(error instanceof Error ? error.message : "Couldn’t save the ritual", { id });
        void query.refetch();
      } else toast.dismiss(id);
    } finally {
      lock.current = false;
      setPending(false);
    }
  };
  const active = occurrence && ritualShouldPresent(occurrence, new Date().toISOString());
  const steps = active ? remainingRitualSteps(occurrence) : [];
  const total = active ? occurrence.definition.steps.length : 0;
  const completed = total - steps.length;
  const circumference = 2 * Math.PI * 45;
  return (
    <View style={{ flex: 1 }}>
      <TodayHeroBackdrop />
      <Stack.Screen
        options={{
          title: "",
          headerStyle: { backgroundColor: sky.topColor },
          headerTintColor: sky.ink,
          headerUserInterfaceStyle: sky.chromeDark ? "dark" : "light",
          ...(Constants.executionEnvironment !== "storeClient" && {
            statusBarStyle: sky.chromeDark ? "light" : "dark",
          }),
        }}
      />
      {finished !== null ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.lg }}>
          <GlassSurface
            style={{
              width: 88,
              height: 88,
              borderRadius: 44,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name="save" color={sky.ink} size={42} />
          </GlassSurface>
          <StreakReel
            from={Math.max(0, finished - 1)}
            to={finished}
            color={sky.ink}
            reducedMotion={reducedMotion}
          />
        </View>
      ) : (
        <Screen
          backgroundColor="transparent"
          edgeToEdge
          onRefresh={async () => {
            await query.refetch({ throwOnError: true });
          }}
        >
          <View
            style={{
              paddingHorizontal: spacing.page,
              paddingTop: spacing.xl,
              paddingBottom: spacing.xxl,
              gap: spacing.sm,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
              <View style={{ flex: 1, minWidth: 0, gap: spacing.sm }}>
                <Text
                  accessibilityRole="header"
                  style={{
                    color: sky.ink,
                    fontSize: 34,
                    fontWeight: "600",
                    letterSpacing: -1.1,
                    lineHeight: 39,
                  }}
                >
                  {active ? occurrence.definition.title : "Current ritual"}
                </Text>
                <Text style={{ color: sky.secondary, fontSize: 12 }}>{label}</Text>
              </View>
              {total > 0 && (
                <View
                  accessible
                  accessibilityRole="progressbar"
                  accessibilityValue={{
                    min: 0,
                    max: total,
                    now: completed,
                    text: `${completed} of ${total} steps complete`,
                  }}
                  style={{
                    width: 104,
                    height: 104,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Svg width={104} height={104} style={{ position: "absolute" }}>
                    <Circle
                      cx={52}
                      cy={52}
                      r={37}
                      fill={sky.ink}
                      fillOpacity={0.05}
                      stroke={sky.ink}
                      strokeOpacity={0.13}
                    />
                    <Circle
                      cx={52}
                      cy={52}
                      r={45}
                      stroke={sky.ink}
                      strokeOpacity={0.2}
                      strokeWidth={5}
                      fill="none"
                    />
                    {completed > 0 && (
                      <Circle
                        cx={52}
                        cy={52}
                        r={45}
                        stroke={sky.ink}
                        strokeWidth={5}
                        fill="none"
                        strokeLinecap="round"
                        strokeDasharray={[circumference, circumference]}
                        strokeDashoffset={circumference * (1 - completed / total)}
                        transform="rotate(-90 52 52)"
                      />
                    )}
                  </Svg>
                  <Text style={{ color: sky.ink, fontSize: 24, fontWeight: "600" }}>
                    {completed}/{total}
                  </Text>
                </View>
              )}
            </View>
          </View>
          <View
            style={{
              flexGrow: 1,
              paddingHorizontal: spacing.page,
              paddingTop: spacing.lg,
              paddingBottom: spacing.lg,
            }}
          >
            <ReadState
              pending={query.isPending}
              error={query.isError}
              retry={() => void query.refetch()}
            />
            {query.isSuccess &&
              (!active ? (
                <Text style={{ color: sky.secondary }}>No ritual is due right now.</Text>
              ) : (
                <>
                  <Text style={{ color: sky.secondary, marginBottom: spacing.sm }}>
                    {steps.length === 0
                      ? pending
                        ? "Finishing ritual…"
                        : "All steps complete"
                      : `${steps.length} ${steps.length === 1 ? "step" : "steps"} remaining`}
                  </Text>
                  {!steps.length && !pending && (
                    <Action onPress={() => void act()}>Retry finishing</Action>
                  )}
                  {steps.map((step) => (
                    <Answer
                      key={`${occurrence.id}:${step.id}`}
                      step={step}
                      initial={latestRitualResponses(occurrence)[step.id]?.value}
                      pending={pending}
                      timeZone={occurrence.timeZone}
                      save={(value) => void act(step, value)}
                    />
                  ))}
                </>
              ))}
          </View>
        </Screen>
      )}
    </View>
  );
}
function Answer({
  step,
  initial,
  pending,
  timeZone,
  save,
}: {
  step: RitualStep;
  initial?: string | boolean;
  pending: boolean;
  timeZone: string;
  save: (value: string | boolean) => void;
}) {
  const [value, setValue] = useState(typeof initial === "string" ? initial : "");
  const [open, setOpen] = useState(() => prototypeParameter("answer") === step.kind);
  const t = useTheme();
  const checkoff = step.kind === "checkbox";
  const typeLabel = {
    checkbox: "Check off",
    short_text: "Short answer",
    number: "Number",
    multiple_choice: "Choice",
    date: "Date",
    time: "Time",
  }[step.kind];
  const ready = !pending && ritualAnswerIsValid(step, value);
  const submit = () => {
    if (ready) save(value);
  };
  const close = () => {
    if (!pending) setOpen(false);
  };
  return (
    <>
      <GlassSurface
        style={{ borderRadius: radius.panel, overflow: "hidden", marginBottom: spacing.sm }}
      >
        <Pressable
          accessibilityRole={checkoff ? "checkbox" : "button"}
          accessibilityLabel={checkoff ? step.label : `${step.label}, ${typeLabel}`}
          accessibilityState={
            checkoff ? { checked: false, disabled: pending } : { disabled: pending }
          }
          disabled={pending}
          onPress={() => (checkoff ? save(true) : setOpen(true))}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            minHeight: 52,
            padding: 12,
          }}
        >
          <View
            style={{
              width: 25,
              height: 25,
              borderRadius: 13,
              borderWidth: 1.5,
              borderColor: t.secondary,
            }}
          />
          <Text style={{ flex: 1, color: t.ink, fontSize: 16 }}>{step.label}</Text>
          {!checkoff && (
            <>
              <Text style={{ color: t.secondary, fontSize: 12, maxWidth: "30%" }}>{typeLabel}</Text>
              <Icon name="chevron" color={t.secondary} size={16} />
            </>
          )}
        </Pressable>
      </GlassSurface>
      {open && (
        <Modal visible presentationStyle="formSheet" animationType="slide" onRequestClose={close}>
          <View style={{ flex: 1, backgroundColor: t.canvas }}>
            <SheetHeader title={typeLabel} onClose={close} />
            <ScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              contentContainerStyle={{ padding: spacing.page, gap: spacing.md }}
            >
              <Text
                accessibilityRole="header"
                style={{ color: t.ink, fontSize: 20, fontWeight: "600" }}
              >
                {step.label}
              </Text>
              {step.kind === "multiple_choice" ? (
                <EnumChoice
                  label="Answer"
                  value={value}
                  options={(step.options ?? []).map((option) => ({ label: option, value: option }))}
                  onChange={setValue}
                  disabled={pending}
                />
              ) : step.kind === "time" || step.kind === "date" ? (
                <PlanningPicker
                  label="Answer"
                  mode={step.kind}
                  value={value}
                  onChange={setValue}
                  timeZone={timeZone}
                  disabled={pending}
                />
              ) : (
                <TextInput
                  accessibilityLabel={step.label}
                  placeholder={step.kind === "number" ? "Enter a number" : "Type your answer"}
                  placeholderTextColor={t.secondary}
                  keyboardType={step.kind === "number" ? "numbers-and-punctuation" : "default"}
                  returnKeyType="done"
                  editable={!pending}
                  value={value}
                  onChangeText={setValue}
                  onSubmitEditing={submit}
                  style={{
                    minHeight: 48,
                    borderRadius: radius.control,
                    paddingHorizontal: spacing.md,
                    backgroundColor: t.surface,
                    color: t.ink,
                    fontSize: 16,
                  }}
                />
              )}
              <Action disabled={!ready} onPress={submit}>
                Submit answer
              </Action>
            </ScrollView>
          </View>
        </Modal>
      )}
    </>
  );
}
