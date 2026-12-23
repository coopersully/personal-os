import { useEffect, useState } from "react";
import { Keyboard, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../theme";
import { GlassButton } from "../glass-button";
import type { IconName } from "../icons";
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
        style={{ marginBottom: Math.max(insets.bottom, 16) }}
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
