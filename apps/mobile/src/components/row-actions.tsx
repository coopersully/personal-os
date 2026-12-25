import { touchTarget, useTheme } from "../theme";
import { Chevron } from "./chevron";
import { Dropdown } from "./dropdown";
import { Icon } from "./icons";
import { type RowAction, RowActionButton, type RowActionsProps } from "./row-action-button";

const row = ({ id, label, icon, disabled, destructive, onPress }: RowAction) => ({
  id,
  label,
  icon,
  disabled,
  destructive,
  onPress,
});

/** One direct action; several open the shared menu, with destructive ones last. */
export function RowActions({ label, actions, placement, chevron, color }: RowActionsProps) {
  const t = useTheme();
  if (!actions.length) return null;
  if (actions.length === 1 && !actions[0]?.menuOnly)
    return <RowActionButton action={actions[0]} placement={placement} color={color} />;
  const centered = placement === "header";
  return (
    <Dropdown
      label={label}
      groups={[
        { id: "actions", items: actions.filter((a) => !a.destructive).map(row) },
        { id: "destructive", items: actions.filter((a) => a.destructive).map(row) },
      ]}
      style={{
        width: touchTarget,
        minHeight: touchTarget,
        alignSelf: "flex-start",
        alignItems: centered ? "center" : "flex-end",
        justifyContent: centered ? "center" : "flex-start",
      }}
    >
      {chevron ? (
        <Chevron direction="down" color={color ?? t.ink} />
      ) : (
        <Icon name="more" size={centered ? 22 : 20} color={color ?? t.ink} />
      )}
    </Dropdown>
  );
}
