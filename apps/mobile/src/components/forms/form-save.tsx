import { useContext, useEffect, useState } from "react";
import {
  Keyboard,
  type KeyboardEvent,
  Platform,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../theme";
import { FormFeedback, usePressFeedback } from "../feedback-places";
import { GlassButton, glassButtonSize } from "../glass-button";
import { Icon, type IconName } from "../icons";
import { roundButtonTone } from "../round-button";
import { WorkspaceClearance } from "../workspace-clearance";
/** Space between the action and an open keyboard. */
export const formSaveGap = 12;
/**
 * Floating bottom-right form action. It says what it does in words; pass an icon only for a page's
 * own floating button, never for the button that saves a form. On iPhone it is solid, in the
 * workspace's color or ink; the browser keeps its glass.
 */
export function FormSave({
  disabled,
  onPress,
  keyboardOffset,
  label = "Save changes",
  icon,
  workspace = "",
  footer = false,
}: {
  /** In a flex column, let the scroll viewport end before the action and its feedback. */
  footer?: boolean;
  label?: string;
  icon?: IconName;
  disabled: boolean;
  onPress: () => void;
  /** Whose color the iPhone button takes. */
  workspace?: string;
  keyboardOffset?: number;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const clearance = useContext(WorkspaceClearance);
  const defaultKeyboardOffset = useFormKeyboardOffset(keyboardOffset === undefined);
  const solid = Platform.OS === "ios";
  // The home indicator is under an open keyboard, so the button sits just above the keys.
  const marginBottom = defaultKeyboardOffset ? formSaveGap : Math.max(insets.bottom, 16);
  const button = { label, icon, disabled, onPress };
  const bottom =
    (keyboardOffset ?? defaultKeyboardOffset) + (Platform.OS === "web" ? clearance : 0);
  const side = solid ? 18 : 20;
  return (
    <View
      pointerEvents="box-none"
      style={{
        ...(footer
          ? {
              flexShrink: 0,
              paddingHorizontal: side,
              paddingTop: formSaveGap,
              paddingBottom: bottom,
              backgroundColor: t.canvas,
            }
          : { position: "absolute" as const, bottom, left: side, right: side }),
        alignItems: "flex-end",
      }}
    >
      <FormFeedback solid>
        {solid ? (
          <SolidSave {...button} workspace={workspace} marginBottom={marginBottom} />
        ) : (
          <GlassButton {...button} size="floating" tint={t.ink} style={{ marginBottom }} />
        )}
      </FormFeedback>
    </View>
  );
}

function SolidSave({
  label,
  icon,
  disabled,
  onPress,
  workspace,
  marginBottom,
}: {
  label: string;
  icon: IconName | undefined;
  disabled: boolean;
  onPress: () => void;
  workspace: string;
  marginBottom: number;
}) {
  const t = useTheme();
  const { fill, ink } = roundButtonTone(t, workspace);
  const feedback = usePressFeedback(label);
  const waiting = disabled || feedback.busy;
  return (
    <View>
      {/* A button that waits is faint: the form under it must not show through. */}
      <View
        testID="save-backing"
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: marginBottom,
          borderRadius: glassButtonSize.floating / 2,
          backgroundColor: t.canvas,
        }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: waiting, busy: feedback.busy }}
        aria-busy={feedback.busy}
        disabled={waiting}
        onPress={feedback.press(onPress)}
        style={({ pressed }) => ({
          marginBottom,
          height: glassButtonSize.floating,
          minWidth: glassButtonSize.floating,
          paddingHorizontal: icon ? 0 : 24,
          borderRadius: glassButtonSize.floating / 2,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: fill,
          opacity: waiting ? 0.4 : pressed ? 0.8 : 1,
          ...(icon && { boxShadow: "0px 10px 24px -10px rgba(0,0,0,0.5)" }),
        })}
      >
        {icon ? (
          <Icon name={icon} size={24} color={ink} />
        ) : (
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
            style={{ color: ink, fontSize: 17, fontWeight: "600" }}
          >
            {feedback.label}
          </Text>
        )}
      </Pressable>
    </View>
  );
}

/** Use screen-space keyboard geometry for forms with a floating action. */
export function useFormKeyboardOffset(enabled = true) {
  const { height } = useWindowDimensions();
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const measure = (event: KeyboardEvent) =>
      setOffset(Math.max(0, height - event.endCoordinates.screenY));
    const change = Keyboard.addListener("keyboardWillChangeFrame", measure);
    // A field that takes the focus as its page opens can start the keyboard before the line above.
    const shown = Keyboard.addListener("keyboardDidShow", measure);
    const hide = Keyboard.addListener("keyboardDidHide", () => setOffset(0));
    return () => {
      change.remove();
      shown.remove();
      hide.remove();
    };
  }, [enabled, height]);
  return offset;
}

/**
 * Holds room for the floating action above an open keyboard, so a form ends there instead of
 * running under the button. Put it between the form and its `FormSave`. With `always`, the page
 * also ends above the button while there is no keyboard.
 */
export function FormSaveSpace({ always = false }: { always?: boolean }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const offset = useFormKeyboardOffset();
  if (!offset && !always) return null;
  return (
    <View
      testID="form-save-space"
      style={{
        height:
          offset +
          (offset ? formSaveGap : Math.max(insets.bottom, 16)) +
          glassButtonSize.floating +
          formSaveGap,
        backgroundColor: t.canvas,
      }}
    />
  );
}

export function FloatingAdd({
  label,
  onPress,
  workspace,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  workspace?: string;
  disabled?: boolean;
}) {
  return (
    <FormSave
      label={label}
      icon="add"
      disabled={disabled}
      onPress={onPress}
      {...(workspace && { workspace })}
    />
  );
}
