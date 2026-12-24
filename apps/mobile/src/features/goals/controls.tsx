import { Children, type PropsWithChildren } from "react";
import { Field as SharedField } from "../../components/forms/form-rows";
import { Placeholder } from "../../components/placeholder";
import { confirmChoice } from "../finances/goal-confirm";
import { SettingsActionRow } from "../settings/settings-row";

export { Section, ToggleRow } from "../../components/forms/form-rows";
export function Action({
  children,
  onPress,
  disabled = false,
  destructive = false,
}: PropsWithChildren<{ onPress: () => void; disabled?: boolean; destructive?: boolean }>) {
  const label = Children.toArray(children).join("");
  return (
    <SettingsActionRow
      label={label}
      icon={destructive ? "trash" : undefined}
      onPress={onPress}
      disabled={disabled}
      destructive={destructive}
    />
  );
}
export function Field({
  label,
  value,
  onChange,
  placeholder,
  multiline = false,
  disabled = false,
  autoFocus = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  placeholder?: string;
  multiline?: boolean;
  disabled?: boolean;
}) {
  return (
    <SharedField
      label={label}
      value={value}
      editable={!disabled}
      onChangeText={(value) => {
        if (!disabled) onChange(value);
      }}
      placeholder={placeholder}
      multiline={multiline}
      compact={!multiline}
      autoFocus={autoFocus}
    />
  );
}
export function ReadState({
  pending,
  error,
  retry,
}: {
  pending: boolean;
  error: boolean;
  retry: () => void;
}) {
  return pending ? (
    <Placeholder label="Loading" />
  ) : error ? (
    <Action onPress={retry}>Unable to load. Retry</Action>
  ) : null;
}
export function confirmDiscard(close: () => void) {
  confirmChoice({
    title: "Discard changes?",
    message: "Your unsaved changes will be lost.",
    cancel: "Keep editing",
    accept: "Discard",
    destructive: true,
    onAccept: close,
  });
}
export function confirmDelete(title: string, remove: () => void) {
  confirmChoice({
    title: `Delete ${title}?`,
    message: "This permanently deletes this record. This cannot be undone.",
    cancel: "Cancel",
    accept: "Delete",
    destructive: true,
    onAccept: remove,
  });
}
