import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  passwordRequirementState,
} from "@personal-os/domain";
import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import Animated, { useAnimatedStyle, withTiming } from "react-native-reanimated";
import { Icon } from "../../components/icons";
import { useTheme } from "../../theme";

const slots = [0, 1, 2, 3, 4, 5, 6, 7] as const;

export function InvitationCode({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (code: string) => void;
  disabled: boolean;
}) {
  const t = useTheme();
  const [focused, setFocused] = useState(false);
  const [cursor, setCursor] = useState(0);
  return (
    <View style={styles.slots}>
      {slots.map((i) => (
        <View
          key={i}
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.slot,
            {
              marginLeft: i === 4 ? 4 : 0,
              backgroundColor: t.surface,
              borderColor: focused && i === Math.min(cursor, 7) ? t.information : t.line,
            },
          ]}
        >
          <Text style={{ fontSize: 19, fontWeight: "600", color: t.ink }}>
            {value[i]?.toUpperCase()}
          </Text>
        </View>
      ))}
      <TextInput
        accessibilityLabel="Invitation code"
        accessibilityHint="Eight letters or numbers"
        value={value}
        onChangeText={(text) => onChange(text.replace(/[^a-z0-9]/gi, "").slice(0, slots.length))}
        onSelectionChange={(event) => setCursor(event.nativeEvent.selection.end)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        editable={!disabled}
        keyboardType="ascii-capable"
        autoCapitalize="characters"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        autoCorrect={false}
        caretHidden
        style={[StyleSheet.absoluteFill, { color: "transparent", backgroundColor: "transparent" }]}
      />
    </View>
  );
}

const rules = [
  ["length", `${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} characters`],
  ["mixedCase", "Upper & lowercase"],
  ["number", "One number"],
  ["symbol", "One symbol"],
] as const;

export function Requirement({ met, label }: { met: boolean; label: string }) {
  const t = useTheme();
  const motion = useAnimatedStyle(() => ({
    opacity: withTiming(met ? 1 : 0, { duration: 160 }),
    transform: [{ scale: withTiming(met ? 1 : 0.7, { duration: 160 }) }],
  }));
  return (
    <View accessible accessibilityLabel={label + (met ? ", met" : ", unmet")} style={styles.rule}>
      <View style={{ width: 17, height: 17, justifyContent: "center", alignItems: "center" }}>
        <View
          style={{
            width: 13,
            height: 13,
            borderRadius: 7,
            borderWidth: 1,
            borderColor: t.secondary,
          }}
        />
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: t.canvas }, motion]}>
          <Icon name="check" size={17} color={t.success} />
        </Animated.View>
      </View>
      <Text style={{ color: met ? t.ink : t.secondary, fontSize: 13, flexShrink: 1 }}>{label}</Text>
    </View>
  );
}

export function PasswordStrength({ password }: { password: string }) {
  const t = useTheme();
  const state = passwordRequirementState(password);
  const count = rules.filter(([key]) => state[key]).length;
  const meter = useAnimatedStyle(() => ({
    width: withTiming(`${count * 25}%` as `${number}%`, { duration: 180 }),
  }));
  return (
    <View style={{ gap: 9, marginBottom: 8 }}>
      <View style={styles.summary}>
        <Text style={{ color: t.ink, fontSize: 13, fontWeight: "600" }}>Password strength</Text>
        <Text style={{ color: t.secondary, fontSize: 13 }}>{count} of 4</Text>
      </View>
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Password requirements met"
        accessibilityValue={{ min: 0, max: 4, now: count }}
        style={{ height: 4, borderRadius: 2, backgroundColor: t.line, overflow: "hidden" }}
      >
        <Animated.View
          style={[{ height: 4, backgroundColor: count === 4 ? t.success : t.information }, meter]}
        />
      </View>
      <View style={styles.rules}>
        {rules.map(([key, label]) => (
          <Requirement key={key} label={label} met={state[key]} />
        ))}
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  slots: { flexDirection: "row", gap: 4, marginBottom: 6 },
  slot: {
    minHeight: 48,
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  summary: { flexDirection: "row", justifyContent: "space-between" },
  rules: { flexDirection: "row", flexWrap: "wrap", rowGap: 7 },
  rule: { minWidth: "50%", flexDirection: "row", alignItems: "center", gap: 6 },
});
