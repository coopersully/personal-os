import {
  type RitualProgress,
  type RitualStep,
  type RitualTemplate,
  ritualAnswerIsValid,
  ritualStepPicksTask,
  ritualStepTimer,
  ritualStepType,
  ritualThenLine,
} from "@personal-os/domain";
import { type PropsWithChildren, type ReactNode, useState } from "react";
import { ScrollView, StatusBar, Text, TextInput, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { GlassButton } from "../../components/glass-button";
import { GlassSurface } from "../../components/glass-surface";
import { KeyboardAvoidingPage } from "../../components/keyboard-avoiding-page";
import { tabular } from "../../theme";
import { RitualAnswerList, type RitualAnswerOption } from "./ritual-answers";
import { RitualArc } from "./ritual-arc";
import { type RitualButton, RitualButtons } from "./ritual-buttons";
import { type RitualPalette, skyAt } from "./ritual-palette";
import { RitualPath } from "./ritual-path";
import { RitualSourceItems, useRitualSource, useTaskPicks } from "./ritual-source-step";
import { RitualTimerRing, useRitualTimer } from "./ritual-timer";

/** From this many steps the ritual opens as the whole climbing path instead of one at a time. */
export const RITUAL_PATH_STEPS = 6;

/** The scrolling part reaches the screen's edges, so the sun's glow is never cut off. */
const GUTTER = 22;
/** How far above the buttons a list starts to fade; its last row still scrolls clear of it. */
const FADE = 24;

/** A step one tap finishes; every other kind needs room for its own content. */
const isPlain = (step: RitualStep) =>
  ritualStepType(step) === "ask" && step.kind === "checkbox" && ritualStepTimer(step) === null;

export type RitualScreenProps = {
  name: string;
  template: RitualTemplate | null;
  progress: RitualProgress;
  /** The step in front of the person: the next one, or one they reopened. */
  current: RitualStep | null;
  /** The value already saved for the current step, when it was reopened. */
  value: string | boolean | undefined;
  palette: RitualPalette;
  /** What to say once every step is done, for example "3 things need you before 10:30." */
  after: string | null;
  /** Choices that wait after the last step, or null. */
  choices: ReactNode;
  busy: boolean;
  /** Reopens the step finished last, or undefined when there is none. */
  onUndo?: (() => void) | undefined;
  onAnswer: (step: RitualStep, value: string | boolean) => void;
  /** Whether the current step's record was already opened from here. */
  visited: boolean;
  onVisit: (step: RitualStep) => void;
  /** Marks a Show step as read. */
  onSeen: (step: RitualStep) => void;
  onReopen: (step: RitualStep) => void;
  onLater: (step: RitualStep) => void;
  onSkip: () => void;
  /** Ends the ritual with its remaining optional steps unanswered; undefined while one is required. */
  onFinish?: (() => void) | undefined;
  onClose: () => void;
};

/**
 * An opened ritual. The person opened it, and the X always leaves it as it is. Short rituals show
 * one step at a time under the sun's arc; longer ones show the whole path. A step that needs more
 * than a tap takes the screen while it is the current one.
 */
export function RitualScreen(props: RitualScreenProps) {
  const { name, progress, current, palette, onUndo, onClose } = props;
  const insets = useSafeAreaInsets();
  const total = progress.steps.length;
  const more = progress.upcoming.length > 0;
  // A timer's Start and a task pick's "None today" take the left button, so leaving sits up here.
  const picking = !!current && ritualStepPicksTask(current);
  const picks = useTaskPicks(picking);
  const leaveOnTop = !!current && (ritualStepTimer(current) !== null || (picking && !typed(picks)));
  const path = total >= RITUAL_PATH_STEPS && !!current && isPlain(current);
  // Skipping stays one tap: it sits up here whenever the bottom bar has no room for it. Undo
  // takes the place once there is an answer to take back, except where nothing else would leave.
  const bottomPutsOff = !!current && !isPlain(current) && !props.onFinish && more;
  const top = path || leaveOnTop || (bottomPutsOff && !onUndo) ? skip(props) : null;
  return (
    <View style={{ flex: 1, backgroundColor: palette.top }}>
      <StatusBar barStyle={palette.dark ? "light-content" : "dark-content"} animated />
      <Sky palette={palette} />
      <KeyboardAvoidingPage
        gap={10}
        style={{
          flex: 1,
          paddingTop: insets.top + 10,
          paddingBottom: Math.max(insets.bottom, 20),
          paddingHorizontal: GUTTER,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 }}>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            maxFontSizeMultiplier={1.3}
            style={[tabular, { flex: 1, color: palette.ink, fontSize: 16, fontWeight: "600" }]}
          >
            {name} · {progress.doneCount} of {total}
          </Text>
          {/* The bottom bar holds the two likeliest answers; the third way out sits up here. */}
          {!current ? null : top ? (
            <GlassButton
              label={top.label}
              on={palette}
              onPress={top.onPress}
              disabled={!!top.disabled}
            />
          ) : (
            onUndo && <GlassButton label="Undo" on={palette} onPress={onUndo} />
          )}
          <GlassButton label="Close" icon="cancel" on={palette} onPress={onClose} />
        </View>
        {!current ? (
          <Finished {...props} />
        ) : path ? (
          <>
            <FadingEdge palette={palette}>
              <RitualPath
                steps={progress.steps}
                current={current}
                palette={palette}
                onStep={(step, done) => {
                  if (done) props.onReopen(step);
                  else if (isPlain(step)) props.onAnswer(step, true);
                  else props.onReopen(step);
                }}
              />
            </FadingEdge>
            <RitualButtons
              palette={palette}
              secondary={leave(props, current)}
              primary={{ label: "Done", onPress: () => props.onAnswer(current, true) }}
            />
          </>
        ) : (
          // Each step starts with its own draft, timer and choice.
          <Step key={current.id} {...props} step={current} picks={picks} />
        )}
      </KeyboardAvoidingPage>
    </View>
  );
}

function Sky({ palette }: { palette: RitualPalette }) {
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="ritual-sky" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={palette.top} />
            <Stop offset="1" stopColor={palette.bottom} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#ritual-sky)" />
      </Svg>
    </View>
  );
}

/** Leaves the whole ritual: only its optional rest once nothing required is left. */
function skip({ onFinish, onSkip, busy }: RitualScreenProps): RitualButton {
  return onFinish
    ? { label: "Skip the rest", onPress: onFinish, disabled: busy }
    : { label: "Skip today", onPress: onSkip, disabled: busy };
}

/**
 * The left button: put the step off while others wait, leave the optional rest once only those are
 * left, otherwise skip today.
 */
function leave(props: RitualScreenProps, step: RitualStep): RitualButton {
  if (!props.onFinish && props.progress.upcoming.length)
    return { label: "Later", onPress: () => props.onLater(step) };
  return skip(props);
}

/** Lets a list melt into the sky above the buttons instead of being cut off by them. */
function FadingEdge({ palette, children }: PropsWithChildren<{ palette: RitualPalette }>) {
  const screen = useWindowDimensions().height;
  const [edge, setEdge] = useState(screen);
  const sky = skyAt(palette, edge / screen);
  return (
    <View
      style={{ flex: 1, marginHorizontal: -GUTTER, paddingHorizontal: GUTTER }}
      // The page fills the screen, so this is where on the sky the list ends, keyboard or not.
      onLayout={({ nativeEvent: { layout } }) => setEdge(layout.y + layout.height)}
    >
      {children}
      <View
        pointerEvents="none"
        style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: FADE }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Svg width="100%" height="100%">
          <Defs>
            <LinearGradient id="ritual-edge" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={sky} stopOpacity={0} />
              <Stop offset="1" stopColor={sky} stopOpacity={1} />
            </LinearGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#ritual-edge)" />
        </Svg>
      </View>
    </View>
  );
}

function Heading({
  palette,
  title,
  detail,
}: {
  palette: RitualPalette;
  title: string;
  detail?: string | null | undefined;
}) {
  return (
    <View style={{ gap: 12 }}>
      <Text
        accessibilityRole="header"
        numberOfLines={3}
        adjustsFontSizeToFit
        minimumFontScale={0.6}
        maxFontSizeMultiplier={1.2}
        style={{
          color: palette.ink,
          fontSize: 46,
          lineHeight: 52,
          fontWeight: "700",
          letterSpacing: -1.5,
        }}
      >
        {title}
      </Text>
      {!!detail && <Text style={{ color: palette.secondary, fontSize: 18 }}>{detail}</Text>}
    </View>
  );
}

function Finished({ name, progress, palette, after, choices, onClose }: RitualScreenProps) {
  const total = progress.steps.length;
  return (
    <>
      <FadingEdge palette={palette}>
        <ScrollView
          style={{ flex: 1, marginHorizontal: -GUTTER }}
          contentContainerStyle={{
            flexGrow: 1,
            gap: 24,
            paddingBottom: 24,
            paddingHorizontal: GUTTER,
          }}
        >
          {/* Waiting choices need the room, so the sky steps back and the first card is in view. */}
          <View style={{ marginTop: choices ? 12 : 60 }}>
            <RitualArc
              height={choices ? 44 : 200}
              count={total}
              done={total}
              palette={palette}
              orb={choices ? 24 : 52}
              dot={choices ? 8 : 12}
            />
          </View>
          {!choices && <View style={{ flexGrow: 1 }} />}
          <Heading palette={palette} title={`${name} done`} detail={after} />
          {choices}
        </ScrollView>
      </FadingEdge>
      <RitualButtons palette={palette} primary={{ label: "Back to today", onPress: onClose }} />
    </>
  );
}

type Picks = RitualAnswerOption[] | undefined;
/** Nothing to pick from: the step still takes the person's own words. */
const typed = (picks: Picks) => picks?.length === 0;

function Step(props: RitualScreenProps & { step: RitualStep; picks: Picks }) {
  const { step } = props;
  const type = ritualStepType(step);
  const minutes = ritualStepTimer(step);
  if (step.source && type !== "ask")
    return <SourceStep {...props} step={{ ...step, source: step.source }} />;
  if (minutes !== null) return <TimerStep {...props} minutes={minutes} />;
  if (ritualStepPicksTask(step)) return <PickStep {...props} />;
  if (step.kind === "multiple_choice") return <ChoiceStep {...props} />;
  if (step.kind !== "checkbox") return <WriteStep {...props} />;
  return (
    <Frame
      {...props}
      big
      primary={{ label: "Done", onPress: () => props.onAnswer(step, true) }}
      secondary={skip(props)}
    />
  );
}

/** The shared frame: arc on top, the step's name low where the thumb is, then the two buttons. */
function Frame({
  step,
  progress,
  palette,
  big = false,
  above,
  children,
  primary,
  secondary,
}: RitualScreenProps & {
  step: RitualStep;
  big?: boolean;
  /** Content over the step's name. */
  above?: ReactNode;
  /** Answers under the step's name. */
  children?: ReactNode;
  primary: RitualButton;
  secondary: RitualButton;
}) {
  const arc = {
    count: progress.steps.length,
    done: progress.doneCount,
    palette,
  };
  return (
    <>
      <FadingEdge palette={palette}>
        <ScrollView
          style={{ flex: 1, marginHorizontal: -GUTTER }}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            flexGrow: 1,
            gap: 18,
            paddingBottom: 24,
            paddingHorizontal: GUTTER,
          }}
        >
          <View style={{ marginTop: big ? 70 : 12 }}>
            {big ? (
              <RitualArc {...arc} height={230} orb={52} dot={12} />
            ) : (
              <RitualArc {...arc} height={44} orb={24} dot={8} />
            )}
          </View>
          <View style={{ flexGrow: 1 }} />
          {above}
          <Heading
            palette={palette}
            title={step.label}
            detail={
              children
                ? step.optional
                  ? "Optional"
                  : null
                : `${ritualThenLine(progress.upcoming)}${step.optional ? " · Optional" : ""}`
            }
          />
          {children}
        </ScrollView>
      </FadingEdge>
      <RitualButtons palette={palette} secondary={secondary} primary={primary} />
    </>
  );
}

function TimerStep({
  minutes,
  ...props
}: RitualScreenProps & { step: RitualStep; minutes: number }) {
  const timer = useRitualTimer(minutes);
  return (
    <Frame
      {...props}
      above={
        <View style={{ alignItems: "center", flexGrow: 1, justifyContent: "center" }}>
          <RitualTimerRing left={timer.left} total={timer.total} palette={props.palette} />
        </View>
      }
      secondary={{ label: timer.label, onPress: timer.toggle }}
      primary={{ label: "Done", onPress: () => props.onAnswer(props.step, true) }}
    />
  );
}

function ChoiceStep(props: RitualScreenProps & { step: RitualStep }) {
  const { step, palette, value } = props;
  const [chosen, setChosen] = useState(typeof value === "string" ? value : null);
  return (
    <Frame
      {...props}
      secondary={leave(props, step)}
      primary={{
        label: "Next",
        disabled: chosen === null,
        onPress: () => chosen !== null && props.onAnswer(step, chosen),
      }}
    >
      <RitualAnswerList
        palette={palette}
        options={(step.options ?? []).map((title) => ({ id: title, title }))}
        chosen={chosen}
        onChoose={setChosen}
      />
    </Frame>
  );
}

/** "Pick the one thing": today's open tasks as answers, with their own names as the saved answer. */
function PickStep(props: RitualScreenProps & { step: RitualStep; picks: Picks }) {
  const { step, palette, value, picks } = props;
  const [chosen, setChosen] = useState(typeof value === "string" ? value : null);
  if (typed(picks)) return <WriteStep {...props} />;
  return (
    <Frame
      {...props}
      secondary={{
        label: "None today",
        // Until Today answers, nobody can say there is nothing.
        disabled: !picks,
        onPress: () => props.onAnswer(step, "None today"),
      }}
      primary={{
        label: "Choose",
        disabled: chosen === null,
        onPress: () => chosen !== null && props.onAnswer(step, chosen),
      }}
    >
      {picks ? (
        <RitualAnswerList palette={palette} options={picks} chosen={chosen} onChoose={setChosen} />
      ) : (
        <Text style={{ color: palette.secondary, fontSize: 18 }}>Checking your tasks…</Text>
      )}
    </Frame>
  );
}

const placeholder: Partial<Record<RitualStep["kind"], string>> = {
  time: "7:30",
  date: "2026-12-07",
  number: "0",
};

function WriteStep(props: RitualScreenProps & { step: RitualStep }) {
  const { step, palette, value } = props;
  const [draft, setDraft] = useState(typeof value === "string" ? value : "");
  // "7:30" is how people write it; answers are stored as "07:30".
  const answer = step.kind === "time" ? draft.trim().replace(/^(\d):/, "0$1:") : draft.trim();
  const valid = ritualAnswerIsValid(step, answer);
  const next = () => valid && props.onAnswer(step, answer);
  return (
    <Frame
      {...props}
      secondary={leave(props, step)}
      primary={{ label: "Next", disabled: !valid, onPress: next }}
    >
      <GlassSurface
        onSky
        colorScheme={palette.dark ? "dark" : "light"}
        style={{ borderRadius: 22, overflow: "hidden" }}
      >
        <TextInput
          accessibilityLabel={step.label}
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={next}
          returnKeyType="next"
          keyboardType={
            step.kind === "number"
              ? "decimal-pad"
              : step.kind === "short_text"
                ? "default"
                : "numbers-and-punctuation"
          }
          placeholder={placeholder[step.kind] ?? ""}
          placeholderTextColor={palette.secondary}
          style={{ minHeight: 58, paddingHorizontal: 20, color: palette.ink, fontSize: 19 }}
        />
      </GlassSurface>
    </Frame>
  );
}

/** A Show step (read, then Next) or a Decide step (answer what waits, then Done). */
function SourceStep(
  props: RitualScreenProps & { step: RitualStep & { source: NonNullable<RitualStep["source"]> } },
) {
  const { step, palette, template } = props;
  const decide = ritualStepType(step) === "decide";
  const source = useRitualSource(step, template);
  const only = source.view?.items.length === 1 ? source.view.items[0] : undefined;
  // One thing to do elsewhere: the button does it, then Done comes back for when it is finished.
  const open = decide && !source.waiting && only?.path && !props.visited ? only : undefined;
  const go = (path: string) => {
    props.onVisit(step);
    source.open(path, props.onClose);
  };
  return (
    <Frame
      {...props}
      secondary={leave(props, step)}
      primary={
        !decide
          ? { label: "Next", onPress: () => props.onSeen(step) }
          : open?.path
            ? {
                label: open.path.startsWith("/mail") ? "Reply" : "Open",
                onPress: () => open.path && go(open.path),
              }
            : { label: "Done", onPress: () => props.onAnswer(step, true) }
      }
    >
      <RitualSourceItems palette={palette} source={source} onOpen={go} />
    </Frame>
  );
}
