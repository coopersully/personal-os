import { type PropsWithChildren, useState } from "react";
import { Modal, Pressable, Text } from "react-native";
import type { Anchor, DropdownGroup } from "../src/components/dropdown";

/** The menu without its place or motion, for suites about what its rows do. */
export function Dropdown({
  label,
  hint,
  disabled,
  groups,
  children,
}: PropsWithChildren<{
  label: string;
  hint?: string;
  disabled?: boolean;
  groups: readonly DropdownGroup[];
}>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={{ disabled: !!disabled, expanded: open }}
        disabled={!!disabled}
        onPress={() => setOpen(true)}
      >
        {children}
      </Pressable>
      <Items open={open} groups={groups} close={() => setOpen(false)} />
    </>
  );
}

/** The menu that a held row opens, wherever the finger is. */
export const touchAnchor = (): Anchor => ({ x: 0, y: 0, width: 0, height: 0 }) as Anchor;
export function DropdownMenu({
  anchor,
  groups,
  onClose,
}: {
  anchor: Anchor | null;
  groups: readonly DropdownGroup[];
  onClose: () => void;
}) {
  return <Items open={anchor !== null} groups={groups} close={onClose} />;
}

function Items({
  open,
  groups,
  close,
}: {
  open: boolean;
  groups: readonly DropdownGroup[];
  close: () => void;
}) {
  return (
    <Modal visible={open}>
      {groups.flatMap(({ items }) =>
        items.map((item) => (
          <Pressable
            key={item.id}
            accessibilityRole={item.choice ?? "button"}
            accessibilityLabel={item.label}
            accessibilityState={{ checked: !!item.selected, disabled: !!item.disabled }}
            disabled={!!item.disabled}
            onPress={() => {
              if (!item.stays) close();
              item.onPress();
            }}
          >
            <Text>{item.label}</Text>
          </Pressable>
        )),
      )}
    </Modal>
  );
}
