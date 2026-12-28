import {
  type RitualProgress,
  type RitualStep,
  type RitualTemplate,
  ritualStepWay,
} from "@personal-os/domain";
import { type ReactNode, useState } from "react";
import { Pressable, ScrollView, StatusBar, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassButton } from "../../components/glass-button";
import { KeyboardAvoidingPage } from "../../components/keyboard-avoiding-page";
import { useRitualActs } from "./ritual-acts";
import { RitualAction } from "./ritual-buttons";
import { type RitualPhase, ritualPalette, ritualSheet } from "./ritual-palette";
import { RitualScene } from "./ritual-scene";
import { RitualStepSheet } from "./ritual-steps";
import { type RitualAnswer, RitualTiles } from "./ritual-tiles";

/** "4 left, any order": the one line the card on Today says too. */
export function ritualLeft({ steps, doneCount }: RitualProgress) {
  const left = steps.length - doneCount;
  if (left === 1) return doneCount ? "One left" : "One thing to do";
  return `${left} left, any order`;
}

export type RitualScreenProps = {
  name: string;
  template: RitualTemplate | null;
  phase: RitualPhase;
  timeZone: string;
  progress: RitualProgress;
  answers: Readonly<Record<string, RitualAnswer>>;
  /** Answers whose save failed, kept so nothing typed is lost. */
  unsaved: Readonly<Record<string, string | boolean>>;
  /** The ritual is finished, with every step done or not. */
  over: boolean;
  /** What to say once it is over, for example "3 things need you before 10:30." */
  after: string | null;
  /** Choices that wait after the ritual, or null. */
  choices: ReactNode;
  busy: boolean;
  onAnswer: (step: RitualStep, value: string | boolean) => void;
  onSkip: () => void;
  /** Ends it with some steps left, as done. */
  onFinish: () => void;
  onClose: () => void;
  /** The page has finished opening. iOS ignores a clock color that is set before then. */
  opened?: boolean;
};

/**
 * An opened ritual: every step as a tile on a landscape, to do in any order. A tick happens on its
 * tile. Anything that needs more opens as a sheet over the same landscape and comes back here. The
 * person opened it, and the X always leaves it as it is.
 */
export function RitualScreen(props: RitualScreenProps) {
  const { name, phase, progress, answers, over, onAnswer, onClose, opened = true } = props;
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const palette = ritualPalette(phase);
  const acts = useRitualActs();
  const [openId, setOpenId] = useState<string | null>(null);
  const open = progress.steps.find(({ step }) => step.id === openId)?.step;
  const { doneCount } = progress;
  const left = progress.steps.length - doneCount;
  const back = () => setOpenId(null);
  const press = (step: RitualStep, done: boolean) => {
    if (ritualStepWay(step) === "check") {
      // The last tick is finishing the ritual, so it can't be taken back while that saves.
      if (left) onAnswer(step, !done);
    } else setOpenId(step.id);
  };
  const [title, line] = over
    ? [`${name} done`, props.after]
    : doneCount === 0
      ? [`Good ${phase}`, "Any order. Skip what you like."]
      : left === 1
        ? ["One left", "Do it, or finish here."]
        : [`${left} left`, "Pick any one next."];
  const end = over
    ? { label: "Back to today", onPress: onClose }
    : doneCount
      ? { label: "Finish here", onPress: props.onFinish, disabled: props.busy }
      : { label: "Skip today", onPress: props.onSkip, disabled: props.busy };
  return (
    <View style={{ flex: 1, backgroundColor: palette.ground }}>
      {opened && <StatusBar barStyle={palette.dark ? "light-content" : "dark-content"} animated />}
      <RitualScene
        phase={phase}
        done={doneCount}
        total={progress.steps.length}
        width={width}
        height={height}
      />
      <KeyboardAvoidingPage
        gap={8}
        style={{
          flex: 1,
          paddingTop: insets.top + 6,
          paddingBottom: open ? Math.max(insets.bottom - 20, 8) : Math.max(insets.bottom, 20),
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            minHeight: 44,
            paddingHorizontal: 20,
          }}
        >
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
            style={{ flex: 1, color: palette.ink, fontSize: 16, fontWeight: "600" }}
          >
            {name}
          </Text>
          <GlassButton label="Close" icon="cancel" on={palette} onPress={onClose} />
        </View>
        {open ? (
          <View
            style={{ flex: 1, justifyContent: "flex-end", paddingHorizontal: 8, paddingTop: 8 }}
          >
            <Pressable
              accessible={false}
              onPress={back}
              style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
            />
            {/* Each step starts with its own draft, timer and choice. */}
            <RitualStepSheet
              key={open.id}
              step={open}
              template={props.template}
              value={props.unsaved[open.id] ?? answers[open.id]?.value}
              acts={acts}
              over={over}
              onAnswer={(value) => {
                onAnswer(open, value);
                // A slow step can finish after another one was opened; that one stays.
                setOpenId((now) => (now === open.id ? null : now));
              }}
              onBack={back}
              onLeave={onClose}
            />
          </View>
        ) : (
          <>
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{
                flexGrow: 1,
                width: "100%",
                maxWidth: 620,
                alignSelf: "center",
                paddingHorizontal: 14,
                paddingTop: 12,
                paddingBottom: 16,
                gap: 20,
              }}
            >
              <View
                accessible
                accessibilityRole="header"
                accessibilityLabel={[title, line].filter(Boolean).join(". ")}
                style={{ width: palette.dark && !over ? "52%" : "66%", paddingHorizontal: 6 }}
              >
                <Text
                  maxFontSizeMultiplier={1.4}
                  style={{
                    color: palette.ink,
                    fontSize: 36,
                    lineHeight: 39,
                    fontWeight: "700",
                    letterSpacing: -1.2,
                  }}
                >
                  {title}
                </Text>
                {!!line && (
                  <Text
                    maxFontSizeMultiplier={1.6}
                    style={{ color: palette.secondary, fontSize: 16, lineHeight: 22, marginTop: 8 }}
                  >
                    {line}
                  </Text>
                )}
              </View>
              <View style={{ flexGrow: 1 }} />
              {over && props.choices}
              <RitualTiles
                steps={progress.steps}
                answers={answers}
                unsaved={props.unsaved}
                palette={palette}
                timeZone={props.timeZone}
                over={over}
                onStep={press}
              />
            </ScrollView>
            <View
              style={{ flexDirection: "row", justifyContent: "flex-end", paddingHorizontal: 14 }}
            >
              <RitualAction
                button={end}
                {...(over
                  ? { fill: ritualSheet.paper }
                  : { fill: "rgba(255,255,255,0.18)", color: ritualSheet.onInk })}
              />
            </View>
          </>
        )}
      </KeyboardAvoidingPage>
    </View>
  );
}
