import type { PropsWithChildren } from "react";
import { Alert, Platform, Text, View } from "react-native";
import { keepPress } from "../../components/feedback-store";
import { Action } from "../../components/forms/form-rows";
import { Icon, type IconName } from "../../components/icons";
import { Placeholder } from "../../components/placeholder";
import { useShellTitle } from "../../components/shell-title";
import { spacing, useTheme } from "../../theme";

// Form and settings rows are shared chrome; Tasks composes them rather than owning copies.
export {
  Action,
  Field,
  FormBody,
  Group,
  groupEdges,
  NavigationRow,
  SearchField,
  Section,
  styles,
  TitleField,
  ToggleRow,
} from "../../components/forms/form-rows";

export function Heading({
  children,
  icon,
  compact = false,
}: PropsWithChildren<{ icon?: IconName; compact?: boolean }>) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "flex-start",
        gap: spacing.md,
        marginBottom: compact ? 0 : spacing.lg,
      }}
    >
      {icon && (
        <View style={{ height: 34, justifyContent: "center" }}>
          <Icon name={icon} size={28} color={t.ink} />
        </View>
      )}
      <Text
        accessibilityRole="header"
        maxFontSizeMultiplier={1.6}
        style={{ color: t.ink, fontSize: 28, lineHeight: 34, fontWeight: "700", flexShrink: 1 }}
      >
        {children}
      </Text>
    </View>
  );
}
/** A page's own name, left out where the browser frame already shows it. */
export function PageHeading({ title }: { title: string }) {
  return useShellTitle() ? null : <Heading compact>{title}</Heading>;
}
export type Option = {
  value: string;
  label: string;
  icon?: IconName;
  color?: string;
  /** A choice that is not an entity, such as Any list, takes no entity icon. */
  plain?: boolean;
};
export { EnumChoice as Choice } from "../../components/forms/enum-choice";
export function State({
  loading,
  retry,
  empty,
}: {
  loading?: boolean;
  retry?: () => void;
  empty?: string;
}) {
  const t = useTheme();
  // Where the rows will be, not inset like a message.
  if (loading) return <Placeholder label="Loading tasks" />;
  return (
    <View style={{ padding: spacing.xl, alignItems: "center", gap: spacing.sm }}>
      {retry ? (
        <Action label="Retry loading" onPress={retry} />
      ) : (
        <Text style={{ color: t.secondary, textAlign: "center", fontSize: 16 }}>
          {empty ?? "Nothing here yet."}
        </Text>
      )}
    </View>
  );
}
export function confirm(
  title: string,
  message: string,
  accept: () => void,
  destructive = false,
  decline?: () => void,
) {
  if (Platform.OS === "web") {
    if (globalThis.confirm(`${title}\n\n${message}`)) accept();
    else decline?.();
  } else
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel", onPress: decline },
      {
        text: "Continue",
        style: destructive ? "destructive" : "default",
        onPress: keepPress(accept),
      },
    ]);
}
