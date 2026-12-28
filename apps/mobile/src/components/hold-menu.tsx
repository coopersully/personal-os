import { type ReactNode, useState } from "react";
import { type AccessibilityActionEvent, type GestureResponderEvent, Platform } from "react-native";
import { type Anchor, DropdownMenu, touchAnchor } from "./dropdown";
import { tick } from "./haptics";
import { ignoreRelease } from "./hold-release";
import type { RowAction } from "./row-action-button";

/** More than this is a page, not a menu. See docs/design/press-and-hold.md. */
export const maxHoldActions = 6;

type RightClick = {
  defaultPrevented?: boolean;
  preventDefault: () => void;
  stopPropagation: () => void;
  nativeEvent: { pageX: number; pageY: number };
};

export type HoldMenu = {
  /** Spread on the row's own Pressable. */
  props: {
    onLongPress?: (event?: GestureResponderEvent) => void;
    accessibilityActions?: { name: string; label: string }[];
    onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
  };
  /** Render beside that Pressable, never inside it: a press in the menu would reach the row. */
  menu: ReactNode;
  /** The menu is open, so the row stays pressed in. */
  held: boolean;
};

const item = ({ id, label, icon, disabled, destructive, onPress }: RowAction) => ({
  id,
  label,
  icon,
  disabled,
  destructive,
  onPress,
});

/**
 * What pressing and holding one row does: the shared menu opens at the finger. A right-click opens
 * the same menu on a computer, and VoiceOver offers the same actions on the row itself.
 */
export function useHoldMenu(label: string, actions: readonly RowAction[] | undefined): HoldMenu {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  // Long lists hold many rows, and only one that was held needs a menu.
  const [used, setUsed] = useState(false);
  if (!actions?.length) return { props: {}, menu: null, held: false };
  const open = (at: Anchor) => {
    setUsed(true);
    setAnchor(at);
  };
  const usable = actions.filter((action) => !action.disabled);
  return {
    held: anchor !== null,
    props: {
      onLongPress: (event) => {
        tick();
        // A browser holds with a finger or a button that has yet to be lifted.
        if (Platform.OS === "web" && event?.nativeEvent.touches?.length) ignoreRelease();
        open(touchAnchor(event));
      },
      accessibilityActions: usable.map((action) => ({ name: action.id, label: action.label })),
      onAccessibilityAction: ({ nativeEvent }) =>
        usable.find((action) => action.id === nativeEvent.actionName)?.onPress(),
      // React Native's types leave out the browser's right-click.
      ...(Platform.OS === "web" && {
        onContextMenu: (event: RightClick) => {
          // A touch that is held long enough already opened the menu.
          if (event.defaultPrevented) return;
          event.preventDefault();
          event.stopPropagation();
          open(touchAnchor(event));
        },
      }),
    },
    menu: used && (
      <DropdownMenu
        anchor={anchor}
        label={`Actions for ${label}`}
        groups={[
          { id: "actions", items: actions.filter((a) => !a.destructive).map(item) },
          { id: "destructive", items: actions.filter((a) => a.destructive).map(item) },
        ]}
        onClose={() => setAnchor(null)}
      />
    ),
  };
}
