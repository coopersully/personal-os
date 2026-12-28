import { Pressable } from "react-native";
import { touchTarget, useTheme } from "../theme";
import { Icon, type IconName } from "./icons";
export type RowAction = {
  id: string;
  label: string;
  /** One word, for an action people use most. A menu of four or more shows these as buttons. */
  short?: string;
  icon: IconName;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
  /** Its icon says too little alone, so it stays behind "…" even as the only action. */
  menuOnly?: boolean;
};
export type RowActionsProps = {
  chevron?: boolean;
  placement?: "card" | "header";
  /** The dots' color, for a header on a sky. */
  color?: string | undefined;
  label: string;
  actions: readonly RowAction[];
};
export function RowActionButton({
  action,
  placement,
  color,
}: {
  action: RowAction;
  placement?: "card" | "header";
  color?: string | undefined;
}) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={action.label}
      accessibilityState={{ disabled: !!action.disabled }}
      disabled={action.disabled}
      onPress={action.onPress}
      style={({ pressed }) => ({
        width: touchTarget,
        minHeight: touchTarget,
        alignSelf: "flex-start",
        alignItems: placement === "header" ? "center" : "flex-end",
        justifyContent: placement === "header" ? "center" : "flex-start",
        opacity: action.disabled ? 0.4 : pressed ? 0.6 : 1,
      })}
    >
      <Icon
        name={action.icon}
        size={20}
        color={action.destructive ? t.destructive : (color ?? t.ink)}
      />
    </Pressable>
  );
}
