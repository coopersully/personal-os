import { type PropsWithChildren, useState } from "react";
import { Modal, Pressable, Text, View } from "react-native";
import type { Anchor, DropdownGroup } from "../src/components/dropdown";

/** The surface a menu is drawn on, without its look. */
export const DropdownSurface = View;

/** The menu without its place or motion, for suites about what its rows do. */
export function Dropdown({
  label,
  hint,
  disabled,
  groups,
  onOpen,
  onClosed,
  children,
}: PropsWithChildren<{
  label: string;
  hint?: string;
  disabled?: boolean;
  groups: readonly DropdownGroup[];
  onOpen?: () => void;
  onClosed?: () => void;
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
        onPress={() => {
          onOpen?.();
          setOpen(true);
        }}
      >
        {children}
      </Pressable>
      <Items
        open={open}
        groups={groups}
        close={() => {
          setOpen(false);
          onClosed?.();
        }}
      />
    </>
  );
}

/** The menu a held row opens at the finger, or a header at its own anchor. */
export const touchAnchor = (): Anchor => ({ x: 0, y: 0, width: 0, height: 0 }) as Anchor;
export function DropdownMenu({
  anchor,
  groups = [],
  onClose = () => {},
  children,
}: PropsWithChildren<{
  anchor?: Anchor | null;
  groups?: readonly DropdownGroup[];
  onClose?: () => void;
}>) {
  return (
    <>
      {children}
      <Items open={!!anchor} groups={groups} close={onClose} />
    </>
  );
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
            accessibilityLabel={item.spoken ?? [item.label, item.detail].filter(Boolean).join(", ")}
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
