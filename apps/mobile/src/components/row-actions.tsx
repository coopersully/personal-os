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

/** The actions with one-word names, when a menu is long enough to be worth splitting. */
function topActions(actions: readonly RowAction[]) {
  const short = actions.filter((action) => action.short && !action.destructive).slice(0, 4);
  return actions.length >= 4 && short.length >= 2 ? short : [];
}

/** One direct action; several open the shared menu, with destructive ones last. */
export function RowActions({ label, actions, placement, chevron, color }: RowActionsProps) {
  const t = useTheme();
  if (!actions.length) return null;
  if (actions.length === 1 && !actions[0]?.menuOnly)
    return <RowActionButton action={actions[0]} placement={placement} color={color} />;
  const centered = placement === "header";
  const top = topActions(actions);
  const rest = actions.filter((action) => !top.includes(action));
  return (
    <Dropdown
      label={label}
      groups={[
        {
          id: "top",
          buttons: true,
          items: top.map((a) => ({ ...row(a), label: a.short ?? a.label, spoken: a.label })),
        },
        { id: "actions", items: rest.filter((a) => !a.destructive).map(row) },
        { id: "destructive", items: rest.filter((a) => a.destructive).map(row) },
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
