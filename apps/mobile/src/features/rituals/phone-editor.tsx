import type { RitualStep } from "@personal-os/domain";
import { type PropsWithChildren, type ReactNode, useRef } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formSaveGap, useFormKeyboardOffset } from "../../components/forms/form-save";
import { MoreOptions } from "../../components/forms/more-options";
import { PlanningPicker } from "../../components/forms/planning-picker";
import { ReorderList } from "../../components/forms/reorder-list";
import { RowTile, rowTone } from "../../components/forms/row-look";
import type { IconName } from "../../components/icons";
import { PictureScreen } from "../../components/picture-screen";
import { useTheme, withAlpha } from "../../theme";
import { lookIcon } from "../appearance/record-icon";
import { ritualPalette } from "../briefing/ritual-palette";
import { stepSummary } from "./step-editor";
import { StepsArc, stepsPictureHeight } from "./steps-picture";

/** Solid tiles, dark enough for a white glyph in both appearances. */
const tiles = ["#005be6", "#b8480b", "#d4005a", "#7a3b9c", "#a06a00"];

/** "5 steps, at least 5 minutes". Only a timer says how long a step takes, so nothing is guessed. */
export function stepsTitle(steps: readonly RitualStep[]) {
  const count = steps.length === 1 ? "1 step" : `${steps.length} steps`;
  const minutes = steps.reduce((total, step) => total + (step.timerMinutes ?? 0), 0);
  return minutes
    ? `${count}, at least ${minutes === 1 ? "1 minute" : `${minutes} minutes`}`
    : count;
}

/** A ritual on iPhone: its path across the sky, its steps in order, and when it starts. */
export function PhoneRitualEditor({
  kind,
  steps,
  time,
  timeZone,
  liveActivity,
  enabled,
  disabled,
  saveDisabled,
  notice,
  more,
  onOpenStep,
  onMoveStep,
  onAddStep,
  onSave,
  onChange,
}: {
  kind: "morning" | "evening";
  steps: readonly RitualStep[];
  time: string;
  timeZone: string;
  liveActivity: boolean;
  /** Set only while the ritual was off, so turning it on is on the page and not a tap away. */
  enabled?: boolean | undefined;
  disabled: boolean;
  saveDisabled: boolean;
  notice?: ReactNode;
  /** The settings most people leave alone. */
  more: ReactNode;
  onOpenStep: (step: RitualStep) => void;
  onMoveStep: (from: number, to: number) => void;
  onAddStep: () => void;
  onSave: () => void;
  onChange: (patch: { time?: string; liveActivity?: boolean; enabled?: boolean }) => void;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const keyboard = useFormKeyboardOffset();
  const { top, bottom, ink, dark } = ritualPalette(kind);
  // A step keeps its color while it is moved.
  const order = useRef<string[]>([]);
  for (const { id } of steps) if (!order.current.includes(id)) order.current.push(id);
  const tile = (id: string) => tiles[order.current.indexOf(id) % tiles.length] as string;
  return (
    <>
      <PictureScreen
        tabBar={false}
        picture={{
          palette: { top, bottom, ink, dark },
          title: stepsTitle(steps),
          art: <StepsArc count={steps.length} ink={ink} />,
          artHeight: stepsPictureHeight,
        }}
      >
        <Rows>
          <ReorderList
            items={steps}
            disabled={disabled}
            label={(step, index) =>
              `Step ${index + 1}, ${step.label.trim() || "No name yet"}, ${stepSummary(step, true)}`
            }
            onOpen={onOpenStep}
            onMove={onMoveStep}
          >
            {(step) => (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <RowTile
                  icon={lookIcon(
                    { icon: null, color: null, description: null },
                    step.label,
                    "check",
                  )}
                  color={tile(step.id)}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.4}
                    style={{ color: t.ink, fontSize: 16, fontWeight: "500" }}
                  >
                    {step.label.trim() || "No name yet"}
                  </Text>
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.4}
                    style={{ color: t.secondary, fontSize: 13 }}
                  >
                    {stepSummary(step, true)}
                  </Text>
                </View>
              </View>
            )}
          </ReorderList>
        </Rows>
        {notice}
        <Rows>
          {enabled !== undefined && (
            <SwitchRow
              icon="today"
              label="On"
              value={enabled}
              disabled={disabled}
              onChange={(next) => onChange({ enabled: next })}
            />
          )}
          {enabled !== undefined && <Divider />}
          <View style={{ flexDirection: "row" }}>
            <View style={{ paddingLeft: 16, paddingTop: 10, marginRight: -4 }}>
              <RowTile icon="clock" color={rowTone.gray} />
            </View>
            <View style={{ flex: 1, minHeight: 56, justifyContent: "center" }}>
              <PlanningPicker
                mode="time"
                label="Starts at"
                value={time}
                timeZone={timeZone}
                disabled={disabled}
                onChange={(next) => onChange({ time: next })}
              />
            </View>
          </View>
          <Divider />
          <SwitchRow
            icon="lock"
            label="Show on Lock Screen"
            value={liveActivity}
            disabled={disabled}
            onChange={(next) => onChange({ liveActivity: next })}
          />
        </Rows>
        <MoreOptions>{more}</MoreOptions>
        {/* Room for the buttons that float over the end of the page. */}
        <View style={{ height: 80 }} />
      </PictureScreen>
      <View
        pointerEvents="box-none"
        style={{
          position: "absolute",
          right: 18,
          bottom: keyboard ? keyboard + formSaveGap : Math.max(insets.bottom, 18),
          flexDirection: "row",
          gap: 10,
        }}
      >
        <Foot
          label="Add step"
          color={t.ink}
          fill={t.surface}
          disabled={disabled || steps.length >= 20}
          onPress={onAddStep}
        />
        <Foot
          label="Save"
          color={t.white}
          fill={t.tasks}
          disabled={saveDisabled}
          onPress={onSave}
        />
      </View>
    </>
  );
}

function Rows({ children }: PropsWithChildren) {
  const t = useTheme();
  return (
    <View
      style={{
        borderRadius: 20,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: t.surface,
      }}
    >
      {children}
    </View>
  );
}
function Divider() {
  const t = useTheme();
  return <View style={{ height: 1, backgroundColor: withAlpha(t.ink, 0.08) }} />;
}

function SwitchRow({
  icon,
  label,
  value,
  disabled,
  onChange,
}: {
  icon: IconName;
  label: string;
  value: boolean;
  disabled: boolean;
  onChange: (value: boolean) => void;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        minHeight: 60,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 10,
      }}
    >
      <RowTile icon={icon} color={rowTone.gray} />
      <Text style={{ flex: 1, color: t.ink, fontSize: 16, fontWeight: "500" }}>{label}</Text>
      <Switch
        accessibilityLabel={label}
        value={value}
        disabled={disabled}
        onValueChange={onChange}
        trackColor={{ true: rowTone.done }}
      />
    </View>
  );
}

function Foot({
  label,
  color,
  fill,
  disabled,
  onPress,
}: {
  label: string;
  color: string;
  fill: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 52,
        borderRadius: 26,
        paddingHorizontal: 24,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: fill,
        // The page scrolls under the buttons, so an unavailable one fades its words, not its fill.
        boxShadow: `0 0 0 4px ${t.canvas}`,
      }}
    >
      {({ pressed }) => (
        <Text
          maxFontSizeMultiplier={1.4}
          style={{ color, fontSize: 17, fontWeight: "600", opacity: disabled || pressed ? 0.5 : 1 }}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}
