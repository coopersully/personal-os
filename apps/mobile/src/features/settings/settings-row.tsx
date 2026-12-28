import type { ReactNode } from "react";
import { Text, useWindowDimensions, View } from "react-native";
import { Chevron } from "../../components/chevron";
import { usePressFeedback } from "../../components/feedback-places";
import { formRow } from "../../components/forms/form-row";
import { RowIcon, useRowTiles } from "../../components/forms/row-look";
import { Icon, type IconName } from "../../components/icons";
import { RowPressable } from "../../components/row-pressable";
import { type SettingsWorkspace, useSettingsAccent } from "../../components/settings-accent";
import { SettingDetail, SettingLabel, SettingValue } from "../../components/settings-row-content";
import { spacing, useTheme, workspaceColor } from "../../theme";
export function SettingsRow({
  label,
  value,
  icon,
  leading,
  workspace,
  selected = false,
  onPress,
}: {
  label: string;
  value?: string;
  /** The page open beside a list of rows. */
  selected?: boolean;
  icon?: IconName;
  workspace?: SettingsWorkspace;
  leading?: ReactNode;
  onPress: () => void;
}) {
  const t = useTheme();
  const tiles = useRowTiles();
  return (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      onPress={onPress}
      style={({ pressed }) => ({ ...rowStyle, opacity: pressed ? 0.6 : 1 })}
    >
      {leading ??
        (icon &&
          (tiles ? (
            <RowIcon name={icon} filled={selected} {...(workspace && { color: t[workspace] })} />
          ) : workspace ? (
            <View
              style={{
                width: 32,
                height: 32,
                borderRadius: 8,
                flexShrink: 0,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: `${workspaceColor(t, workspace)}18`,
              }}
            >
              <Icon name={icon} filled={selected} color={workspaceColor(t, workspace)} size={22} />
            </View>
          ) : (
            <Icon name={icon} filled={selected} color={t.secondary} size={22} />
          )))}
      <SettingsRowText label={label} value={value} />
      {!tiles && (
        <View>
          <Chevron />
        </View>
      )}
    </RowPressable>
  );
}

/** A discrete action uses the same row geometry as Settings navigation, without a chevron. */
export function SettingsActionRow({
  label,
  icon,
  leading,
  onPress,
  disabled = false,
  destructive = false,
}: {
  label: string;
  icon?: IconName;
  leading?: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  const t = useTheme();
  const feedback = usePressFeedback(label);
  const accent = useSettingsAccent();
  const tiles = useRowTiles();
  const color = destructive ? t.destructive : tiles ? t.ink : accent;
  return (
    <RowPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || feedback.busy, busy: feedback.busy }}
      aria-busy={feedback.busy}
      disabled={disabled || feedback.busy}
      onPress={feedback.press(onPress)}
      style={({ pressed }) => ({
        ...rowStyle,
        opacity: disabled || feedback.busy ? 0.4 : pressed ? 0.6 : 1,
      })}
    >
      {leading ??
        (icon ? (
          tiles ? (
            <RowIcon name={icon} />
          ) : (
            <Icon name={icon} color={color} size={22} />
          )
        ) : null)}
      <SettingLabel style={{ color }}>{feedback.label}</SettingLabel>
    </RowPressable>
  );
}
/** Configuration metadata is readable content, never a disabled button. */
export function SettingsDetailRow({
  label,
  value,
  icon,
  attention = false,
}: {
  label: string;
  value: string;
  icon?: IconName;
  attention?: boolean;
}) {
  return (
    <View accessibilityLabel={`${label}, ${value}`} style={rowStyle}>
      {icon && <RowIcon name={icon} />}
      <SettingsRowText label={label} value={value} attention={attention} />
    </View>
  );
}

/** Large text needs separate lines so the trailing value cannot squeeze the label. */
function SettingsRowText({
  label,
  value,
  attention = false,
}: {
  label: string;
  value?: string;
  attention?: boolean;
}) {
  const t = useTheme();
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= 1.3 && !!value;
  const content = (
    <>
      <SettingLabel style={stacked ? { flex: 0 } : undefined}>{label}</SettingLabel>
      {value && (
        <SettingValue
          style={{
            ...(stacked ? { maxWidth: "100%", textAlign: "left" } : {}),
            ...(attention ? { color: t.warning } : {}),
          }}
        >
          {value}
        </SettingValue>
      )}
    </>
  );
  return stacked ? (
    <View style={{ flex: 1, minWidth: 0, flexDirection: "column", gap: spacing.xs }}>
      {content}
    </View>
  ) : (
    content
  );
}

export function SettingsIdentity({
  name,
  detail,
  leading,
}: {
  name: string;
  detail?: string | null;
  leading: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={{ ...rowStyle, gap: spacing.lg }}>
      {leading}
      <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
        <Text style={{ color: t.ink, fontSize: 20, fontWeight: "600" }}>{name}</Text>
        {detail && <SettingDetail selectable>{detail}</SettingDetail>}
      </View>
    </View>
  );
}
const rowStyle = formRow;
