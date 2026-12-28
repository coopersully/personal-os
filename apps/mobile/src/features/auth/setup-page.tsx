import { Children, type PropsWithChildren, type ReactNode } from "react";
import { ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { RowTile } from "../../components/forms/row-look";
import { HeaderCircle, headerTone } from "../../components/header-circle";
import { Icon, type IconName } from "../../components/icons";
import { RowPressable } from "../../components/row-pressable";
import { useTheme, withAlpha } from "../../theme";

/** A page of setup: a sentence, what it asks, and the buttons at the bottom right. */
export function SetupPage({
  title,
  detail,
  foot,
  onBack,
  children,
}: PropsWithChildren<{
  title: string;
  detail?: string;
  foot: ReactNode;
  onBack?: (() => void) | undefined;
}>) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: t.canvas }}>
      {onBack && (
        <View style={{ paddingTop: insets.top + 4, paddingLeft: 18 + insets.left }}>
          <HeaderCircle
            icon="chevron"
            back
            label="Back"
            tone={headerTone(t, null)}
            onPress={onBack}
          />
        </View>
      )}
      <ScrollView
        contentContainerStyle={{
          paddingTop: onBack ? 14 : insets.top + 42,
          paddingBottom: 24,
          paddingLeft: 18 + insets.left,
          paddingRight: 18 + insets.right,
          gap: 12,
        }}
      >
        <Text
          accessibilityRole="header"
          maxFontSizeMultiplier={1.6}
          style={{
            color: t.ink,
            fontSize: 34,
            lineHeight: 37,
            fontWeight: "700",
            letterSpacing: -0.9,
          }}
        >
          {title}
        </Text>
        {detail && (
          <Text style={{ color: t.secondary, fontSize: 16, lineHeight: 22 }}>{detail}</Text>
        )}
        {children}
      </ScrollView>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          justifyContent: "flex-end",
          gap: 10,
          paddingTop: 12,
          paddingBottom: Math.max(insets.bottom, 34),
          paddingHorizontal: 18 + Math.max(insets.left, insets.right),
        }}
      >
        {foot}
      </View>
    </View>
  );
}

export function SetupRows({ children }: PropsWithChildren) {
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

export function SetupRow({
  icon,
  color,
  title,
  detail,
  value,
  connected = false,
  chosen,
  disabled = false,
  onPress,
}: {
  icon: IconName;
  color: string;
  title: string;
  detail?: string | undefined;
  /** The word that acts, such as "Connect". */
  value?: string;
  connected?: boolean;
  /** One of several, and whether it is the one. */
  chosen?: boolean;
  disabled?: boolean;
  onPress?: () => void;
}) {
  const t = useTheme();
  const words = connected ? "Connected" : value;
  const look = {
    minHeight: 61,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  } as const;
  const content = (
    <>
      <RowTile icon={icon} color={color} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text maxFontSizeMultiplier={1.8} style={{ color: t.ink, fontSize: 16, fontWeight: "500" }}>
          {title}
        </Text>
        {!!detail && <Text style={{ color: t.secondary, fontSize: 13 }}>{detail}</Text>}
      </View>
      {!!words && (
        <Text
          maxFontSizeMultiplier={1.6}
          style={{ color: connected ? t.success : disabled ? t.secondary : t.ink, fontSize: 16 }}
        >
          {words}
        </Text>
      )}
      {chosen && <Icon name="save" size={20} color={t.ink} />}
    </>
  );
  // A row that only tells something is not a button.
  if (!onPress || connected)
    return (
      <View accessible style={look}>
        {content}
      </View>
    );
  return (
    <RowPressable
      accessibilityRole={chosen === undefined ? "button" : "radio"}
      accessibilityLabel={[title, detail, words].filter(Boolean).join(", ")}
      accessibilityState={{ disabled, ...(chosen !== undefined && { checked: chosen }) }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ ...look, opacity: pressed ? 0.6 : 1 })}
    >
      {content}
    </RowPressable>
  );
}
