import { type Ref, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  type TextInputProps,
  View,
} from "react-native";
import { Icon } from "../../components/icons";
import { radius, spacing, touchTarget, useTheme } from "../../theme";

/**
 * One labelled sign-in or account-recovery input. A correctable problem shows as a persistent field
 * error beneath the input (never a toast alone); a password field gets an end-aligned visibility
 * toggle.
 */
export function AuthField({
  label,
  error,
  ref,
  secureTextEntry,
  ...props
}: Omit<TextInputProps, "accessibilityLabel" | "style"> & {
  label: string;
  error?: string;
  ref?: Ref<TextInputInstance>;
}) {
  const t = useTheme();
  const [revealed, setRevealed] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={{ color: t.ink }}>{label}</Text>
      <View
        style={[
          styles.control,
          { backgroundColor: t.surface, paddingRight: secureTextEntry ? 0 : spacing.lg },
        ]}
      >
        <TextInput
          {...props}
          ref={ref}
          accessibilityLabel={label}
          // VoiceOver reads the correction with the field, as aria-describedby would on the web.
          accessibilityHint={error}
          secureTextEntry={secureTextEntry && !revealed}
          style={[styles.input, { color: t.ink }]}
        />
        {secureTextEntry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? "Hide password" : "Show password"}
            onPress={() => setRevealed((value) => !value)}
            hitSlop={spacing.xs}
            style={styles.toggle}
          >
            <Icon name={revealed ? "hidePassword" : "showPassword"} color={t.secondary} />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text accessibilityLiveRegion="polite" style={[styles.error, { color: t.destructive }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: spacing.sm },
  control: {
    height: 52,
    borderRadius: radius.menu,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: spacing.lg,
  },
  input: { flex: 1, height: "100%", fontSize: 17 },
  toggle: {
    width: touchTarget,
    height: touchTarget,
    alignItems: "center",
    justifyContent: "center",
  },
  error: { fontSize: 14 },
});
