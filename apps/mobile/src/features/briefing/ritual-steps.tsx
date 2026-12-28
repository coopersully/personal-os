import {
  isTodayEvening,
  type RitualStep,
  type RitualTemplate,
  ritualAnswerIsValid,
  ritualPickLimit,
  ritualPicks,
  ritualRatings,
  ritualStepWay,
  type TodayGlanceTomorrowItem,
} from "@personal-os/domain";
import { type PropsWithChildren, type ReactNode, useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { Icon } from "../../components/icons";
import { KeyboardScrollView } from "../../components/keyboard-scroll-view";
import { Arrived } from "../../components/motion";
import { itemKey } from "../tasks/data";
import {
  itemLine,
  type RitualActs,
  type SortChoice,
  useRitualTasks,
  type WriteTo,
} from "./ritual-acts";
import { type RitualButton, RitualButtons } from "./ritual-buttons";
import { ritualSheet as c } from "./ritual-palette";
import { RatingMoon } from "./ritual-scene";
import { RitualSourceItems, useGlance, useRitualSource } from "./ritual-source-step";
import { RitualTimerRing, useRitualTimer } from "./ritual-timer";
import { largestWords, useLargeWords } from "./ritual-words";

export type RitualStepProps = {
  step: RitualStep;
  template: RitualTemplate | null;
  /** The answer already saved, so an opened step starts from it. */
  value: string | boolean | undefined;
  acts: RitualActs;
  /** The ritual is over: a step can still be looked at, and nothing is saved. */
  over: boolean;
  onAnswer: (value: string | boolean) => void;
  onBack: () => void;
  /** Leaves the whole ritual, before a record opens over it. */
  onLeave: () => void;
};

/** An opened step: one question, one line of why, the answer, and two buttons under the thumb. */
export function RitualStepSheet(props: RitualStepProps) {
  const way = ritualStepWay(props.step);
  if (way === "time") return <TimerStep {...props} />;
  if (way === "pick") return <PickStep {...props} />;
  if (way === "sort") return <SortStep {...props} />;
  if (way === "look_ahead") return <LookAheadStep {...props} />;
  if (way === "rate") return <RateStep {...props} />;
  if (way === "choose") return <ChooseStep {...props} />;
  if (way === "write" || way === "enter") return <WriteStep {...props} />;
  return <SourceStep {...props} />;
}

function Sheet({
  step,
  why,
  aside = [],
  main,
  over,
  onBack,
  children,
}: PropsWithChildren<
  Pick<RitualStepProps, "step" | "over" | "onBack"> & {
    why?: string | null | undefined;
    aside?: RitualButton[];
    main: RitualButton;
  }
>) {
  return (
    <Arrived
      accessibilityViewIsModal
      onAccessibilityEscape={onBack}
      style={{
        maxHeight: "100%",
        width: "100%",
        maxWidth: 560,
        alignSelf: "center",
        borderRadius: 38,
        borderCurve: "continuous",
        backgroundColor: c.paper,
        overflow: "hidden",
        paddingBottom: 18,
        gap: 14,
      }}
    >
      {/* The page around it already makes room for the keyboard; this keeps the field in view. */}
      <KeyboardScrollView
        automaticallyAdjustKeyboardInsets={false}
        style={{ flexShrink: 1, flexGrow: 0 }}
        contentContainerStyle={{ paddingTop: 24, paddingHorizontal: 16, gap: 16 }}
      >
        <View style={{ paddingHorizontal: 6, gap: 7 }}>
          <Text
            accessibilityRole="header"
            maxFontSizeMultiplier={1.4}
            style={{
              color: c.ink,
              fontSize: 31,
              lineHeight: 35,
              fontWeight: "700",
              letterSpacing: -0.9,
            }}
          >
            {step.label}
          </Text>
          {!!why && (
            <Text maxFontSizeMultiplier={largestWords} style={quiet}>
              {why}
            </Text>
          )}
        </View>
        {children}
      </KeyboardScrollView>
      <View style={{ paddingHorizontal: 16 }}>
        {/* Once the ritual is over a step is only there to look at, so its button just closes it. */}
        <RitualButtons
          quiet={over ? [] : [{ label: "Back", onPress: onBack }, ...aside]}
          main={over ? { label: "Done", onPress: onBack } : main}
        />
      </View>
    </Arrived>
  );
}

const quiet = { color: c.secondary, fontSize: 16, lineHeight: 22 } as const;

const row = {
  minHeight: 58,
  borderRadius: 20,
  borderCurve: "continuous",
  flexDirection: "row",
  alignItems: "center",
  gap: 12,
  paddingVertical: 9,
  paddingHorizontal: 14,
} as const;
const field = {
  borderRadius: 20,
  backgroundColor: c.field,
  color: c.ink,
  fontSize: 17,
  padding: 16,
} as const;

function RowWords({
  title,
  detail,
  on = false,
  struck = false,
}: {
  title: string;
  detail?: string | null | undefined;
  on?: boolean;
  struck?: boolean;
}) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text
        maxFontSizeMultiplier={largestWords}
        style={{
          color: on ? c.onInk : struck ? c.secondary : c.ink,
          fontSize: 17,
          lineHeight: 21,
          fontWeight: "600",
          ...(struck && { textDecorationLine: "line-through" }),
        }}
      >
        {title}
      </Text>
      {!!detail && (
        <Text
          maxFontSizeMultiplier={largestWords}
          style={{ color: on ? c.quietOnInk : c.secondary, fontSize: 14 }}
        >
          {detail}
        </Text>
      )}
    </View>
  );
}

/** The round mark at the start of a row: empty, or filled with a tick or a number. */
function Mark({ fill, children }: { fill?: string | undefined; children?: ReactNode }) {
  return (
    <View
      style={{
        width: 28,
        height: 28,
        borderRadius: 14,
        alignItems: "center",
        justifyContent: "center",
        ...(fill ? { backgroundColor: fill } : { borderWidth: 2, borderColor: c.ring }),
      }}
    >
      {children}
    </View>
  );
}

/** The part of a line a row takes when something stands beside it. */
const useShare = () => (useLargeWords() ? null : ({ flex: 1 } as const));
/** A row and the button that goes with it: beside it, or under it once the words are large. */
function RowWithButton({ children }: PropsWithChildren) {
  const large = useLargeWords();
  return <View style={{ flexDirection: large ? "column" : "row", gap: 8 }}>{children}</View>;
}

/** The small button beside a row that does something with it. */
function RowButton({
  label,
  words,
  on = false,
  disabled,
  onPress,
}: {
  label: string;
  words: string;
  on?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const large = useLargeWords();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={!!disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        ...(!large && { width: 108 }),
        minHeight: 58,
        borderRadius: 20,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 6,
        backgroundColor: on ? c.ink : c.side,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Text
        maxFontSizeMultiplier={1.4}
        style={{
          color: on ? c.onInk : c.onSide,
          fontSize: 15,
          fontWeight: "600",
          textAlign: "center",
        }}
      >
        {words}
      </Text>
    </Pressable>
  );
}

const Waiting = () => <ActivityIndicator accessibilityLabel="Loading" color={c.ink} />;

function TimerStep({ step, over, onAnswer, onBack }: RitualStepProps) {
  const minutes = step.timerMinutes ?? 1;
  const timer = useRitualTimer(minutes);
  return (
    <Sheet
      step={step}
      over={over}
      why={`${minutes === 1 ? "One minute" : `${minutes} minutes`}. Stop whenever.`}
      onBack={onBack}
      aside={[{ label: timer.label, onPress: timer.toggle }]}
      main={{ label: "Done", onPress: () => onAnswer(true) }}
    >
      <RitualTimerRing
        left={timer.left}
        total={timer.total}
        label={timer.label}
        onPress={timer.toggle}
      />
    </Sheet>
  );
}

function PickStep({ step, value, acts, over, onAnswer, onBack }: RitualStepProps) {
  const { items, failed, day } = useRitualTasks("pick");
  const before = typeof value === "string" ? ritualPicks(value) : [];
  // Null until the person changes it, so the saved picks show as soon as the tasks have loaded.
  const [changed, setChanged] = useState<string[] | null>(null);
  const [added, setAdded] = useState("");
  const chosen =
    changed ??
    before.flatMap((title) => {
      const item = items?.find(({ record }) => record.title === title);
      return item ? [itemKey(item)] : [];
    });
  const text = added.trim().replace(/\s+/g, " ");
  const count = chosen.length + (text ? 1 : 0);
  const save = async () => {
    const picked = chosen.flatMap((key) => items?.filter((item) => itemKey(item) === key) ?? []);
    if (await acts.put(picked, text))
      onAnswer(
        [...picked.map(({ record }) => record.title.replace(/\s+/g, " ")), text]
          .filter(Boolean)
          .join("\n"),
      );
  };
  return (
    <Sheet
      step={step}
      over={over}
      why="Pick up to three. They go to the top of To‑do."
      onBack={onBack}
      main={{
        label: count ? `Put ${count} first` : "Put first",
        disabled: !count || count > ritualPickLimit || acts.pending,
        onPress: () => void save(),
      }}
    >
      <View style={{ gap: 8 }}>
        {failed ? (
          <Text maxFontSizeMultiplier={largestWords} style={quiet}>
            Couldn’t load To-do. You can still add something.
          </Text>
        ) : !items ? (
          <Waiting />
        ) : (
          items.map((item) => {
            const key = itemKey(item);
            const at = chosen.indexOf(key);
            const on = at >= 0;
            const full = over || (!on && count >= ritualPickLimit);
            const detail = itemLine(item, day);
            return (
              <Pressable
                key={key}
                accessibilityRole="checkbox"
                accessibilityLabel={[item.record.title, detail].filter(Boolean).join(", ")}
                accessibilityState={{ checked: on, disabled: full }}
                disabled={full}
                onPress={() =>
                  setChanged(on ? chosen.filter((other) => other !== key) : [...chosen, key])
                }
                style={{
                  ...row,
                  backgroundColor: on ? c.ink : c.field,
                  opacity: full && !over ? 0.5 : 1,
                }}
              >
                <Mark fill={on ? c.accent : undefined}>
                  {on && (
                    <Text
                      maxFontSizeMultiplier={1.2}
                      style={{ color: c.ink, fontSize: 15, fontWeight: "700" }}
                    >
                      {at + 1}
                    </Text>
                  )}
                </Mark>
                <RowWords title={item.record.title} detail={detail} on={on} />
              </Pressable>
            );
          })
        )}
        <TextInput
          maxFontSizeMultiplier={largestWords}
          accessibilityLabel="Something new"
          placeholder="Add something new"
          placeholderTextColor={c.secondary}
          value={added}
          onChangeText={setAdded}
          maxLength={240}
          returnKeyType="done"
          editable={!over && (!!added || chosen.length < ritualPickLimit)}
          style={field}
        />
      </View>
    </Sheet>
  );
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function SortStep({ step, acts, over, onAnswer, onBack }: RitualStepProps) {
  const share = useShare();
  const { items, failed } = useRitualTasks("sort");
  const [choices, setChoices] = useState<Record<string, SortChoice>>({});
  const choose = (key: string, choice: SortChoice) =>
    setChoices(({ [key]: before, ...rest }) =>
      before === choice ? rest : { ...rest, [key]: choice },
    );
  const of = (choice?: SortChoice) =>
    items?.filter((item) => choices[itemKey(item)] === choice).length ?? 0;
  const save = async () => {
    const line = items?.length ? await acts.sort(items, choices) : "Nothing left";
    if (line) onAnswer(line);
  };
  return (
    <Sheet
      step={step}
      over={over}
      why={
        items?.length
          ? `${of("done")} done. ${plural(of(), "moves", "move")} to tomorrow${of("drop") ? `, ${of("drop")} dropped` : ""}.`
          : null
      }
      onBack={onBack}
      main={{ label: "Done", disabled: !items || acts.pending, onPress: () => void save() }}
    >
      {failed ? (
        <Text maxFontSizeMultiplier={largestWords} style={quiet}>
          Couldn’t load To-do. Try again in a moment.
        </Text>
      ) : !items ? (
        <Waiting />
      ) : !items.length ? (
        <Text maxFontSizeMultiplier={largestWords} style={quiet}>
          Nothing is left for today.
        </Text>
      ) : (
        <View style={{ gap: 8 }}>
          {items.map((item) => {
            const key = itemKey(item);
            const { title } = item.record;
            const done = choices[key] === "done";
            const drop = choices[key] === "drop";
            return (
              <RowWithButton key={key}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={title}
                  accessibilityState={{ checked: done, disabled: over }}
                  disabled={over}
                  onPress={() => choose(key, "done")}
                  style={{ ...row, ...share, backgroundColor: c.field }}
                >
                  <Mark fill={done ? c.ink : undefined}>
                    {done && <Icon name="save" size={16} color={c.onInk} />}
                  </Mark>
                  <RowWords title={title} struck={done || drop} />
                </Pressable>
                {!done && (
                  <RowButton
                    label={
                      drop
                        ? `${title} is dropped. Move it to tomorrow instead`
                        : `${title} moves to tomorrow. Drop it instead`
                    }
                    words={drop ? "Dropped" : "Tomorrow"}
                    on={drop}
                    disabled={over}
                    onPress={() => choose(key, "drop")}
                  />
                )}
              </RowWithButton>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

function LookAheadStep({ step, acts, over, onAnswer, onBack }: RitualStepProps) {
  const share = useShare();
  const { data: glance, isError } = useGlance(true);
  const zone = glance?.timeZone ?? "UTC";
  const clock = (at: string) =>
    new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: zone,
    }).format(new Date(at));
  const items = glance?.tomorrow ?? [];
  const line = (item: TodayGlanceTomorrowItem) =>
    item.kind === "event"
      ? [clock(item.at), item.location].filter(Boolean).join(", ")
      : item.kind === "planned"
        ? `Planned for ${clock(item.at)}`
        : "Due tomorrow";
  const first = items.find((item) => item.kind !== "due");
  return (
    <Sheet
      step={step}
      over={over}
      why={first && `Your first thing is at ${clock(first.at)}.`}
      onBack={onBack}
      main={{ label: "Done", onPress: () => onAnswer(true) }}
    >
      {items.length ? (
        <View style={{ gap: 8 }}>
          {items.map((item) => {
            const set = acts.set[item.recordId];
            const event = item.kind === "event";
            const does = event ? "Remind me" : "Move later";
            return (
              <RowWithButton key={item.recordId}>
                <View accessible style={{ ...row, ...share, backgroundColor: c.field }}>
                  <RowWords title={item.title} detail={line(item)} />
                </View>
                {item.kind !== "due" && (
                  <RowButton
                    label={`${set ?? does}: ${item.title}`}
                    words={set ?? does}
                    on={!!set}
                    disabled={over || !!set || acts.pending}
                    onPress={() => void (event ? acts.remind(item) : acts.pushBack(item, clock))}
                  />
                )}
              </RowWithButton>
            );
          })}
        </View>
      ) : glance ? (
        <Text maxFontSizeMultiplier={largestWords} style={quiet}>
          {isTodayEvening(new Date(), zone)
            ? "Nothing is planned for tomorrow yet."
            : "Tomorrow shows up here from 6 PM."}
        </Text>
      ) : isError ? (
        <Text maxFontSizeMultiplier={largestWords} style={quiet}>
          Couldn’t load tomorrow right now.
        </Text>
      ) : (
        <Waiting />
      )}
    </Sheet>
  );
}

function RateStep({ step, value, over, onAnswer, onBack }: RitualStepProps) {
  const [chosen, setChosen] = useState(typeof value === "string" ? value : null);
  return (
    <Sheet
      step={step}
      over={over}
      why={step.trackerId ? "Goes on your habit." : null}
      onBack={onBack}
      main={{
        label: "Done",
        disabled: chosen === null,
        onPress: () => chosen !== null && onAnswer(chosen),
      }}
    >
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 6 }}>
        {ritualRatings.map((name, index) => {
          const rating = String(index + 1);
          const on = rating === chosen;
          return (
            <Pressable
              key={name}
              accessibilityRole="radio"
              accessibilityLabel={name}
              accessibilityState={{ checked: on }}
              onPress={() => setChosen(rating)}
              style={{
                flex: 1,
                minHeight: 112,
                borderRadius: 22,
                alignItems: "center",
                justifyContent: "center",
                gap: 12,
                backgroundColor: on ? c.ink : c.field,
              }}
            >
              <RatingMoon rating={index + 1} />
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={1.2}
                style={{ color: on ? c.onInk : c.ink, fontSize: 14, fontWeight: "600" }}
              >
                {name}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

function ChooseStep({ step, value, over, onAnswer, onBack }: RitualStepProps) {
  const [chosen, setChosen] = useState(typeof value === "string" ? value : null);
  return (
    <Sheet
      step={step}
      over={over}
      onBack={onBack}
      main={{
        label: "Done",
        disabled: chosen === null,
        onPress: () => chosen !== null && onAnswer(chosen),
      }}
    >
      <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
        {(step.options ?? []).map((option) => {
          const on = option === chosen;
          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityLabel={option}
              accessibilityState={{ checked: on }}
              onPress={() => setChosen(option)}
              style={{ ...row, backgroundColor: on ? c.ink : c.field }}
            >
              <RowWords title={option} on={on} />
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

const placeholder: Partial<Record<RitualStep["kind"], string>> = {
  time: "7:30",
  date: "2026-12-07",
  number: "0",
};
const destinations: Record<WriteTo, string> = {
  keep: "Keep it here",
  todo: "Add to To\u2011do",
  memory: "Remember it",
};

function WriteStep({ step, value, acts, over, onAnswer, onBack }: RitualStepProps) {
  const [draft, setDraft] = useState(typeof value === "string" ? value : "");
  const large = useLargeWords();
  const share = useShare();
  const [to, setTo] = useState<WriteTo>("keep");
  const free = step.kind === "short_text";
  // "7:30" is how people write it; answers are stored as "07:30".
  const answer = step.kind === "time" ? draft.trim().replace(/^(\d):/, "0$1:") : draft.trim();
  const valid = !over && ritualAnswerIsValid(step, answer) && !acts.pending;
  const save = async () => {
    if (!valid) return;
    if (to === "keep" || (await acts.send(answer, to))) onAnswer(answer);
  };
  return (
    <Sheet
      step={step}
      over={over}
      why={free ? "One line is plenty." : null}
      onBack={onBack}
      main={{
        label: free ? (to === "keep" ? "Keep it" : destinations[to]) : "Done",
        disabled: !valid,
        onPress: () => void save(),
      }}
    >
      <TextInput
        maxFontSizeMultiplier={largestWords}
        accessibilityLabel={step.label}
        value={draft}
        editable={!over}
        onChangeText={setDraft}
        multiline={free}
        maxLength={5000}
        {...(!free && { onSubmitEditing: () => void save(), returnKeyType: "done" as const })}
        keyboardType={
          free ? "default" : step.kind === "number" ? "decimal-pad" : "numbers-and-punctuation"
        }
        placeholder={free ? "Type or dictate" : (placeholder[step.kind] ?? "")}
        placeholderTextColor={c.secondary}
        style={{ ...field, ...(free && { minHeight: 116, textAlignVertical: "top" as const }) }}
      />
      {free && !over && (
        <View accessibilityRole="radiogroup" accessibilityLabel="Then what?" style={{ gap: 8 }}>
          <Text
            maxFontSizeMultiplier={largestWords}
            style={{ color: c.ink, fontSize: 15, fontWeight: "600", paddingHorizontal: 6 }}
          >
            Then what?
          </Text>
          <View style={{ flexDirection: large ? "column" : "row", gap: 8 }}>
            {(Object.keys(destinations) as WriteTo[]).map((key) => {
              const on = key === to;
              return (
                <Pressable
                  key={key}
                  accessibilityRole="radio"
                  accessibilityLabel={destinations[key]}
                  accessibilityState={{ checked: on }}
                  onPress={() => setTo(key)}
                  style={{
                    ...share,
                    minHeight: 64,
                    borderRadius: 20,
                    padding: 8,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: on ? c.ink : c.field,
                  }}
                >
                  <Text
                    maxFontSizeMultiplier={1.3}
                    style={{
                      color: on ? c.onInk : c.ink,
                      fontSize: 15,
                      fontWeight: "600",
                      textAlign: "center",
                    }}
                  >
                    {destinations[key]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
    </Sheet>
  );
}

/** Something to read, or a short stack of choices to settle. Both end with Done. */
function SourceStep({ step, template, over, onAnswer, onBack, onLeave }: RitualStepProps) {
  const source = useRitualSource({ ...step, source: step.source ?? "today.glance" }, template);
  return (
    <Sheet
      step={step}
      over={over}
      onBack={onBack}
      main={{ label: "Done", onPress: () => onAnswer(true) }}
    >
      <RitualSourceItems source={source} onOpen={(path) => source.open(path, onLeave)} />
    </Sheet>
  );
}
