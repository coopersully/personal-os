import { GlassButton } from "./glass-button";
import type { IconName } from "./icons";

/**
 * The standard dismissal (Close, Cancel, Back or Done) for sheet chrome and for
 * platforms without native bar items. Stack headers on iOS use `editorDismissOptions`.
 */
export function EditorClose({
  label,
  onPress,
  disabled = false,
  icon,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Shows an icon in place of the word, which stays the accessible name. */
  icon?: IconName;
}) {
  return <GlassButton label={label} onPress={onPress} disabled={disabled} icon={icon} />;
}
