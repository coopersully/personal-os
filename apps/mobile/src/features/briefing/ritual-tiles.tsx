import {
  type RitualProgress,
  type RitualStep,
  type RitualStepWay,
  ritualAnswerLine,
  ritualStepWay,
} from "@personal-os/domain";
import { Pressable, Text, View } from "react-native";
import { Icon, type IconName } from "../../components/icons";
import { Pop } from "../../components/motion";
import { lookIcon } from "../appearance/record-icon";
import { type RitualPalette, type RitualTint, ritualSheet, ritualTints } from "./ritual-palette";
import { useLargeWords } from "./ritual-words";

/** With more steps than this, tiles drop their icons so all of them fit on one screen. */
export const roomySteps = 6;

const noLook = { icon: null, color: null, description: null };
const looks: Record<RitualStepWay, { icon: IconName; tint: RitualTint; hint: string }> = {
  check: { icon: "check", tint: "green", hint: "Tap when done" },
  time: { icon: "clock", tint: "orange", hint: "" },
  look_ahead: { icon: "calendar", tint: "yellow", hint: "See tomorrow" },
  pick: { icon: "target", tint: "violet", hint: "Pick from To\u2011do" },
  sort: { icon: "tasks", tint: "violet", hint: "Sort what’s left" },
  write: { icon: "edit", tint: "pink", hint: "Write or dictate" },
  rate: { icon: "moon", tint: "blue", hint: "One tap" },
  choose: { icon: "views", tint: "blue", hint: "Choose one" },
  enter: { icon: "edit", tint: "orange", hint: "Fill it in" },
  show: { icon: "today", tint: "orange", hint: "Take a look" },
  decide: { icon: "hand", tint: "violet", hint: "Yes or no" },
};
/** A step's glyph, color and what tapping it does. A tick or timer takes its glyph from its name. */
export function stepLook(step: RitualStep) {
  const way = ritualStepWay(step);
  const look = looks[way];
  return {
    ...look,
    icon: way === "check" || way === "time" ? lookIcon(noLook, step.label, look.icon) : look.icon,
    hint: way === "time" ? `${step.timerMinutes} minute timer` : look.hint,
  };
}

export type RitualAnswer = { value: string | boolean; at: string };

/** Every step at once, in the ritual's own order. Any of them can be tapped next. */
export function RitualTiles({
  steps,
  answers,
  unsaved,
  palette,
  timeZone,
  over,
  onStep,
}: {
  steps: RitualProgress["steps"];
  answers: Readonly<Record<string, RitualAnswer>>;
  /** Answers whose save failed. Their tile says so until it is tapped again. */
  unsaved: Readonly<Record<string, unknown>>;
  palette: RitualPalette;
  timeZone: string;
  over: boolean;
  onStep: (step: RitualStep, done: boolean) => void;
}) {
  const roomy = steps.length <= roomySteps;
  // Large words get the whole width, and all the lines they need.
  const large = useLargeWords();
  const across = large ? 1 : 2;
  const rows = Array.from({ length: Math.ceil(steps.length / across) }, (_, index) =>
    steps.slice(index * across, (index + 1) * across),
  );
  const line = (step: RitualStep, done: boolean) => {
    if (step.id in unsaved) return "Not saved. Try again";
    const answer = answers[step.id];
    if (!done || !answer) return stepLook(step).hint;
    return (
      ritualAnswerLine(step, answer.value) ??
      new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(
        new Date(answer.at),
      )
    );
  };
  return (
    <View style={{ gap: roomy ? 10 : 8 }}>
      {rows.map((row) => (
        <View key={row[0]?.step.id} style={{ flexDirection: "row", gap: roomy ? 10 : 8 }}>
          {row.map(({ step, done }) => {
            const { icon, tint } = stepLook(step);
            const [patch, glyph] = ritualTints[tint];
            const ticks = ritualStepWay(step) === "check";
            const detail = line(step, done);
            const mark = (done || ticks) && (
              <Pop
                on={done}
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 13,
                  alignItems: "center",
                  justifyContent: "center",
                  ...(done
                    ? { backgroundColor: palette.tick }
                    : { borderWidth: 2, borderColor: ritualSheet.ring }),
                }}
              >
                {done && <Icon name="save" size={16} color={palette.onTick} />}
              </Pop>
            );
            return (
              <Pressable
                key={step.id}
                accessibilityRole={ticks ? "checkbox" : "button"}
                accessibilityLabel={`${step.label}, ${done && !ticks ? `done, ${detail}` : detail}`}
                {...(ticks && { accessibilityState: { checked: done, disabled: over } })}
                disabled={over && ticks}
                onPress={() => onStep(step, done)}
                style={({ pressed }) => ({
                  flex: 1,
                  minWidth: 0,
                  minHeight: roomy ? 116 : 78,
                  borderRadius: roomy ? 26 : 22,
                  borderCurve: "continuous",
                  paddingHorizontal: roomy ? 14 : 12,
                  paddingVertical: roomy ? 13 : 10,
                  justifyContent: roomy ? "space-between" : "center",
                  gap: 8,
                  backgroundColor: done ? palette.done : ritualSheet.tile,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                {roomy && (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <View
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 19,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: done ? "rgba(255,255,255,0.14)" : patch,
                      }}
                    >
                      <Icon name={icon} size={21} color={done ? ritualSheet.onInk : glyph} />
                    </View>
                    {mark}
                  </View>
                )}
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 6 }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      numberOfLines={large ? undefined : 3}
                      maxFontSizeMultiplier={1.6}
                      style={{
                        color: done ? ritualSheet.onInk : ritualSheet.ink,
                        fontSize: roomy ? 17 : 16,
                        lineHeight: 20,
                        fontWeight: "600",
                        letterSpacing: -0.2,
                      }}
                    >
                      {step.label}
                    </Text>
                    <Text
                      numberOfLines={large ? undefined : 2}
                      maxFontSizeMultiplier={1.6}
                      style={{
                        color: done ? palette.onDone : ritualSheet.secondary,
                        fontSize: 14,
                        marginTop: 3,
                      }}
                    >
                      {detail}
                    </Text>
                  </View>
                  {!roomy && mark}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
