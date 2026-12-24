import { useEffect, useState } from "react";
import { Keyboard, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../theme";
import { GlassButton, glassButtonSize } from "../glass-button";
import type { IconName } from "../icons";
/** Space between the action and an open keyboard. */
export const formSaveGap = 12;
/**
 * Floating bottom-right form action. It says what it does in words; pass an icon only for a page's
 * own floating button, never for the button that saves a form.
 */
export function FormSave({
  disabled,
  onPress,
  keyboardOffset,
  label = "Save changes",
  icon,
}: {
  label?: string;
  icon?: IconName;
  disabled: boolean;
  onPress: () => void;
  /** @deprecated Primary actions are monochrome ink in every workspace; kept for callers. */
  workspace?: string;
  keyboardOffset?: number;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const defaultKeyboardOffset = useFormKeyboardOffset(keyboardOffset === undefined);
  return (
    <View
      pointerEvents="box-none"
      style={{ position: "absolute", bottom: keyboardOffset ?? defaultKeyboardOffset, right: 20 }}
    >
      <GlassButton
        size="floating"
        label={label}
        icon={icon}
        tint={t.ink}
        disabled={disabled}
        onPress={onPress}
        style={{
          // The home indicator is under an open keyboard, so the button sits just above the keys.
          marginBottom: defaultKeyboardOffset ? formSaveGap : Math.max(insets.bottom, 16),
        }}
      />
    </View>
  );
}

/** Use screen-space keyboard geometry for forms with a floating action. */
export function useFormKeyboardOffset(enabled = true) {
  const { height } = useWindowDimensions();
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const change = Keyboard.addListener("keyboardWillChangeFrame", (event) => {
      setOffset(Math.max(0, height - event.endCoordinates.screenY));
    });
    const hide = Keyboard.addListener("keyboardDidHide", () => setOffset(0));
    return () => {
      change.remove();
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
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return <FormSave label={label} icon="add" disabled={disabled} onPress={onPress} />;
}
