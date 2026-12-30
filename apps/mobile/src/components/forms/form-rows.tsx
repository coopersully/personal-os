import type { ComponentProps, PropsWithChildren, ReactNode } from "react";
import { Children, Fragment, isValidElement, useContext, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  type TextInputProps,
  View,
} from "react-native";
import { radius, spacing, touchTarget, useTheme } from "../../theme";
import { Chevron } from "../chevron";
import { FieldProblem, FormFeedback, usePressFeedback } from "../feedback-places";
import { answering, clearFormProblems } from "../feedback-store";
import { useHeaderRoom } from "../header-room";
import type { IconName } from "../icons";
import { KeyboardScrollView } from "../keyboard-scroll-view";
import { Arrive } from "../motion";
import { useSettingsAccent, useSettingsAccentColor } from "../settings-accent";
import { SettingDetail, SettingLabel, SettingValue } from "../settings-row-content";
import { useSteadyPress } from "../steady-press";
import { useSwitchColors } from "../switch-colors";
import { formBlock, formRow } from "./form-row";
import { InGroup } from "./in-group";
import { RowIcon, useRowTiles } from "./row-look";

export { formBlock, formRow, insetRow } from "./form-row";
export {
  PaddedSurfaceRows,
  SectionFootnote,
  SectionItem,
  SectionNote,
} from "./section-content";

/**
 * A command in words. Its label starts exactly where the text around it starts: on a page or in a
 * card the pressable area hangs past the label, and straight inside a group it is padded like the
 * group's other rows. Never wrap it in a margin to line it up. Several side by side go in `Actions`.
 */
export function Action({
  label,
  onPress,
  disabled = false,
  destructive = false,
  accessibilityLabel,
  inline = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
  /** Only when the visible label alone is ambiguous to a screen reader. */
  accessibilityLabel?: string;
  /** Inside a group, for a command in a row that already pads its sides. */
  inline?: boolean;
}) {
  const t = useTheme();
  const feedback = usePressFeedback(label);
  const accent = useSettingsAccent();
  const row = useContext(InGroup) && !inline;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || feedback.busy, busy: feedback.busy }}
      aria-busy={feedback.busy}
      disabled={disabled || feedback.busy}
      onPress={feedback.press(onPress)}
      style={({ pressed }) => ({
        minHeight: touchTarget,
        minWidth: touchTarget,
        borderRadius: radius.control,
        justifyContent: "center",
        paddingHorizontal: row ? spacing.lg : spacing.md,
        marginHorizontal: row ? 0 : -spacing.md,
        opacity: disabled || feedback.busy ? 0.4 : pressed ? 0.6 : 1,
      })}
    >
      <Text
        style={{
          fontSize: 16,
          fontWeight: "600",
          color: destructive ? t.destructive : accent,
        }}
      >
        {feedback.label}
      </Text>
    </Pressable>
  );
}
/**
 * The trailing commands of an inline editor (Cancel, Clear, Done, Save): one right-aligned
 * line of text actions, so every expanding row ends the same way. `start` begins the line at the
 * left edge instead, for commands that follow text. Straight in a group it takes the
 * rows' side padding; `inset={false}` is for a block in a group that already pads.
 */
export function Actions({
  children,
  inset = true,
  start = false,
}: PropsWithChildren<{ inset?: boolean; start?: boolean }>) {
  const grouped = useContext(InGroup);
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: start ? "flex-start" : "flex-end",
        rowGap: start ? 0 : spacing.sm,
        // The labels' own distance: each pressable area reaches past its label on both sides.
        columnGap: spacing.sm + 2 * spacing.md,
        marginHorizontal: grouped && inset ? spacing.lg : 0,
      }}
    >
      <InGroup value={false}>{start ? children : <FormFeedback>{children}</FormFeedback>}</InGroup>
    </View>
  );
}
/** Rows passed in a fragment are rows of the group too, so each gets its seam. */
function groupRows(children: ReactNode): { key: string; row: ReactNode }[] {
  return Children.toArray(children).flatMap((row, index) => {
    const key = String((row as { key?: string | null }).key ?? index);
    return isValidElement<PropsWithChildren>(row) && row.type === Fragment
      ? groupRows(row.props.children).map((inner) => ({ ...inner, key: `${key}/${inner.key}` }))
      : [{ key, row }];
  });
}
/**
 * A single rounded group: rows own their padding; the group owns its surface. The phone keeps the
 * platform's seams between rows; the browser and Mac separate rows by spacing alone.
 */
export function Group({ children }: PropsWithChildren) {
  const t = useTheme();
  const tiles = useRowTiles();
  return (
    <Arrive
      testID="form-group"
      style={{
        backgroundColor: t.surface,
        borderRadius: tiles ? 20 : radius.panel,
        borderCurve: "continuous",
        overflow: "hidden",
      }}
    >
      {groupRows(children).map(({ key, row }, index) => (
        <View key={key}>
          {index > 0 && Platform.OS !== "web" && (
            <View
              style={{
                height: StyleSheet.hairlineWidth,
                backgroundColor: t.line,
                marginLeft: tiles ? 0 : spacing.lg,
              }}
            />
          )}
          <InGroup value>{row}</InGroup>
        </View>
      ))}
    </Arrive>
  );
}
export function Section({ title, children }: PropsWithChildren<{ title?: string }>) {
  const t = useTheme();
  const tiles = useRowTiles();
  return (
    <Arrive style={{ marginBottom: spacing.xl }}>
      {title && (
        <Text
          accessibilityRole="header"
          style={
            tiles
              ? { color: t.ink, fontSize: 20, fontWeight: "700", marginBottom: spacing.md }
              : {
                  color: t.secondary,
                  fontSize: 13,
                  fontWeight: "500",
                  marginBottom: spacing.sm,
                }
          }
        >
          {title}
        </Text>
      )}
      <Group>{children}</Group>
    </Arrive>
  );
}
export function NavigationRow({
  label,
  icon,
  onPress,
  disabled = false,
}: {
  label: string;
  icon: IconName;
  onPress: () => void;
  disabled?: boolean;
}) {
  const tiles = useRowTiles();
  const steady = useSteadyPress(onPress);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      {...steady}
      style={({ pressed }) => [styles.row, { opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}
    >
      <RowIcon name={icon} />
      <SettingLabel>{label}</SettingLabel>
      {!tiles && <Chevron />}
    </Pressable>
  );
}
export function SearchField(props: TextInputProps & { accessibilityLabel: string }) {
  const t = useTheme();
  return (
    <TextInput
      placeholderTextColor={t.secondary}
      returnKeyType="search"
      autoCorrect={false}
      {...props}
      style={[
        {
          color: t.ink,
          backgroundColor: t.surface,
          borderRadius: radius.control,
          minHeight: touchTarget,
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
          fontSize: 17,
          marginBottom: spacing.md,
        },
        props.style,
      ]}
    />
  );
}
export function ToggleRow({
  label,
  detail,
  icon,
  value,
  onChange,
  disabled,
}: {
  label: string;
  /** A short condition or consequence set under the label; the label stays the switch's name. */
  detail?: string;
  icon?: IconName;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const t = useTheme();
  const fallbackAccent = useSettingsAccent();
  const switchColors = useSwitchColors(useSettingsAccentColor(fallbackAccent, t.secondary));
  return (
    <View style={styles.settingRow}>
      {icon && <RowIcon name={icon} />}
      {detail ? (
        <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
          <SettingLabel style={{ flex: 0 }}>{label}</SettingLabel>
          <SettingDetail>{detail}</SettingDetail>
        </View>
      ) : (
        <SettingLabel>{label}</SettingLabel>
      )}
      <Switch
        accessibilityLabel={label}
        accessibilityHint={detail}
        value={value}
        onValueChange={(next) => {
          clearFormProblems();
          onChange(next);
        }}
        disabled={disabled}
        {...switchColors}
      />
    </View>
  );
}
/** Preserve FlatList virtualization while rounding only each group's outer corners. */
export function groupEdges(first: boolean, last: boolean) {
  return {
    borderTopLeftRadius: first ? radius.panel : 0,
    borderTopRightRadius: first ? radius.panel : 0,
    borderBottomLeftRadius: last ? radius.panel : 0,
    borderBottomRightRadius: last ? radius.panel : 0,
    overflow: "hidden" as const,
    borderCurve: "continuous" as const,
  };
}
/** A record's title, with an optional leading identity (icon or icon button) in a fixed slot. */
export function TitleField({
  label,
  leading,
  ...props
}: TextInputProps & { label: string; leading?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ padding: spacing.lg, flexDirection: "row", alignItems: "flex-start" }}>
      {leading && (
        <View
          testID="title-field-leading"
          style={{ width: touchTarget, marginRight: spacing.lg, alignItems: "center" }}
        >
          {leading}
        </View>
      )}
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.secondary}
        multiline
        scrollEnabled={false}
        maxLength={240}
        {...props}
        onChangeText={answering(props.onChangeText)}
        style={[
          {
            flex: 1,
            color: t.ink,
            fontSize: 24,
            fontWeight: "600",
            minHeight: 56,
            padding: 0,
            textAlignVertical: "top",
          },
          props.style,
        ]}
      />
    </View>
  );
}
/** A labelled input, with room under it for what is wrong (`actionToast(…).field(label)`). */
export function Field(props: ComponentProps<typeof FieldInput>) {
  return (
    <>
      <FieldInput {...props} />
      <FieldProblem label={props.label} />
    </>
  );
}
function FieldInput({
  label,
  icon,
  compact = true,
  ...props
}: TextInputProps & { label: string; compact?: boolean; icon?: IconName }) {
  const [editing, setEditing] = useState(false);
  const [inlineEditing, setInlineEditing] = useState(false);
  const t = useTheme();
  const expandedValue =
    !props.secureTextEntry &&
    (!!props.multiline ||
      props.keyboardType === "email-address" ||
      props.autoComplete === "email" ||
      (props.value?.length ?? 0) > 24);
  if (compact && !editing && (!expandedValue || inlineEditing))
    return (
      <View style={styles.settingRow}>
        {icon && <RowIcon name={icon} />}
        <SettingLabel>{label}</SettingLabel>
        <TextInput
          {...props}
          onChangeText={answering(props.onChangeText)}
          accessibilityLabel={label}
          placeholderTextColor={t.secondary}
          maxFontSizeMultiplier={2}
          // The input stays compact so the row keeps its standard height; the slop keeps
          // the full row height tappable.
          hitSlop={{ top: spacing.md, bottom: spacing.md }}
          onFocus={(event) => {
            setInlineEditing(true);
            props.onFocus?.(event);
          }}
          onBlur={(event) => {
            setInlineEditing(false);
            props.onBlur?.(event);
          }}
          style={{
            color: t.ink,
            fontSize: 17,
            minHeight: 32,
            width:
              props.keyboardType === "number-pad" || props.keyboardType === "numeric"
                ? "30%"
                : "55%",
            flexShrink: 1,
            textAlign: "right",
            padding: 0,
          }}
        />
      </View>
    );
  if (compact && !editing)
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${props.value || "Not set"}`}
        disabled={props.editable === false}
        accessibilityState={{ disabled: props.editable === false }}
        onPress={() => setEditing(true)}
        style={styles.settingRow}
      >
        {icon && <RowIcon name={icon} />}
        <SettingLabel>{label}</SettingLabel>
        <SettingValue style={{ color: props.value ? t.ink : t.secondary }}>
          {props.value || props.placeholder || "Not set"}
        </SettingValue>
      </Pressable>
    );
  return (
    <View style={formBlock}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        {icon && <RowIcon name={icon} />}
        <SettingLabel>{label}</SettingLabel>
        {compact && <Action inline label="Done" onPress={() => setEditing(false)} />}
      </View>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.secondary}
        {...props}
        onChangeText={answering(props.onChangeText)}
        autoFocus={props.autoFocus ?? (compact && editing)}
        onBlur={(event) => {
          setEditing(false);
          props.onBlur?.(event);
        }}
        style={[
          {
            color: t.ink,
            fontSize: 17,
            minHeight: touchTarget,
            padding: 0,
            textAlignVertical: props.multiline ? "top" : "center",
          },
          props.style,
        ]}
      />
    </View>
  );
}
export function FormBody({ children }: PropsWithChildren) {
  const t = useTheme();
  const room = useHeaderRoom();
  return (
    <KeyboardScrollView
      {...room.scroll}
      style={{ flex: 1, backgroundColor: t.canvas, ...room.up, ...room.clear }}
      contentContainerStyle={{
        padding: spacing.page,
        paddingTop: room.top + spacing.page,
        paddingBottom: 112,
      }}
    >
      {children}
    </KeyboardScrollView>
  );
}
export const styles = StyleSheet.create({
  settingRow: formRow,
  row: formRow,
  toolbar: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.xs },
  divider: { height: StyleSheet.hairlineWidth },
});
