import {
  Children,
  type PropsWithChildren,
  type ReactNode,
  type Ref,
  useLayoutEffect,
  useState,
} from "react";
import {
  Animated,
  Easing,
  Image,
  Platform,
  Pressable,
  Switch,
  Text,
  TextInput,
  type TextInputInstance,
  type TextInputProps,
  View,
  type ViewProps,
} from "react-native";
import { usePressFeedback } from "../../components/feedback-places";
import { Icon } from "../../components/icons";
import { motionIsStill, playMotion } from "../../components/motion";
import { useSwitchColors } from "../../components/switch-colors";
import { motion, touchTarget, useTheme, withAlpha } from "../../theme";
import { useScene } from "./scene";

const white = "#ffffff";
const nativeDriver = Platform.OS !== "web";

/**
 * A block that comes in with its page, a moment after the one before it. `drop` is for things that
 * arrive from outside, such as a notification or a letter.
 */
export function Enter({
  order = 0,
  drop = false,
  style,
  ...props
}: ViewProps & { order?: number; drop?: boolean }) {
  // Let go of at the end, for the reason `FadeIn` in components/motion.tsx gives.
  const [value, setValue] = useState(() => (motionIsStill() ? null : new Animated.Value(0)));
  const [hold] = useState((drop ? motion.leave : motion.step * 2) * order);
  useLayoutEffect(() => {
    if (!value) return;
    // The hold is part of the easing: a delay would show the block in its place for a frame first.
    const moving = drop ? motion.key + motion.pop : motion.key;
    const total = hold + moving;
    const ease = Easing.out(Easing.back(drop ? 1.4 : 0.8));
    return playMotion(
      Animated.timing(value, {
        toValue: 1,
        duration: total,
        easing: (at) => ease(Math.max(0, at * total - hold) / moving),
        useNativeDriver: nativeDriver,
      }),
      () => {
        value.setValue(1);
        setValue(null);
      },
    );
  }, [value, drop, hold]);
  return (
    <Animated.View
      {...props}
      style={[
        style,
        value
          ? {
              opacity: value.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] }),
              transform: [
                {
                  translateY: value.interpolate({
                    inputRange: [0, 1],
                    outputRange: [drop ? -56 : 14, 0],
                  }),
                },
              ],
            }
          : { opacity: 1, transform: [{ translateY: 0 }] },
      ]}
    />
  );
}

/** On the web the new question takes the focus, so it is read out and Tab goes on from it. */
function focusTitle(node: unknown) {
  if (typeof HTMLElement !== "undefined" && node instanceof HTMLElement) {
    node.tabIndex = -1;
    node.style.outline = "none";
    node.focus({ preventScroll: true });
  }
}

/**
 * One question: its words and drawing on the graphite and, when it needs an answer, a light sheet
 * with the fields. `sheetAt` is where the sheet starts on the drawing, for a page shorter than that.
 */
export function Page({
  title,
  detail,
  art,
  sheetAt = 0,
  wordsAt,
  children,
}: PropsWithChildren<{
  title: string;
  detail: ReactNode;
  art?: ReactNode;
  sheetAt?: number;
  /** How far down the words start, on the welcome page. */
  wordsAt?: number;
}>) {
  const { wordsTop, scale, settle } = useScene();
  const sheet = Children.toArray(children).length > 0;
  return (
    <View style={{ flexGrow: 1 }}>
      <View
        onLayout={({ nativeEvent }) => {
          const { height } = nativeEvent.layout;
          settle({ sheet: sheet ? height : null, words: height });
        }}
        style={{
          paddingTop: wordsAt === undefined ? wordsTop : wordsAt * scale,
          paddingHorizontal: 20,
          paddingBottom: 22,
          gap: 8,
          minHeight: sheet ? sheetAt * Math.min(1, scale) : undefined,
        }}
      >
        <Enter>
          <Text
            ref={focusTitle}
            accessibilityRole="header"
            maxFontSizeMultiplier={1.5}
            style={{
              color: white,
              fontSize: wordsAt === undefined ? 33 : 36,
              lineHeight: wordsAt === undefined ? 36 : 39,
              fontWeight: "700",
              letterSpacing: -0.9,
            }}
          >
            {title}
          </Text>
        </Enter>
        <Enter order={1}>
          <Text style={{ color: withAlpha(white, 0.85), fontSize: 16, lineHeight: 22 }}>
            {detail}
          </Text>
        </Enter>
        {art}
      </View>
      {sheet && (
        <Enter
          order={2}
          style={{ paddingHorizontal: 18, paddingTop: 20, paddingBottom: 12, gap: 10 }}
        >
          {children}
        </Enter>
      )}
    </View>
  );
}

/** The scene's button: white on the graphite and ink on the sheet, or quiet beside the way on. */
export function SceneButton({
  label,
  quiet = false,
  bare = false,
  wide = false,
  disabled = false,
  onPress,
}: {
  label: string;
  quiet?: boolean;
  /** Words alone, under a wide button. */
  bare?: boolean;
  wide?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const { dark } = useScene();
  const feedback = usePressFeedback(label);
  const off = disabled || feedback.busy;
  const fill = quiet ? (dark ? withAlpha(white, 0.14) : t.surface) : dark ? white : t.ink;
  const ink = quiet || bare ? (dark ? white : t.ink) : dark ? "#202024" : t.canvas;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: feedback.busy }}
      aria-busy={feedback.busy}
      disabled={off}
      onPress={feedback.press(onPress)}
      style={({ pressed }) => ({
        minHeight: 54,
        borderRadius: 27,
        paddingHorizontal: 24,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: bare ? "transparent" : fill,
        opacity: off ? 0.5 : pressed ? 0.7 : 1,
        ...(wide && { width: "100%" }),
      })}
    >
      <Text maxFontSizeMultiplier={1.4} style={{ color: ink, fontSize: 17, fontWeight: "600" }}>
        {feedback.label}
      </Text>
    </Pressable>
  );
}

/** One large field on the sheet, with what is wrong with it underneath. */
export function SceneField({
  label,
  error,
  ref,
  secureTextEntry,
  ...props
}: Omit<TextInputProps, "accessibilityLabel" | "style"> & {
  label: string;
  error?: string | undefined;
  ref?: Ref<TextInputInstance>;
}) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingLeft: 18,
          paddingRight: secureTextEntry ? 6 : 18,
          backgroundColor: t.surface,
          borderRadius: 20,
          borderCurve: "continuous",
          borderWidth: 2,
          borderColor: error ? t.destructive : focused ? t.ink : t.surface,
        }}
      >
        <View style={{ flex: 1, minWidth: 0, paddingTop: 8, paddingBottom: 9 }}>
          <Text aria-hidden style={{ color: t.secondary, fontSize: 13 }}>
            {label}
          </Text>
          <TextInput
            placeholderTextColor={withAlpha(t.secondary, 0.8)}
            {...props}
            ref={ref}
            accessibilityLabel={label}
            // VoiceOver reads the correction with the field.
            accessibilityHint={error}
            secureTextEntry={secureTextEntry && !revealed}
            onFocus={(event) => {
              setFocused(true);
              props.onFocus?.(event);
            }}
            onBlur={(event) => {
              setFocused(false);
              props.onBlur?.(event);
            }}
            style={{
              color: t.ink,
              fontSize: 21,
              fontWeight: "600",
              minHeight: 32,
              padding: 0,
              ...(Platform.OS === "web" && ({ outlineStyle: "none" } as object)),
            }}
          />
        </View>
        {secureTextEntry && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? "Hide password" : "Show password"}
            onPress={() => setRevealed((value) => !value)}
            style={{
              width: touchTarget,
              height: touchTarget,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name={revealed ? "hidePassword" : "showPassword"} color={t.secondary} />
          </Pressable>
        )}
      </View>
      {!!error && (
        <Text
          accessibilityLiveRegion="polite"
          style={{ color: t.destructive, fontSize: 15, lineHeight: 20, paddingHorizontal: 6 }}
        >
          {error}
        </Text>
      )}
    </View>
  );
}

/** Rows on the sheet, in one rounded group. */
export function Rows({ children }: PropsWithChildren) {
  const t = useTheme();
  return (
    <View
      style={{
        borderRadius: 24,
        borderCurve: "continuous",
        overflow: "hidden",
        backgroundColor: t.surface,
      }}
    >
      {Children.toArray(children).map((child, index) => (
        <View
          key={(child as { key?: string }).key ?? index}
          style={index > 0 && { borderTopWidth: 1, borderTopColor: withAlpha(t.ink, 0.08) }}
        >
          {child}
        </View>
      ))}
    </View>
  );
}

const rowLook = {
  minHeight: 64,
  flexDirection: "row",
  alignItems: "center",
  gap: 12,
  paddingHorizontal: 14,
  paddingVertical: 10,
} as const;

function RowWords({ title, detail }: { title: string; detail?: string | undefined }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{title}</Text>
      {!!detail && (
        <Text style={{ color: t.secondary, fontSize: 14, lineHeight: 18 }}>{detail}</Text>
      )}
    </View>
  );
}

export function SwitchRow({
  title,
  detail,
  on,
  disabled = false,
  leading,
  onChange,
}: {
  title: string;
  detail?: string;
  on: boolean;
  disabled?: boolean;
  leading?: ReactNode;
  onChange: (on: boolean) => void;
}) {
  const t = useTheme();
  const colors = useSwitchColors(t.success);
  return (
    <View style={rowLook}>
      {leading}
      <RowWords title={title} detail={detail} />
      <Switch
        accessibilityLabel={title}
        accessibilityHint={detail}
        value={on}
        disabled={disabled}
        onValueChange={onChange}
        {...colors}
      />
    </View>
  );
}

/** One of several, with a filled check on the chosen one. */
export function ChoiceRow({
  title,
  detail,
  chosen,
  onPress,
}: {
  title: string;
  detail?: string;
  chosen: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={detail ? `${title}. ${detail}` : title}
      accessibilityState={{ checked: chosen }}
      aria-checked={chosen}
      onPress={onPress}
      style={({ pressed }) => ({ ...rowLook, opacity: pressed ? 0.6 : 1 })}
    >
      <RowWords title={title} detail={detail} />
      <View
        style={{
          width: 26,
          height: 26,
          borderRadius: 13,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: chosen ? t.ink : withAlpha(t.ink, 0.1),
        }}
      >
        {chosen && <Icon name="save" size={17} color={t.canvas} />}
      </View>
    </Pressable>
  );
}

/** A row that brings something in: what it is, what it said last, and the word that acts. */
export function SourceRow({
  mark,
  title,
  detail,
  state,
  action = "Connect",
  disabled = false,
  onPress,
  onAdjust,
}: {
  mark: ReactNode;
  title: string;
  detail: string;
  state: "idle" | "busy" | "done";
  action?: string;
  disabled?: boolean;
  onPress: () => void;
  onAdjust?: (() => void) | undefined;
}) {
  const t = useTheme();
  const tile = (
    <View
      style={{
        width: 44,
        height: 44,
        borderRadius: 13,
        borderCurve: "continuous",
        alignItems: "center",
        justifyContent: "center",
        // Trademarks are drawn for a light ground.
        backgroundColor: white,
      }}
    >
      {mark}
    </View>
  );
  if (state !== "idle")
    return (
      <View style={rowLook}>
        {tile}
        <View accessible style={{ flex: 1 }}>
          <RowWords title={title} detail={detail} />
        </View>
        {state === "done" && onAdjust ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Adjust ${title}`}
            onPress={onAdjust}
            style={({ pressed }) => ({
              width: touchTarget,
              height: touchTarget,
              borderRadius: touchTarget / 2,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: withAlpha(t.ink, 0.07),
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Icon name="settings" size={20} color={t.ink} />
          </Pressable>
        ) : (
          state === "done" && <Icon name="save" size={22} color={t.success} />
        )}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${detail}, ${action}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ ...rowLook, opacity: disabled ? 0.5 : pressed ? 0.6 : 1 })}
    >
      {tile}
      <RowWords title={title} detail={detail} />
      <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{action}</Text>
    </Pressable>
  );
}

export function Hint({ children }: PropsWithChildren) {
  const t = useTheme();
  return (
    <Text style={{ color: t.secondary, fontSize: 13, lineHeight: 18, paddingHorizontal: 4 }}>
      {children}
    </Text>
  );
}

/** Words on the sheet that do something small, such as sending a code again. */
export function TextButton({
  label,
  disabled = false,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  const feedback = usePressFeedback(label);
  const off = disabled || feedback.busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: feedback.busy }}
      disabled={off}
      onPress={feedback.press(onPress)}
      style={({ pressed }) => ({
        minHeight: touchTarget,
        justifyContent: "center",
        alignSelf: "flex-start",
        paddingHorizontal: 4,
        opacity: off ? 0.5 : pressed ? 0.6 : 1,
      })}
    >
      <Text style={{ color: t.ink, fontSize: 16, fontWeight: "600" }}>{feedback.label}</Text>
    </Pressable>
  );
}

/** Words inside a sentence that open a page. */
export function InlineLink({ label, onPress }: { label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Text
      accessibilityRole="link"
      onPress={onPress}
      style={{ color: t.ink, textDecorationLine: "underline" }}
    >
      {label}
    </Text>
  );
}

const icons = {
  today: require("../../../assets/app-icons/Today.png"),
  mail: require("../../../assets/app-icons/Mail.png"),
  calendar: require("../../../assets/app-icons/Calendar.png"),
  tasks: require("../../../assets/app-icons/Tasks.png"),
  finances: require("../../../assets/app-icons/Finances.png"),
} as const;

/** A workspace's own Home Screen icon. */
export function AppIcon({ of, size }: { of: keyof typeof icons; size: number }) {
  return (
    <Image
      source={icons[of]}
      accessible={false}
      style={{ width: size, height: size, borderRadius: size * 0.26, borderCurve: "continuous" }}
    />
  );
}

/** What a notification from nohmi looks like. */
export function Notice({
  icon,
  title,
  detail,
  when,
}: {
  icon: keyof typeof icons;
  title: string;
  detail: string;
  when?: string;
}) {
  const t = useTheme();
  const { dark } = useScene();
  return (
    <View
      accessible
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderRadius: 22,
        borderCurve: "continuous",
        // On the graphite it is a light card in either theme.
        backgroundColor: dark ? "#faf9f7" : t.surface,
      }}
    >
      <AppIcon of={icon} size={44} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: dark ? "#202024" : t.ink, fontSize: 16, fontWeight: "600" }}>
          {title}
        </Text>
        <Text style={{ color: dark ? "#54545e" : t.secondary, fontSize: 14, lineHeight: 18 }}>
          {detail}
        </Text>
      </View>
      {!!when && (
        <Text
          style={{
            alignSelf: "flex-start",
            color: dark ? "#54545e" : t.secondary,
            fontSize: 14,
          }}
        >
          {when}
        </Text>
      )}
    </View>
  );
}
