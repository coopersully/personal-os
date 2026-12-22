import { type ComponentRef, type PropsWithChildren, useEffect, useRef } from "react";
import { AccessibilityInfo, Pressable, Text, View } from "react-native";
import { Icon } from "../../components/icons";
import { spacing, useTheme } from "../../theme";

export type AlertChoice = { label: string; disabled?: boolean; onPress: () => void };

function AlertButton({ choice, primary }: { choice: AlertChoice; primary: boolean }) {
  const t = useTheme();
  const disabled = !!choice.disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={choice.onPress}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 48,
        borderRadius: 24,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: spacing.md,
        backgroundColor: primary ? t.ink : t.canvas,
        opacity: disabled ? 0.4 : pressed ? 0.6 : 1,
      })}
    >
      <Text style={{ color: primary ? t.canvas : t.ink, fontSize: 16, fontWeight: "600" }}>
        {choice.label}
      </Text>
    </Pressable>
  );
}

/**
 * Today's one alert: what happened, one line on what it means, and at most two answers with the
 * likelier one at the bottom right. The X puts it away without choosing. Leave `onDismiss` out only
 * when nothing else is on the page to go back to.
 */
export function TodayAlert({
  label,
  title,
  detail,
  secondary,
  primary,
  onDismiss,
  children,
}: PropsWithChildren<{
  /** Names the group for VoiceOver when it differs from the title. */
  label?: string;
  title: string;
  detail?: string | null;
  secondary?: AlertChoice | undefined;
  primary?: AlertChoice | undefined;
  onDismiss?: (() => void) | undefined;
}>) {
  const t = useTheme();
  const heading = useRef<ComponentRef<typeof Text>>(null);
  const shown = useRef(title);
  useEffect(() => {
    // A new question replaces this one in place; move VoiceOver to it.
    if (shown.current === title) return;
    shown.current = title;
    if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, "focus");
  }, [title]);
  return (
    <View
      accessibilityLabel={label ?? title}
      style={{ backgroundColor: t.surface, borderRadius: 22, padding: spacing.lg, gap: 3 }}
    >
      <View style={{ paddingRight: onDismiss ? 36 : 0 }}>
        <Text
          ref={heading}
          accessibilityRole="header"
          style={{ color: t.ink, fontSize: 17, lineHeight: 22, fontWeight: "600" }}
        >
          {title}
        </Text>
        {!!detail && (
          <Text style={{ color: t.secondary, fontSize: 15, lineHeight: 20, marginTop: 3 }}>
            {detail}
          </Text>
        )}
      </View>
      {children}
      {(secondary || primary) && (
        <View style={{ flexDirection: "row", gap: 10, marginTop: spacing.md }}>
          {secondary && <AlertButton choice={secondary} primary={false} />}
          {primary && <AlertButton choice={primary} primary />}
        </View>
      )}
      {onDismiss && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Dismiss: ${title}`}
          onPress={onDismiss}
          style={{
            position: "absolute",
            top: 4,
            right: 4,
            width: 44,
            height: 44,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Icon name="cancel" color={t.secondary} size={18} />
        </Pressable>
      )}
    </View>
  );
}
